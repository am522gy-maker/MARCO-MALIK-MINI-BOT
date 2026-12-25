"use strict";
/**
 * Bridge between the ONE website (Server 1 panel) and the Server 2 bot sessions.
 * The Settings page writes straight into each Server 2 number's own settings file
 * (DATA_DIR/server-two/sessions/e1/<number>/data/settings.json); the running bot
 * reloads it automatically (server-two/utils/settingsStore.js watches the file).
 */
const fs = require("fs");
const path = require("path");
const s2 = require("./server2Manager");

const TOGGLES2 = {
    anticall: ["Anti-Call", "Reject incoming calls"],
    antidelete: ["Anti-Delete", "Resend deleted messages to you"],
    antiedit: ["Anti-Edit", "Show edited messages"],
    antilinkall: ["Anti-Link (all groups)", "Delete links in every group"],
    antitag: ["Anti-Tag", "Block mass tagging"],
    antibot: ["Anti-Bot", "Remove other bots from groups"],
    autobio: ["Auto Bio", "Rotate your WhatsApp bio"],
    autolike: ["Auto Status Like", "Like every status"],
    autoread: ["Auto Read", "Mark messages read"],
    autotyping: ["Auto Typing", "Show typing before replies"],
    autorecording: ["Auto Recording", "Show recording status"],
    autoview: ["Auto Status View", "View all statuses"],
    autoreactDM: ["Auto React (DM)", "React to private messages"],
    chatbotDM: ["AI Chatbot (DM)", "Reply in private chats with AI"],
    wapresence: ["Always Online", "Stay online"],
    welcomegoodbye: ["Welcome / Goodbye", "Greet members in groups"],
    autostatusreply: ["Auto Status Reply", "Reply to statuses"]
};
const DEFAULTS2 = { autoview: true, welcomegoodbye: true, chatbotDM: false, autoreactDM: false };
const TEXTS2 = { botName: 60, prefix: 3, menutype: 10 };
const MODES2 = ["public", "private", "self"];

function settingsFile(phone) { return path.join(s2.sessionDir(phone), "data", "settings.json"); }

function load(phone) {
    try { return JSON.parse(fs.readFileSync(settingsFile(phone), "utf8")); } catch { return {}; }
}
function save(phone, obj) {
    const f = settingsFile(phone);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
    fs.renameSync(tmp, f);
}
function patch(phone, changes) {
    const cur = load(phone);
    Object.assign(cur, changes);
    save(phone, cur);
    return cur;
}

function me(phone) {
    const st = load(phone);
    const out = {
        server: 2,
        phone,
        linked: s2.isLinked(phone),
        running: s2.isRunning(phone),
        online: s2.isOnline(phone),
        toggles: {},
        texts: {},
        mode: String(st.mode || "public"),
        hasMenuImage: fs.existsSync(path.join(s2.sessionDir(phone), "assets", "bot.jpg")),
        hasMenuSong: fs.existsSync(path.join(s2.sessionDir(phone), "assets", "menu-song.mp3"))
    };
    for (const k of Object.keys(TOGGLES2)) out.toggles[k] = Boolean(k in st ? st[k] : DEFAULTS2[k]);
    for (const k of Object.keys(TEXTS2)) {
        if (k === "prefix") out.texts[k] = String(st[k] || ".");
        else if (k === "menutype") out.texts[k] = /^(list|button)$/i.test(String(st[k] || "")) ? String(st[k]).toLowerCase() : "button";
        else out.texts[k] = st[k] === undefined || st[k] === null ? "" : String(st[k]);
    }
    return out;
}

async function apply(phone, body = {}) {
    const changes = {};
    if (body.toggles && typeof body.toggles === "object") {
        for (const k of Object.keys(TOGGLES2)) if (k in body.toggles) changes[k] = Boolean(body.toggles[k]);
    }
    if (body.texts && typeof body.texts === "object") {
        for (const [k, max] of Object.entries(TEXTS2)) {
            if (k in body.texts) {
                const value = String(body.texts[k] || "").trim();
                if (k === "prefix") changes[k] = (value || ".").slice(0, max);
                else if (k === "menutype") changes[k] = /^(list|button)$/i.test(value) ? value.toLowerCase() : "button";
                else changes[k] = value.slice(0, max);
            }
        }
    }
    if (body.mode && MODES2.includes(body.mode)) changes.mode = body.mode;
    patch(phone, changes);
    let warning = "";
    if (changes.botName) {
        // keep the per-number config copy in sync (server-two/config/runtimeSettings.js)
        try {
            const cf = path.join(s2.sessionDir(phone), "config", "botSettings.json");
            let c = {}; try { c = JSON.parse(fs.readFileSync(cf, "utf8")); } catch { /* new */ }
            c.botName = changes.botName;
            fs.mkdirSync(path.dirname(cf), { recursive: true });
            fs.writeFileSync(cf, JSON.stringify(c, null, 2));
        } catch { /* ignore */ }
        const r = await ask(phone, { type: "profile_name", name: changes.botName.slice(0, 25) });
        if (r && !r.ok) warning = "Name saved, but WhatsApp did not update the profile name: " + (r.error || "unknown");
        else if (!r) warning = "Name saved; the WhatsApp profile name updates when this bot is online.";
    }
    return warning;
}

function setMenuImage(phone, buf) {
    const dir = path.join(s2.sessionDir(phone), "assets");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "bot.jpg"), buf);
    return ask(phone, { type: "profile_picture", base64: buf.toString("base64") });
}

function resetMenuImage(phone) {
    fs.rmSync(path.join(s2.sessionDir(phone), "assets", "bot.jpg"), { force: true });
    const def = path.join(require("../panel/paths").ROOT, "server-two", "assets", "bot.jpg");
    if (fs.existsSync(def)) return setMenuImage(phone, fs.readFileSync(def));
    return Promise.resolve(null);
}

function menuImagePath(phone) {
    const own = path.join(s2.sessionDir(phone), "assets", "bot.jpg");
    return fs.existsSync(own) ? own : path.join(require("../panel/paths").ROOT, "server-two", "assets", "bot.jpg");
}

function setMenuSong(phone, buf) {
    const dir = path.join(s2.sessionDir(phone), "assets");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "menu-song.mp3"), buf);
    patch(phone, { menusong: true });
    return { ok: true };
}

function resetMenuSong(phone) {
    fs.rmSync(path.join(s2.sessionDir(phone), "assets", "menu-song.mp3"), { force: true });
    patch(phone, { menusong: false });
}

function menuSongPath(phone) {
    const f = path.join(s2.sessionDir(phone), "assets", "menu-song.mp3");
    return fs.existsSync(f) ? f : null;
}

const waits = new Map();
function ask(phone, msg, timeout = 6000) {
    return new Promise(resolve => {
        const requestId = Date.now() + "-" + Math.random().toString(36).slice(2);
        const timer = setTimeout(() => { waits.delete(requestId); resolve(null); }, timeout);
        waits.set(requestId, { resolve, timer });
        if (!s2.sendToChild(phone, { ...msg, requestId })) { clearTimeout(timer); waits.delete(requestId); resolve(null); }
    });
}
function settle(msg) {
    if (!msg || !msg.requestId || !waits.has(msg.requestId)) return;
    const w = waits.get(msg.requestId);
    clearTimeout(w.timer); waits.delete(msg.requestId);
    w.resolve(msg);
}

module.exports = { TOGGLES2, TEXTS2, DEFAULTS2, load, save, patch, me, apply, setMenuImage, resetMenuImage, menuImagePath, setMenuSong, resetMenuSong, menuSongPath, settle, settingsFile };
