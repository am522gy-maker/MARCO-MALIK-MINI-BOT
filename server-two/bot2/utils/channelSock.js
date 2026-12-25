"use strict";

/*
 * Lets EVERY command work inside a WhatsApp CHANNEL that you own or admin,
 * exactly like it works in a chat or group.
 *
 * Channels do not allow replies-with-quote, reactions on the command, typing
 * indicators, button taps, polls, edits or deletes, so this wrapper quietly
 * removes / converts those parts and sends the actual result (song, video,
 * picture, sticker, text, APK, any file, TTS voice note ...) straight into
 * the channel. Button cards become text and their first choice is tapped
 * automatically, so download cards still deliver the file.
 */

const roleCache = new Map(); // `${phone}:${jid}` -> { ok, at }
const tapWaiters = new Map(); // `${jid}:${id}` -> Set<resolve> (button taps waiting)

function isChannel(jid) {
    return typeof jid === "string" && jid.endsWith("@newsletter");
}

// Is this connected number the owner or an admin of the channel?
async function canUseChannel(sock, jid, fromMe) {
    if (fromMe) return true;
    const phone = String(sock.user?.id || "").split(":")[0];
    const key = `${phone}:${jid}`;
    const cached = roleCache.get(key);
    if (cached && Date.now() - cached.at < 30 * 60 * 1000) return cached.ok;
    let ok = false;
    try {
        const meta = await sock.newsletterMetadata("jid", jid);
        const role = String(meta?.viewer_metadata?.role || meta?.viewerMetadata?.role || meta?.role || "").toUpperCase();
        ok = role === "OWNER" || role === "ADMIN";
    } catch { ok = false; }
    roleCache.set(key, { ok, at: Date.now() });
    return ok;
}

function cleanContent(content) {
    if (!content || typeof content !== "object") return content;
    const copy = { ...content };
    // Stickers cannot be posted to a channel; the same file goes out as a picture.
    if (copy.sticker && !copy.image) { copy.image = copy.sticker; delete copy.sticker; }
    else if (copy.sticker) { delete copy.sticker; }
    delete copy.gifPlayback;
    delete copy.viewOnce;
    // Message edits / deletions / polls / event responses are not channel posts.
    if (copy.edit || copy.delete) return null;
    delete copy.poll;
    delete copy.event;
    delete copy.inviteLinkGroupTypeV2;
    delete copy.groupInviteMessage;
    delete copy.groupStatusMention;
    // Interactive cards (buttons / lists / templates) cannot be tapped in a
    // channel and make WhatsApp show "Update WhatsApp Business". They are
    // converted to plain text by convertInteractive() before this point, but
    // strip them here too as a safety net.
    delete copy.interactive;
    delete copy.buttons;
    delete copy.templateButtons;
    delete copy.list;
    delete copy.listMessage;
    delete copy.buttonsMessage;
    delete copy.templateMessage;
    delete copy.sections;
    delete copy.footer;
    delete copy.headerType;
    if (copy.contextInfo) {
        const { externalAdReply, ...rest } = copy.contextInfo;
        copy.contextInfo = Object.keys(rest).length ? rest : undefined;
        if (!copy.contextInfo) delete copy.contextInfo;
    }
    // Channel posts never quote the command message.
    delete copy.quoted;
    return copy;
}

/* A button/list/template card sent through sendMessage() (Baileys turns it
 * into an interactiveMessage internally) must become plain text inside a
 * channel, otherwise WhatsApp rejects it with the "Update WhatsApp"
 * channel-update error. The first usable choice is auto-tapped so downloads
 * still arrive. */
function interactiveToText(content) {
    const interactive = content?.interactive || content?.buttonsMessage || null;
    const template = content?.templateMessage || null;
    if (!interactive && !content?.buttons && !content?.listMessage && !template) return null;
    const lines = [];
    const header = content.header || interactive?.header || "";
    const body = content.text || content.caption || interactive?.body?.text || "";
    if (header) lines.push(`*${header}*`, "");
    if (body) lines.push(body);
    const extra = [];
    const pushBtn = (b) => {
        if (!b) return;
        if (b.url) extra.push(`🔗 ${b.text || b.buttonText?.displayText || "Link"}: ${b.url}`);
        else if (b.copyCode) extra.push(`📋 ${b.text || "Copy"}: ${b.copyCode}`);
    };
    for (const b of content.buttons || interactive?.buttons || []) pushBtn(b);
    for (const sec of content.sections || interactive?.sections || []) {
        for (const row of sec.rows || []) extra.push(`• ${row.title || row.rowId || ""}`.trim());
    }
    // Legacy template buttons (hydratedTemplate): text + link/copy choices.
    const tpl = template?.hydratedTemplate || template?.hydratedFourRowTemplate || null;
    if (tpl) {
        if (tpl.hydratedTitleText) lines.unshift(`*${tpl.hydratedTitleText}*`, "");
        if (tpl.hydratedContentText && !lines.includes(tpl.hydratedContentText)) lines.push(tpl.hydratedContentText);
        if (tpl.hydratedFooterText) extra.push(`_${tpl.hydratedFooterText}_`);
        for (const b of tpl.hydratedButtons || []) {
            const hb = b.hydratedButton || b;
            const label = hb.displayText || hb.quickReplyButton?.displayText || "";
            if (hb.urlButton?.url) extra.push(`🔗 ${label || "Link"}: ${hb.urlButton.url}`);
            else if (hb.callButton?.phoneNumber) extra.push(`📞 ${label || "Call"}: ${hb.callButton.phoneNumber}`);
            else if (hb.quickReplyButton?.id) extra.push(`▸ ${label} → ${hb.quickReplyButton.id}`);
        }
    }
    if (content.footer) lines.push("", `_${content.footer}_`);
    if (extra.length) lines.push("", ...extra.slice(0, 60));
    const text = lines.join("\n").trim();
    // First quick-reply / row id = auto-tap candidate.
    let tapId = null;
    for (const b of content.buttons || interactive?.buttons || []) {
        const id = b.id || b.buttonId || b.quickReplyButton?.id;
        if (id && !/^3x(cmd|menu):/.test(String(id))) { tapId = id; break; }
    }
    if (!tapId) {
        for (const sec of content.sections || interactive?.sections || []) {
            for (const row of sec.rows || []) {
                if (row.rowId && !/^3x(cmd|menu):/.test(String(row.rowId))) { tapId = row.rowId; break; }
            }
            if (tapId) break;
        }
    }
    if (!tapId && tpl) {
        for (const b of tpl.hydratedButtons || []) {
            const id = b.hydratedButton?.quickReplyButton?.id || b.quickReplyButton?.id;
            if (id) { tapId = id; break; }
        }
    }
    const image = content.image || interactive?.header?.image || null;
    const video = content.video || interactive?.header?.video || null;
    return { text: text || "✅", tapId, image, video };
}

function autoTap(target, jid, id) {
    if (!id || !target?.ev) return;
    // If a command is already waiting for this exact button tap, resolve it
    // directly (some commands wait on the raw socket's event emitter).
    const waiters = tapWaiters.get(`${jid}:${id}`);
    if (waiters && waiters.size) {
        const tapMsg = {
            key: { remoteJid: jid, fromMe: true, id: `CHTAP${Date.now()}${Math.random().toString(36).slice(2, 8).toUpperCase()}` },
            messageTimestamp: Math.floor(Date.now() / 1000),
            message: {
                interactiveResponseMessage: {
                    nativeFlowResponseMessage: { name: "quick_reply", paramsJson: JSON.stringify({ id }), version: 3 }
                }
            }
        };
        for (const resolve of waiters) { try { resolve(tapMsg); } catch { /* ignore */ } }
        tapWaiters.delete(`${jid}:${id}`);
    }
    const tap = {
        key: { remoteJid: jid, fromMe: true, id: `CHTAP${Date.now()}${Math.random().toString(36).slice(2, 8).toUpperCase()}` },
        messageTimestamp: Math.floor(Date.now() / 1000),
        message: {
            interactiveResponseMessage: {
                nativeFlowResponseMessage: { name: "quick_reply", paramsJson: JSON.stringify({ id }), version: 3 }
            }
        }
    };
    setTimeout(() => {
        try { target.ev.emit("messages.upsert", { messages: [tap], type: "append" }); } catch { /* ignore */ }
    }, 1500);
}

// Commands that wait for a button tap via sock.ev.once("messages.upsert")
// normally compare msg.key.participant against the sender. Inside a channel
// there is no participant, so waiting commands are matched by tap id instead.
function waitForTap(sock, jid, id, timeoutMs = 120000) {
    return new Promise((resolve) => {
        const key = `${jid}:${id}`;
        const done = (v) => { clearTimeout(timer); tapWaiters.get(key)?.delete(done); resolve(v); };
        const timer = setTimeout(() => { tapWaiters.get(key)?.delete(done); resolve(null); }, timeoutMs);
        if (!tapWaiters.has(key)) tapWaiters.set(key, new Set());
        tapWaiters.get(key).add(done);
    });
}

// A song / video that a command sends "as a file" becomes a normal playable
// song / video inside the channel, because channels show those properly.
function asPlayable(content) {
    if (!content || !content.document) return null;
    const mime = String(content.mimetype || "").toLowerCase();
    const { document, fileName, ...rest } = content;
    if (mime.startsWith("video/")) return { ...rest, video: document, mimetype: "video/mp4" };
    if (mime.startsWith("audio/")) {
        // The caption (song title) is kept: it is posted as text after the voice note.
        return { ...rest, audio: document, mimetype: mime, ptt: false };
    }
    if (mime.startsWith("image/")) return { ...rest, image: document };
    return null;
}

// Channels accept text, pictures, videos, stickers-as-pictures and VOICE NOTES.
// They do NOT accept files (documents) or plain audio files: WhatsApp shows
// those as "You sent a channel update but your version of WhatsApp doesn't
// support it". WhatsApp does not report that as an error to the bot, so these
// kinds must be converted or refused BEFORE sending.
// Every kind of channel post has its own size limit (see downloadLimits.js):
// videos, films and songs 64 MB (WhatsApp's own video limit). A bigger video
// is made smaller first; when it still cannot fit, the channel gets a clear text.
const { getChannelLimits, CHANNEL_KIND } = require("./downloadLimits");
const CHANNEL_LIMITS = getChannelLimits();
const CHANNEL_MAX_MB = CHANNEL_LIMITS.video.mb;
const CHANNEL_MAX_BYTES = CHANNEL_LIMITS.video.bytes;
const KIND_LABEL = { video: "video", audio: "song", movie: "film", apk: "APK", image: "picture", file: "file" };

function tooBig(kind, size, caption) {
    const limit = CHANNEL_LIMITS[kind] || CHANNEL_LIMITS.file;
    if (!size || size <= limit.bytes) return null;
    return {
        notice: `❌ This ${KIND_LABEL[kind] || "file"} is ${(size / 1048576).toFixed(0)} MB — too big for a channel post (${KIND_LABEL[kind] || "file"} limit in channels: ${limit.mb} MB).\n\nUse the same command in a normal chat or group to receive it.`,
        caption
    };
}

function sourceSize(source) {
    try {
        if (Buffer.isBuffer(source)) return source.length;
        const url = source?.url;
        if (typeof url === "string" && !/^https?:\/\//i.test(url)) return require("fs").statSync(url).size;
    } catch { /* unknown */ }
    return 0;
}

// Turns any song / audio into an OGG-Opus voice note, the only audio form a
// channel shows. Returns null when the conversion is not possible.
function toVoiceNote(source) {
    const fs = require("fs");
    const os = require("os");
    const path = require("path");
    const { execFile } = require("child_process");
    return new Promise(resolve => {
        let input = null;
        let tempIn = null;
        try {
            if (Buffer.isBuffer(source)) {
                tempIn = path.join(os.tmpdir(), `chvn-in-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
                fs.writeFileSync(tempIn, source);
                input = tempIn;
            } else if (typeof source?.url === "string") {
                input = source.url;
                if (!/^https?:\/\//i.test(input) && !fs.existsSync(input)) return resolve(null);
            }
        } catch { return resolve(null); }
        if (!input) return resolve(null);
        const out = path.join(os.tmpdir(), `chvn-out-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.ogg`);
        const clean = () => { for (const f of [tempIn, out]) { try { if (f) fs.rmSync(f, { force: true }); } catch { /* ignore */ } } };
        let bin = "ffmpeg";
        try { bin = require("./ffmpegPath") || "ffmpeg"; } catch { /* ignore */ }
        execFile(bin, ["-y", "-i", input, "-vn", "-c:a", "libopus", "-b:a", "64k", "-ac", "1", "-ar", "48000", "-avoid_negative_ts", "make_zero", "-f", "ogg", out],
            { timeout: 15 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 }, error => {
                let buffer = null;
                try { if (!error && fs.existsSync(out) && fs.statSync(out).size > 200) buffer = fs.readFileSync(out); } catch { buffer = null; }
                clean();
                resolve(buffer);
            });
    });
}

// Total bitrate below this looks too bad to post (a 64 MB post = about 30 minutes).
const MIN_VIDEO_KBPS = 200;

function probeSeconds(bin, input) {
    const { execFile } = require("child_process");
    return new Promise(resolve => {
        execFile(bin, ["-hide_banner", "-i", input], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 }, (_err, _out, stderr) => {
            const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(String(stderr || ""));
            resolve(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0);
        });
    });
}

// Re-encodes a video so it fits in `targetBytes`. Returns the new file path,
// or null when it cannot fit with a watchable picture (long films).
async function shrinkVideo(source, targetBytes) {
    const fs = require("fs");
    const os = require("os");
    const path = require("path");
    const { execFile } = require("child_process");
    let input = null;
    let tempIn = null;
    try {
        if (Buffer.isBuffer(source)) {
            tempIn = path.join(os.tmpdir(), `chvid-in-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
            fs.writeFileSync(tempIn, source);
            input = tempIn;
        } else if (typeof source?.url === "string" && !/^https?:\/\//i.test(source.url) && fs.existsSync(source.url)) {
            input = source.url;
        }
    } catch { input = null; }
    if (!input) return null;
    const out = path.join(os.tmpdir(), `chvid-out-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`);
    const dropIn = () => { try { if (tempIn) fs.rmSync(tempIn, { force: true }); } catch { /* ignore */ } };
    let bin = "ffmpeg";
    try { bin = require("./ffmpegPath") || "ffmpeg"; } catch { /* ignore */ }
    const seconds = await probeSeconds(bin, input);
    const audioKbps = 64;
    const videoKbps = seconds ? Math.floor((targetBytes * 0.9 * 8) / seconds / 1000) - audioKbps : 0;
    if (!seconds || videoKbps < MIN_VIDEO_KBPS) { dropIn(); return null; }
    const height = videoKbps >= 1200 ? 720 : 480;
    const ok = await new Promise(resolve => {
        execFile(bin, ["-y", "-i", input, "-vf", `scale=-2:'min(${height},ih)'`, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-b:v", `${videoKbps}k`, "-maxrate", `${videoKbps}k`, "-bufsize", `${videoKbps * 2}k`,
            "-c:a", "aac", "-b:a", `${audioKbps}k`, "-ac", "2", "-movflags", "+faststart", out],
        { timeout: 45 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }, error => resolve(!error));
    });
    dropIn();
    try {
        if (ok && fs.existsSync(out)) {
            const size = fs.statSync(out).size;
            if (size > 1000 && size <= targetBytes) return out;
        }
        fs.rmSync(out, { force: true });
    } catch { /* ignore */ }
    return null;
}

// The form of a message that a channel can really show, or { notice } when
// the channel cannot show it at all.
async function channelForm(content) {
    const mark = content[CHANNEL_KIND];
    if (content.audio) {
        const { caption, fileName, ...rest } = content;
        const big = tooBig("audio", sourceSize(content.audio), caption);
        if (big) return big;
        const voice = await toVoiceNote(content.audio);
        const form = voice
            ? { ...rest, audio: voice, mimetype: "audio/ogg; codecs=opus", ptt: true }
            : { ...rest, ptt: true };
        return { form, caption };
    }
    if (content.document) {
        const kind = mark === "apk" || /\.apk$/i.test(String(content.fileName || "")) ? "apk" : "file";
        const big = tooBig(kind, sourceSize(content.document), content.caption);
        if (big) return big;
        const name = content.fileName ? ` (${content.fileName})` : "";
        return { notice: `❌ WhatsApp channels cannot show files${name} — only text, pictures, videos and voice notes.\n\nUse the same command in a normal chat or group to receive the file.`, caption: content.caption };
    }
    if (content.video) {
        const kind = mark === "movie" ? "movie" : "video";
        const big = tooBig(kind, sourceSize(content.video), content.caption);
        if (big) {
            // Too big for a channel: make it smaller first; only refuse when it cannot fit.
            const small = await shrinkVideo(content.video, (CHANNEL_LIMITS[kind] || CHANNEL_LIMITS.video).bytes);
            if (!small) return big;
            return {
                form: { ...content, video: { url: small }, mimetype: "video/mp4" },
                cleanup: () => { try { require("fs").rmSync(small, { force: true }); } catch { /* ignore */ } }
            };
        }
    }
    if (content.image) {
        const big = tooBig("image", sourceSize(content.image), content.caption);
        if (big) return big;
    }
    return { form: content };
}

function describe(content) {
    if (content.video) return "video";
    if (content.audio) return "audio";
    if (content.image) return "picture";
    if (content.document) return "file";
    return "message";
}

async function sendToChannel(target, jid, content, options) {
    const { quoted, ...rest } = options || {};
    // Button / list cards: post as text (+ auto-tap the first choice).
    const card = interactiveToText(content);
    if (card) {
        let sent;
        if (card.image) sent = await target.sendMessage(jid, { image: card.image, caption: card.text }, rest).catch(() => null);
        else if (card.video) sent = await target.sendMessage(jid, { video: card.video, caption: card.text }, rest).catch(() => null);
        if (!sent) sent = await target.sendMessage(jid, { text: card.text }, rest);
        autoTap(target, jid, card.tapId);
        return sent;
    }
    const clean = cleanContent(content);
    if (!clean) return null; // edit/delete inside a channel: silently dropped
    const ready = asPlayable(clean) || clean;
    const { form, notice, caption, cleanup } = await channelForm(ready);
    if (notice) {
        const text = [caption ? String(caption) : null, notice].filter(Boolean).join("\n\n");
        return target.sendMessage(jid, { text }, rest)
            .catch(() => target.sendMessage(jid, { text }, rest))
            .catch(() => null);
    }
    try {
        const sent = await target.sendMessage(jid, form, rest);
        // A voice note has no caption: the song title follows as text.
        if (form.audio && caption) await target.sendMessage(jid, { text: String(caption) }, rest).catch(() => null);
        return sent;
    } catch (err) {
        console.error(`[channel] sending ${describe(form)} failed:`, err?.message || err);
    } finally {
        if (cleanup) cleanup();
    }
    // Never leave the channel silent.
    const text = [
        clean.caption || clean.text ? String(clean.caption || clean.text) : null,
        `❌ WhatsApp did not accept this ${describe(clean)} in the channel${sourceSize(clean.video || clean.audio || clean.image) > 64 * 1048576 ? " (it may be too large for a channel post)" : ""}.`,
        `Use the same command in a normal chat or group to receive it.`
    ].filter(Boolean).join("\n\n");
    return target.sendMessage(jid, { text }, rest).catch(() => null);
}

/* Buttons cannot be tapped inside a channel. A command that sends a button
 * card gets its text posted instead, and its first choice (for example
 * "Video" on a download card) is picked automatically so the download still
 * arrives in the channel. */

function unwrapWrappers(message) {
    if (!message || typeof message !== "object") return null;
    return message.ephemeralMessage?.message
        || message.viewOnceMessage?.message
        || message.viewOnceMessageV2?.message
        || message.documentWithCaptionMessage?.message
        || message;
}

function findInteractive(message) {
    const m = unwrapWrappers(message);
    if (!m || typeof m !== "object") return null;
    return m.interactiveMessage || m.buttonsMessage || m.listMessage || m.templateMessage || null;
}

function parseButtons(interactive) {
    const out = [];
    const isTemplate = !!(interactive?.hydratedTemplate || interactive?.hydratedFourRowTemplate);
    const tpl = interactive?.hydratedTemplate || interactive?.hydratedFourRowTemplate || null;
    if (tpl) {
        for (const b of tpl.hydratedButtons || []) {
            const hb = b.hydratedButton || b;
            const label = hb.displayText || hb.quickReplyButton?.displayText || "";
            if (hb.urlButton?.url) out.push({ kind: "url", label: label || "Link", url: hb.urlButton.url });
            else if (hb.callButton?.phoneNumber) out.push({ kind: "copy", label: label || "Call", code: hb.callButton.phoneNumber });
            else if (hb.quickReplyButton?.id) out.push({ kind: "reply", label, id: hb.quickReplyButton.id });
        }
        return out;
    }
    for (const b of interactive?.nativeFlowMessage?.buttons || []) {
        let params = {};
        try { params = JSON.parse(b.buttonParamsJson || "{}"); } catch { /* ignore */ }
        if (b.name === "quick_reply" && params.id) out.push({ kind: "reply", label: params.display_text || "", id: params.id });
        else if (b.name === "cta_url" && params.url) out.push({ kind: "url", label: params.display_text || "Link", url: params.url });
        else if (b.name === "cta_copy" && params.copy_code) out.push({ kind: "copy", label: params.display_text || "Copy", code: params.copy_code });
        else if (b.name === "single_select") {
            for (const section of params.sections || []) {
                for (const row of section.rows || []) out.push({ kind: "row", label: row.title || "", id: row.id });
            }
        }
    }
    // Legacy buttonsMessage: { buttons: [{ id, buttonText: { displayText } }] }
    for (const b of interactive?.buttons || []) {
        const id = b.id || b.buttonId;
        const label = b.buttonText?.displayText || b.text || "";
        if (b.url) out.push({ kind: "url", label: label || "Link", url: b.url });
        else if (id) out.push({ kind: "reply", label, id });
    }
    return out;
}

async function relayToChannel(target, jid, message, options) {
    const interactive = findInteractive(message);
    if (!interactive) return target.relayMessage(jid, message, options);

    const buttons = parseButtons(interactive);
    const lines = [];
    const title = interactive.header?.title;
    if (title) lines.push(`*${title}*`, "");
    const bodyText = interactive.body?.text || interactive.contentText || "";
    if (bodyText) lines.push(bodyText);
    const tpl = interactive.hydratedTemplate || interactive.hydratedFourRowTemplate || null;
    if (tpl?.hydratedTitleText && !title) lines.unshift(`*${tpl.hydratedTitleText}*`, "");
    if (tpl?.hydratedContentText && !lines.includes(tpl.hydratedContentText)) lines.push(tpl.hydratedContentText);
    const extra = [];
    for (const b of buttons) {
        if (b.kind === "url") extra.push(`🔗 ${b.label}: ${b.url}`);
        else if (b.kind === "copy") extra.push(`📋 ${b.label}: ${b.code}`);
        else if (b.kind === "reply" && /^3x(cmd|menu):/.test(String(b.id))) extra.push(`• ${String(b.id).slice(6)}`);
        else if (b.kind === "row" && /^3xcmd:/.test(String(b.id))) extra.push(`• ${String(b.id).slice(6)}`);
    }
    if (extra.length) lines.push("", ...extra.slice(0, 60));
    const footerText = interactive.footer?.text || tpl?.hydratedFooterText || "";
    if (footerText) lines.push("", `_${footerText}_`);

    const sent = await target.sendMessage(jid, { text: lines.join("\n").trim() || "✅" });

    const usable = b => b.id && !/^3x(cmd|menu):/.test(String(b.id));
    const first = buttons.find(b => b.kind === "reply" && usable(b)) || buttons.find(b => b.kind === "row" && usable(b));
    // No "participant": inside a channel the poster is the channel itself,
    // which is what the waiting command compares against.
    if (first) autoTap(target, jid, first.id);
    return sent?.key?.id;
}

// Group-only Baileys APIs must never be called with a channel id: they throw
// "group not found" style errors that would kill the command. In a channel
// they become harmless no-ops / empty results instead.
const GROUP_ONLY_METHODS = [
    "groupMetadata", "groupParticipantsUpdate", "groupCreate",
    "groupLeave", "groupSettingUpdate", "groupToggleEphemeral",
    "groupInviteCode", "groupRevokeInvite", "groupFetchAllParticipating",
    "groupUpdateSubject", "groupUpdateDescription", "groupUpdatePicture",
];

function wrap(sock) {
    if (!sock || sock.__isChannelSock) return sock;
    return new Proxy(sock, {
        get(target, prop) {
            if (prop === "__isChannelSock") return true;
            if (prop === "__raw") return target;
            if (prop === "__waitForTap") return (jid, id, timeoutMs) => waitForTap(target, jid, id, timeoutMs);
            if (GROUP_ONLY_METHODS.includes(prop)) {
                return async (jid, ...rest) => {
                    if (isChannel(jid)) {
                        if (prop === "groupFetchAllParticipating") return {};
                        if (prop === "groupMetadata") return { id: jid, subject: "", participants: [] };
                        return null;
                    }
                    const fn = target[prop];
                    return typeof fn === "function" ? fn.call(target, jid, ...rest) : null;
                };
            }
            if (prop === "sendMessage") {
                return async (jid, content, options = {}) => {
                    if (!isChannel(jid)) return target.sendMessage(jid, content, options);
                    if (content && content.react) return null; // channels: no reactions on commands
                    if (content && (content.edit || content.delete)) return null; // no edits/deletes in channels
                    return sendToChannel(target, jid, content, options);
                };
            }
            if (prop === "relayMessage") {
                return async (jid, message, options = {}) => (
                    isChannel(jid) ? relayToChannel(target, jid, message, options) : target.relayMessage(jid, message, options)
                );
            }
            if (prop === "sendPresenceUpdate") {
                return async (type, jid) => (isChannel(jid) ? null : target.sendPresenceUpdate(type, jid));
            }
            if (prop === "readMessages") {
                return async keys => target.readMessages((keys || []).filter(k => !isChannel(k?.remoteJid)));
            }
            const value = Reflect.get(target, prop, target);
            return typeof value === "function" ? value.bind(target) : value;
        }
    });
}

module.exports = { isChannel, canUseChannel, wrap, cleanContent, interactiveToText, asPlayable, channelForm, toVoiceNote, shrinkVideo, waitForTap, GROUP_ONLY_METHODS, CHANNEL_MAX_BYTES, CHANNEL_MAX_MB, CHANNEL_LIMITS };
