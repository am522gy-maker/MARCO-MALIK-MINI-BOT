"use strict";
/**
 * TELEGRAM PAIRING BOT — PAIR 1 + PAIR 2 from one Telegram bot.
 *
 *  /start        -> buttons: PAIR 1 / PAIR 2 / Status / Settings Code / Channel
 *  <number>      -> pairing code for the chosen pair (PAIR 1 or PAIR 2)
 *  /pair1 <num>  -> PAIR 1 pairing code   /pair2 <num> -> PAIR 2 pairing code
 *  /code         -> new settings login code (works for PAIR 1 + PAIR 2 settings page)
 *  /status       -> what is connected
 *
 * Token + owner: TELEGRAM_BOT_TOKEN / TELEGRAM_OWNER_ID variables, or the Admin panel
 * (saved in DATA_DIR/telegram.json). Only the owner id can use the bot.
 */
const fs = require("fs");
const path = require("path");
const axios = require("axios");

const DATA_DIR = require("../panel/paths").DATA_DIR;
const CFG = path.join(DATA_DIR, "telegram.json");

let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(CFG, "utf8")) || {}; } catch { cfg = {}; }
function saveCfg() { try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2)); } catch { /* ignore */ } }

// Local .env (dev machines) is also honoured, so the bot works the same
// locally and on Railway. On Railway the Variables win because dotenv
// never overwrites variables that are already set.
try { require("dotenv").config({ path: path.join(__dirname, "..", ".env") }); } catch { /* ignore */ }

const token = () => String(process.env.TELEGRAM_BOT_TOKEN || cfg.token || "").trim();
// Built-in owner of the pairing bot. TELEGRAM_OWNER_ID or the Admin panel value replaces it.
const DEFAULT_OWNER_ID = "9007707112";
const ownerId = () => String(process.env.TELEGRAM_OWNER_ID || cfg.ownerId || DEFAULT_OWNER_ID).trim();
// Master switch: TELEGRAM_ENABLED=0 (or "off"/"false") turns the Telegram
// pairing bot OFF completely, even when a token is present. Anything else
// (including unset) means ON whenever a token exists.
const enabled = () => !/^(0|false|off|no)$/i.test(String(process.env.TELEGRAM_ENABLED ?? "1").trim());

let running = false, loopTimer = null, stopFlag = false, lastError = "", me = null, offset = Number(cfg.offset || 0);
const waiting = new Map();   // chatId -> server (1|2)
const hits = new Map();      // chatId -> timestamps
let api = null;              // { pair1, pair2, status, issueCode }

const tlog = (...a) => console.log("[telegram]", ...a);

async function tg(method, body = {}, timeout = 65000) {
    const t = token();
    if (!t) throw new Error("TELEGRAM_BOT_TOKEN missing");
    const r = await axios.post(`https://api.telegram.org/bot${t}/${method}`, body, { timeout, validateStatus: () => true });
    if (r.data && r.data.ok === false) {
        if (r.data.error_code === 409) tlog("409 Conflict: another bot is using this token (old deployment still running?).");
        else if (r.data.error_code === 401) tlog("401: token is wrong or revoked.");
        throw new Error(r.data.description || "Telegram error");
    }
    return r.data && r.data.result;
}
const say = (chatId, text, extra = {}) => tg("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true, ...extra }).catch(e => { lastError = e.message; });

function allowed(from) {
    const o = ownerId();
    if (!o) return false;
    return String(from?.id || "") === o;
}
function limited(chatId) {
    const now = Date.now();
    const l = (hits.get(chatId) || []).filter(t => now - t < 60000);
    l.push(now); hits.set(chatId, l);
    return l.length > 12;
}

// Brand links (same values as Server 2 brand.js)
const CHANNEL_URL = "https://whatsapp.com/channel/0029VbE1PSOGzzKS8DCvLM32";

// User-facing pair names: PAIR 1 / PAIR 2 (internal engine stays 1 / 2)
const pairName = n => (Number(n) === 2 ? "PAIR 2" : "PAIR 1");
const pairFull = n => (Number(n) === 2 ? "PAIR 2 — MARCO MALIK MINI BOT" : "PAIR 1 — 3X LEGENDS MINI BOT");

const HOME_TEXT =
    "👑 <b>MARCO MALIK MINI BOT</b>\n" +
    "✨ <b>DEVELOPER:</b> Marco Malik\n" +
    "⚡ Fast & Powerful  •  🔒 100% Secure  •  🤖 Auto Reply\n" +
    "💎 <i>Premium Experience • Fast • Secure • 24/7 Online</i>\n\n" +
    "━━━━━━━━━━━━━━━\n" +
    "📱 <b>PAIR YOUR WHATSAPP</b>\n" +
    "Choose your pair below, then send your number:\n\n" +
    "🔷 <b>PAIR 1</b> — 3X LEGENDS MINI BOT\n" +
    "🟣 <b>PAIR 2</b> — MARCO MALIK MINI BOT\n\n" +
    "⚡ <code>/pair1 923001234567</code> — PAIR 1 code\n" +
    "⚡ <code>/pair2 923001234567</code> — PAIR 2 code\n\n" +
    "<i>One website, one admin panel & one settings code for both pairs.</i>\n" +
    "⭐ <b>Join now & enjoy the best experience!</b>";

const KB_MAIN = {
    inline_keyboard: [
        [{ text: "🔷 PAIR 1 — 3X LEGENDS", callback_data: "s:1" }, { text: "🟣 PAIR 2 — MARCO MALIK", callback_data: "s:2" }],
        [{ text: "📊 Status", callback_data: "status" }, { text: "🔑 Settings Code", callback_data: "code" }],
        [{ text: "📢 WhatsApp Channel", url: CHANNEL_URL }]
    ]
};

async function home(chatId) {
    waiting.delete(chatId);
    try {
        const img = path.join(__dirname, "..", "server-two", "assets", "telegram_start.jpg");
        if (fs.existsSync(img)) {
            const FormData = require("form-data");
            const form = new FormData();
            form.append("chat_id", chatId);
            form.append("caption", HOME_TEXT);
            form.append("parse_mode", "HTML");
            form.append("reply_markup", JSON.stringify(KB_MAIN));
            form.append("photo", fs.createReadStream(img));
            await axios.post(`https://api.telegram.org/bot${token()}/sendPhoto`, form, { headers: form.getHeaders(), timeout: 30000 });
            return;
        }
    } catch { /* fall through to the text message */ }
    return say(chatId, HOME_TEXT, { reply_markup: KB_MAIN });
}

async function statusText() {
    try { return await api.status(); } catch (e) { return "Status unavailable: " + e.message; }
}

async function startPair(chatId, server, raw) {
    const number = String(raw || "").replace(/\D/g, "");
    if (number.length < 8 || number.length > 15) {
        return say(chatId, `❌ Invalid number.\n\nSend the number with the country code, digits only, no + sign.\nExample: <code>923001234567</code>\n\n<i>${pairName(server)} is selected.</i>`);
    }
    await say(chatId, `⏳ Creating the ${pairName(server)} pairing code for <code>${number}</code> ...`);
    try {
        const code = server === 2 ? await api.pair2(number, "telegram") : await api.pair1(number, "telegram");
        waiting.delete(chatId);
        await say(chatId,
            `✅ <b>${pairFull(server)} PAIRING CODE</b>\n\n<code>${formatCode(code)}</code>\n\n` +
            `Tap the code to copy it.\n\n📱 WhatsApp → <b>Settings</b> → <b>Linked devices</b> → <b>Link a device</b> → <b>Link with phone number instead</b> → paste the code.\n\n` +
            `_When it connects, your settings login code is sent to you on WhatsApp._`,
            { reply_markup: KB_MAIN });
        watchLink(chatId, server, number);
    } catch (e) {
        const msg = String(e.message || e);
        if (/already linked/i.test(msg)) {
            return say(chatId, `✅ <code>${number}</code> ${msg.replace(/✅/g, "").trim()}`, { reply_markup: KB_MAIN });
        }
        return say(chatId, `❌ ${msg.replace(/[<>&]/g, "")}\n\nTry again: choose ${pairName(server)}, then send the number.`, { reply_markup: KB_MAIN });
    }
}

function formatCode(code) {
    const c = String(code || "");
    return c.length === 8 ? c.slice(0, 4) + "-" + c.slice(4) : c;
}

function watchLink(chatId, server, number) {
    const started = Date.now();
    const t = setInterval(async () => {
        try {
            const st = await api.linked(server, number);
            if (st) {
                clearInterval(t);
                await say(chatId, `🎉 <b>${pairName(server)} connected!</b>\n\n📱 <code>${number}</code> is now running on ${pairName(server)}.\n\n🔐 Your settings login code has been sent on WhatsApp. Open the website → Settings → choose <b>${pairName(server)}</b>.`, { reply_markup: KB_MAIN });
            } else if (Date.now() - started > 6 * 60 * 1000) clearInterval(t);
        } catch { /* ignore */ }
    }, 5000);
    t.unref?.();
}

async function onUpdate(u) {
    if (u.callback_query) {
        const q = u.callback_query, chatId = q.message?.chat?.id, from = q.from;
        await tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => { });
        if (!allowed(from)) return say(chatId, "⛔ This bot is private (owner only).");
        const d = String(q.data || "");
        if (d === "s:1" || d === "s:2") {
            const server = Number(d.slice(2));
            waiting.set(chatId, server);
            return say(chatId, `${server === 2 ? "🟣" : "🔷"} <b>${pairFull(server)}</b> selected.\n\n📱 Send your WhatsApp number with country code:\nExample: <code>923001234567</code>\n\n<i>👑 MARCO MALIK MINI BOT • Premium Experience • 24/7 Online</i>`, { reply_markup: { inline_keyboard: [[{ text: "« Back", callback_data: "home" }]] } });
        }
        if (d === "status") return say(chatId, await statusText(), { reply_markup: KB_MAIN });
        if (d === "code") return sendCode(chatId);
        if (d === "home") return home(chatId);
        return;
    }
    const m = u.message;
    if (!m || !m.chat) return;
    const chatId = m.chat.id, from = m.from;
    const text = String(m.text || "").trim();
    if (!text) return;
    if (!allowed(from)) {
        if (!ownerId() && text.startsWith("/start")) {
            cfg.ownerId = String(from.id); saveCfg();
            tlog("owner auto-bound:", from.id);
            await say(chatId, `👑 You are now the owner of this bot.\nTelegram ID: <code>${from.id}</code>`);
            return home(chatId);
        }
        if (text.startsWith("/start")) return say(chatId, "⛔ This bot is private.\nAsk the owner to add your Telegram ID to TELEGRAM_OWNER_ID.");
        return;
    }
    if (limited(chatId)) return say(chatId, "⏳ Too many requests. Wait a minute.");
    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, "");
    if (cmd === "/start" || cmd === "/pair" || cmd === "/menu") return home(chatId);
    if (cmd === "/status") return say(chatId, await statusText(), { reply_markup: KB_MAIN });
    if (cmd === "/code") {
        const arg = text.split(/\s+/)[1];
        if (arg) return onTextForCode(chatId, arg);
        return say(chatId, "🔑 Send your WhatsApp number: <code>/code 923001234567</code>\n<i>The code works for PAIR 1 and PAIR 2 settings.</i>");
    }
    if (cmd === "/cancel" || cmd === "/stop") { waiting.delete(chatId); return say(chatId, "Cancelled.", { reply_markup: KB_MAIN }); }
    if (cmd === "/pair1" && !text.split(/\s+/)[1]) { waiting.set(chatId, 1); return say(chatId, "🔷 <b>PAIR 1 — 3X LEGENDS MINI BOT</b> selected.\n\n📱 Send your WhatsApp number with country code."); }
    if (cmd === "/pair2" && !text.split(/\s+/)[1]) { waiting.set(chatId, 2); return say(chatId, "🟣 <b>PAIR 2 — MARCO MALIK MINI BOT</b> selected.\n\n📱 Send your WhatsApp number with country code."); }
    if (cmd === "/server1") { waiting.set(chatId, 1); return say(chatId, "🔷 <b>PAIR 1 — 3X LEGENDS MINI BOT</b> selected.\n\n📱 Send your WhatsApp number with country code."); }
    if (cmd === "/server2") { waiting.set(chatId, 2); return say(chatId, "🟣 <b>PAIR 2 — MARCO MALIK MINI BOT</b> selected.\n\n📱 Send your WhatsApp number with country code."); }
    if (cmd === "/id") return say(chatId, `Your Telegram ID: <code>${from.id}</code>`);
    if (cmd === "/help") return say(chatId, "<b>Commands</b>\n/start — choose PAIR 1 or PAIR 2\n/pair1 923001234567 — PAIR 1 pairing code\n/pair2 923001234567 — PAIR 2 pairing code\n/status — what is connected\n/code — new settings login code\n/id — your Telegram ID\n\nOr press PAIR 1 / PAIR 2, then send your WhatsApp number.", { reply_markup: KB_MAIN });
    if (cmd === "/pair1") return startPair(chatId, 1, text.split(/\s+/)[1]);
    if (cmd === "/pair2") return startPair(chatId, 2, text.split(/\s+/)[1]);

    const digits = text.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15 && digits.length === text.replace(/[\s+-]/g, "").length) {
        const server = waiting.get(chatId);
        if (!server) return say(chatId, "First choose your pair:\n🔷 PAIR 1 or 🟣 PAIR 2", { reply_markup: KB_MAIN });
        return startPair(chatId, server, digits);
    }
    return say(chatId, "Send a WhatsApp number (with country code) after choosing PAIR 1 or PAIR 2, or use /help.", { reply_markup: KB_MAIN });
}

async function sendCode(chatId) {
    return say(chatId, "🔑 Send your WhatsApp number: <code>/code 923001234567</code>\n<i>The code works for PAIR 1 and PAIR 2 settings.</i>");
}

async function onTextForCode(chatId, raw) {
    const number = String(raw || "").replace(/\D/g, "");
    try {
        const code = api.issueCode(number);
        let site = ""; try { site = String(require("../config/config").SITE_URL || "").replace(/\/+$/, ""); } catch { /* ignore */ }
        return say(chatId, `🔐 <b>SETTINGS LOGIN — PAIR 1 + PAIR 2</b>\n\n🌐 ${site ? site + "/settings" : "Open the bot website → Settings"}\n📱 <code>${number}</code>\n🔑 Code: <code>${code}</code>\n\n<i>A newer code replaces the older one (including the one sent on WhatsApp).</i>`);
    } catch (e) {
        return say(chatId, "❌ " + String(e.message || e).replace(/[<>&]/g, ""));
    }
}

async function pollLoop() {
    if (!token() || !enabled()) { running = false; return; }
    running = true; stopFlag = false;
    try { me = await tg("getMe", {}, 15000); cfg.username = me?.username || ""; saveCfg(); tlog(`connected as @${me.username}`); }
    catch (e) { lastError = e.message; tlog("getMe failed:", e.message); }
    // A leftover webhook would swallow every update (getUpdates then fails).
    // Clear it once at startup so polling always owns the bot after deploy.
    try { await tg("deleteWebhook", { drop_pending_updates: false }, 15000); }
    catch (e) { tlog("deleteWebhook:", e.message); }
    while (!stopFlag) {
        if (token() !== loopToken) { break; } // token changed -> restart
        try {
            const updates = await tg("getUpdates", { offset, timeout: 50, allowed_updates: ["message", "callback_query"] }, 70000);
            for (const u of updates || []) {
                offset = Math.max(offset, Number(u.update_id) + 1);
                cfg.offset = offset; saveCfg();
                try { await onUpdate(u); } catch (e) { tlog("update error:", e.message); }
            }
        } catch (e) {
            lastError = e.message;
            if (/401/.test(e.message)) await new Promise(r => setTimeout(r, 60000));
            else if (/409/.test(e.message)) await new Promise(r => setTimeout(r, 10000)); // old deployment polling -> retry soon, we win once it stops
            else await new Promise(r => setTimeout(r, 5000));
        }
    }
    running = false;
    if (!stopFlag && loopTimer) loopTimer = setTimeout(pollLoop, 1000);
}

let loopToken = "";
function start(opts = {}) {
    api = { ...api, ...opts };
    stop();
    if (!enabled()) { tlog("Telegram pairing is OFF (TELEGRAM_ENABLED=0). Set it to 1 and redeploy to turn it on."); return; }
    loopToken = token();
    if (!loopToken) { tlog("no token — Telegram pairing disabled (set TELEGRAM_BOT_TOKEN or save it in the Admin panel)."); return; }
    pollLoop();
}
function stop() {
    stopFlag = true;
    if (loopTimer) { clearTimeout(loopTimer); loopTimer = null; }
}
function restart() { stop(); setTimeout(() => start(), 500); }

function getStatus() {
    return {
        enabled: enabled(),
        configured: Boolean(token()),
        hasToken: Boolean(token()),
        tokenHint: token() ? token().slice(0, 8) + "…" + token().slice(-4) : "",
        fromEnv: Boolean(process.env.TELEGRAM_BOT_TOKEN),
        ownerId: ownerId(),
        ownerFromEnv: Boolean(process.env.TELEGRAM_OWNER_ID),
        username: me?.username || cfg.username || "",
        running,
        lastError
    };
}
function setConfig({ token: t, ownerId: o }) {
    if (t !== undefined && t !== null) cfg.token = String(t).trim();
    if (o !== undefined && o !== null) cfg.ownerId = String(o).replace(/\D/g, "");
    saveCfg();
    restart();
    return getStatus();
}

module.exports = { start, stop, restart, getStatus, setConfig, enabled };
