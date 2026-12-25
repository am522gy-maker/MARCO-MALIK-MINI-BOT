"use strict";

/*
 * .vv - reveal a view-once photo, video or voice note.
 *
 *   Reply to the view-once with  .vv      sends it in the same chat
 *                                .vv dm   sends it to the bot owner's private chat
 *
 * The media is saved the moment it arrives (see utils/messageStore.js), so it
 * still works after WhatsApp has expired the original. Owner only.
 */

const config = require("../config/config");
const settingsStore = require("../utils/settingsStore");
const { isOwner } = require("../utils/auth");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const { pickMedia, findQuotedContext } = require("../utils/media");
const { store } = require("../utils/messageStore");
const viewOnceCache = require("../utils/viewOnceCache");

const MAX_SIZE_MB = 100;

const quietLogger = {
    level: "silent",
    child() { return this; },
    trace() {},
    debug() {},
    info() {},
    warn() {},
    error() {}
};

const say = (sock, chatId, msg, text) =>
    sock.sendMessage(chatId, { text }, { quoted: msg });

const cleanNumber = value =>
    String(value || "").split("@")[0].split(":")[0].replace(/\D/g, "");

const defaultCaption = () => `*Retrieved by ${config.BOT_NAME}*`;

/* Finding the view-once inside the quoted message */

function extractViewOnceMedia(message) {
    if (!message) return null;

    let current = message;
    let wrapped = false;

    const wrappers = [
        "ephemeralMessage",
        "viewOnceMessage",
        "viewOnceMessageV2",
        "viewOnceMessageV2Extension",
        "documentWithCaptionMessage"
    ];

    for (let i = 0; i < 10 && current; i++) {
        let next = null;

        for (const key of wrappers) {
            if (current[key]?.message) {
                if (key.startsWith("viewOnceMessage")) wrapped = true;
                next = current[key].message;
                break;
            }
        }

        if (!next) break;
        current = next;
    }

    const media = pickMedia(current);

    if (!media || !["image", "video", "audio"].includes(media.kind)) return null;
    if (!wrapped && !media.node.viewOnce) return null;

    return { type: media.kind, node: media.node };
}

/* Per-chat settings */

function getPreferences(chatId) {
    const all = settingsStore.get("vv_preferences", {});
    const saved = all && typeof all === "object" ? all[chatId] : null;

    return {
        customCaption: saved?.customCaption ?? defaultCaption(),
        showSenderInfo: saved?.showSenderInfo ?? false,
        showFileInfo: saved?.showFileInfo ?? false,
        showOriginalCaption: saved?.showOriginalCaption ?? false
    };
}

function savePreferences(chatId, preferences) {
    const all = settingsStore.get("vv_preferences", {});
    const next = all && typeof all === "object" ? { ...all } : {};

    next[chatId] = preferences;
    settingsStore.set("vv_preferences", next);
}

function buildCaption(preferences, mediaInfo, senderNumber) {
    const parts = [];

    if (preferences.customCaption) parts.push(preferences.customCaption);
    if (preferences.showSenderInfo && senderNumber) parts.push(`Sender: ${senderNumber}`);
    if (preferences.showFileInfo) parts.push(`Type: ${mediaInfo.type}`);

    if (preferences.showOriginalCaption && mediaInfo.node?.caption) {
        parts.push(`Original caption: ${mediaInfo.node.caption}`);
    }

    return parts.join("\n");
}

/* Getting the media: saved copy first, then the stored original, then the quote */

async function downloadFrom(sock, message) {
    const reuploadRequest =
        typeof sock?.updateMediaMessage === "function"
            ? sock.updateMediaMessage.bind(sock)
            : undefined;

    return downloadMediaMessage(message, "buffer", {}, {
        logger: quietLogger,
        ...(reuploadRequest ? { reuploadRequest } : {})
    });
}

async function getMedia(sock, msg, context, quotedInfo) {
    const stanzaId = context.stanzaId;

    const cached = viewOnceCache.get(stanzaId);

    if (cached) {
        return { buffer: cached.buffer, type: cached.type, node: cached.node };
    }

    const chatId = context.remoteJid || msg.key.remoteJid;
    let original = store.messages[chatId]?.[stanzaId] || store.messages[msg.key.remoteJid]?.[stanzaId];

    // The same chat can be stored under the phone-number id or the new hidden "@lid" id.
    if (!original) {
        for (const chat of Object.values(store.messages)) {
            if (chat?.[stanzaId]) { original = chat[stanzaId]; break; }
        }
    }

    if (original?.message) {
        try {
            const buffer = await downloadFrom(sock, original);

            if (buffer?.length) {
                const info = extractViewOnceMedia(original.message) || quotedInfo;
                if (info) return { buffer, type: info.type, node: info.node };
            }
        } catch (error) {
            console.log("[VV] stored original failed:", error.message);
        }
    }

    if (!quotedInfo) return null;

    if (!quotedInfo.node?.mediaKey?.length) {
        throw new Error("WhatsApp sent this view-once ONLY to your phone, not to the bot (linked device). Since WhatsApp's 2024 update this happens for many view-once messages, and no bot can open those. View-once messages that WhatsApp does deliver to the bot are saved the moment they arrive (kept 48 hours, even after a restart), and .vv opens them.");
    }

    const quotedMessage = {
        key: {
            remoteJid: msg.key.remoteJid,
            id: stanzaId,
            participant: context.participant,
            fromMe: Boolean(context.fromMe)
        },
        message: context.quotedMessage
    };

    const buffer = await downloadFrom(sock, quotedMessage);

    return { buffer, type: quotedInfo.type, node: quotedInfo.node };
}

/* Subcommands that need no replied message */

function handleSettings(sock, from, msg, args, chatId, prefix) {
    const sub = String(args[0] || "").toLowerCase();
    const action = String(args[1] || "").toLowerCase();
    const preferences = getPreferences(chatId);
    const reply = text => say(sock, from, msg, text);
    const flag = value => (value ? "ON" : "OFF");

    if (sub === "caption") {
        if (action === "set") {
            const value = args.slice(2).join(" ");
            if (!value) return reply(`Usage: ${prefix}vv caption set <text|none>`);

            preferences.customCaption = value.toLowerCase() === "none" ? "" : value;
            savePreferences(chatId, preferences);

            return reply(`✅ VV caption ${preferences.customCaption ? "updated" : "disabled"}.`);
        }

        if (action === "default") {
            preferences.customCaption = defaultCaption();
            savePreferences(chatId, preferences);
            return reply("✅ VV caption restored to default.");
        }

        if (action === "show") {
            return reply(`Current caption: ${preferences.customCaption || "Disabled"}`);
        }

        return reply([
            `*${prefix}vv caption set <text>*`,
            `*${prefix}vv caption set none*`,
            `*${prefix}vv caption default*`,
            `*${prefix}vv caption show*`
        ].join("\n"));
    }

    if (sub === "info") {
        const type = String(args[2] || "").toLowerCase();
        const fields = {
            sender: "showSenderInfo",
            file: "showFileInfo",
            original: "showOriginalCaption"
        };

        if (action === "status") {
            return reply([
                `Sender info: ${flag(preferences.showSenderInfo)}`,
                `File info: ${flag(preferences.showFileInfo)}`,
                `Original caption: ${flag(preferences.showOriginalCaption)}`
            ].join("\n"));
        }

        if (!["on", "off"].includes(action) || !fields[type]) {
            return reply([
                `Usage: ${prefix}vv info on|off sender|file|original`,
                `${prefix}vv info status`
            ].join("\n"));
        }

        preferences[fields[type]] = action === "on";
        savePreferences(chatId, preferences);

        return reply(`✅ VV ${type} info ${action.toUpperCase()}.`);
    }

    if (["settings", "prefs"].includes(sub)) {
        return reply([
            "╭━━〔 ⚙️ *VV SETTINGS* 〕━━⬣",
            `┃ Caption: ${preferences.customCaption || "Disabled"}`,
            `┃ Sender info: ${flag(preferences.showSenderInfo)}`,
            `┃ File info: ${flag(preferences.showFileInfo)}`,
            `┃ Original caption: ${flag(preferences.showOriginalCaption)}`,
            "╰━━━━━━━━━━━━━━━━━━⬣"
        ].join("\n"));
    }

    if (sub === "clean" || sub === "clear") {
        return reply("ℹ️ Saved view-once copies clear themselves after 48 hours.");
    }

    if (sub === "help") {
        return reply([
            "╭━━〔 👁️ *VIEW-ONCE (VV)* 〕━━⬣",
            `┃ Reply to a view-once photo, video or audio with *${prefix}vv*`,
            `┃ ${prefix}vv dm — send it to the owner's private chat instead`,
            `┃ ${prefix}vv caption set <text> — set caption`,
            `┃ ${prefix}vv caption default — reset caption`,
            `┃ ${prefix}vv info on|off sender|file|original`,
            `┃ ${prefix}vv settings — show preferences`,
            "╰━━━━━━━━━━━━━━━━━━⬣"
        ].join("\n"));
    }

    return null;
}

module.exports = {
    name: "vv",
    aliases: ["viewonce", "reveal", "readviewonce"],
    description: "Retrieve view-once media from a quoted message",
    category: "utility",

    async execute(sock, from, args, msg, extra = {}) {
        const sender = extra.sender || msg?.key?.participant || msg?.key?.remoteJid;

        if (!isOwner(sender, extra)) {
            return say(sock, from, msg, "❌ Owner only.");
        }

        const chatId = msg?.key?.remoteJid || from;
        const prefix = extra.prefix || config.PREFIX || ".";
        const sub = String(args[0] || "").toLowerCase();

        const handled = handleSettings(sock, from, msg, args, chatId, prefix);
        if (handled) return handled;

        const context = findQuotedContext(msg?.message);

        if (!context?.quotedMessage) {
            return say(sock, from, msg, `❌ Reply directly to a view-once photo, video or audio with *${prefix}vv*.`);
        }

        const quotedInfo = extractViewOnceMedia(context.quotedMessage);

        // Not recognisable as view-once from the quote, and nothing saved for it.
        if (!quotedInfo && !viewOnceCache.get(context.stanzaId)) {
            return say(sock, from, msg, "❌ That message doesn't look like a view-once photo, video or audio.");
        }

        let destination = from;

        if (sub === "dm") {
            const ownerNumber = cleanNumber(extra.sessionOwner) || cleanNumber(sender);

            if (!ownerNumber) {
                return say(sock, from, msg, "❌ I couldn't work out the owner's number. Use *.vv* to send it in this chat.");
            }

            destination = `${ownerNumber}@s.whatsapp.net`;
        }

        try {
            const media = await getMedia(sock, msg, context, quotedInfo);

            if (!media?.buffer?.length) {
                throw new Error("WhatsApp gave back an empty file. This view-once may have arrived before the bot saved it. Ask for a new one.");
            }

            const sizeMB = media.buffer.length / (1024 * 1024);

            if (sizeMB > MAX_SIZE_MB) {
                throw new Error(`The media is ${sizeMB.toFixed(1)} MB; the VV limit is ${MAX_SIZE_MB} MB.`);
            }

            const caption = buildCaption(
                getPreferences(chatId),
                media,
                cleanNumber(context.participant || context.remoteJid)
            );

            const options = destination === from ? { quoted: msg } : undefined;

            if (media.type === "image") {
                await sock.sendMessage(destination, {
                    image: media.buffer,
                    ...(caption ? { caption } : {})
                }, options);
            } else if (media.type === "video") {
                await sock.sendMessage(destination, {
                    video: media.buffer,
                    ...(caption ? { caption } : {}),
                    ...(media.node?.seconds ? { seconds: media.node.seconds } : {})
                }, options);
            } else {
                await sock.sendMessage(destination, {
                    audio: media.buffer,
                    mimetype: media.node?.mimetype || "audio/mp4",
                    ptt: Boolean(media.node?.ptt)
                }, options);
            }

            if (destination !== from) {
                await say(sock, from, msg, "✅ Retrieved. Sent to the owner's private chat.");
            }
        } catch (error) {
            console.error("[3X] VV retrieval failed:", error.message);
            const reason = String(error?.message || "");
            if (/cannot derive from empty media key|empty media key|missing media key/i.test(reason)) {
                return say(sock, from, msg, "❌ WhatsApp sent this view-once only to your phone, not to the bot, so it cannot be opened. View-once messages that do reach the bot are saved automatically and open with .vv.");
            }
            return say(sock, from, msg, `❌ Could not retrieve that media: ${reason || "Unknown error"}`);
        }
    }
};
