"use strict";
// Channel Auto React - each connected account reacts to NEW posts of its chosen channel,
// using its own genuine WhatsApp account. One reaction per post, no bulk/fake engagement.
const settingsStore = require("./settingsStore");

const EMOJIS = ["❤️", "🥰", "😍", "💖", "💕", "✨", "🔥", "💗", "💘", "🌹", "😘", "💝"];
const MAX_AGE_MS = 10 * 60 * 1000;      // only react to fresh posts
const seen = new Map();                 // phone -> Set(serverId) (anti double reaction)
const inFlight = new Map();             // phone -> Set(serverId) (avoid parallel duplicate sends)
const key = phone => `${phone}_channelreact`;

function getConfig(phone) {
    const c = settingsStore.get(key(phone), null) || {};
    return { enabled: Boolean(c.enabled), channelJid: c.channelJid || null, emojiIndex: Number(c.emojiIndex) || 0 };
}
function saveConfig(phone, cfg) { settingsStore.set(key(phone), cfg); }

// accepts: channel link, invite code or xxxx@newsletter
function parseChannel(input) {
    const t = String(input || "").trim();
    if (/@newsletter$/i.test(t)) return { jid: t };
    const m = t.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i) || t.match(/^(0029[A-Za-z0-9_-]{6,})$/);
    return m ? { code: m[1] } : null;
}

async function resolveChannel(sock, input) {
    const p = parseChannel(input);
    if (!p) throw new Error("Invalid WhatsApp Channel link");
    if (typeof sock.newsletterMetadata !== "function") throw new Error("Newsletter API not supported by this connection");
    const meta = p.jid ? await sock.newsletterMetadata("jid", p.jid) : await sock.newsletterMetadata("invite", p.code);
    if (!meta?.id) throw new Error("Channel not found");
    return { jid: meta.id, name: meta.name || meta.thread_metadata?.name?.text || "" };
}

// Make sure this account follows the channel and receives its live updates
async function prepare(sock, jid) {
    try { await sock.newsletterFollow?.(jid); } catch { /* already following / unreadable reply */ }
    try { await sock.subscribeNewsletterUpdates?.(jid); } catch { /* optional on some versions */ }
}

// WhatsApp only sends live channel posts for a few minutes after subscribing,
// so the subscription is renewed every 4 minutes while the bot is online.
const timers = new WeakMap();
function onConnect(sock, phone) {
    const cfg = getConfig(phone);
    if (cfg.enabled && cfg.channelJid) setTimeout(() => prepare(sock, cfg.channelJid), 8000);
    if (timers.has(sock)) return;
    const timer = setInterval(() => {
        const cur = getConfig(phone);
        if (!sock?.user) return;
        if (cur.enabled && cur.channelJid) prepare(sock, cur.channelJid);
    }, 4 * 60 * 1000);
    timer.unref?.();
    timers.set(sock, timer);
    sock.ev?.on?.("connection.update", u => {
        if (u?.connection === "close") { clearInterval(timer); timers.delete(sock); }
    });
}

const serverIdOf = m => m?.key?.serverId || m?.key?.server_id || m?.newsletterServerId || m?.newsletter_server_id ||
    m?.server_id || m?.serverId || m?.messageStubParameters?.find?.(x => /^\d+$/.test(String(x))) || null;

// Called by index.js for every messages.upsert batch of a session
async function handle(sock, phone, messages) {
    const cfg = getConfig(phone);
    if (!cfg.enabled || !cfg.channelJid || typeof sock.newsletterReactMessage !== "function") return;
    for (const m of messages || []) {
        let pending;
        let sidKey;
        try {
            // Channel-owner posts may have fromMe=true; those are still eligible.
            if (!m?.key || m.key.remoteJid !== cfg.channelJid) continue;
            const sid = serverIdOf(m);
            if (!sid) continue;
            const ts = Number(m.messageTimestamp?.low ?? m.messageTimestamp) * 1000;
            if (ts && Date.now() - ts > MAX_AGE_MS) continue;
            const done = seen.get(phone) || new Set();
            pending = inFlight.get(phone) || new Set();
            sidKey = String(sid);
            if (done.has(sidKey) || pending.has(sidKey)) continue;
            pending.add(sidKey);
            inFlight.set(phone, pending);

            await new Promise(r => setTimeout(r, 2000 + Math.random() * 4000)); // natural delay
            const cur = getConfig(phone);
            if (!cur.enabled) continue;
            const emoji = EMOJIS[cur.emojiIndex % EMOJIS.length];
            await sock.newsletterReactMessage(cfg.channelJid, sidKey, emoji);
            done.add(sidKey);
            seen.set(phone, done);
            if (done.size > 500) done.delete(done.values().next().value);
            saveConfig(phone, { ...cur, emojiIndex: (cur.emojiIndex + 1) % EMOJIS.length });
            console.log(`[CHANNEL REACT] ${phone} reacted ${emoji} to ${sid}`);
            try { require("../panel/logger").event({ phone, type: "channelreact", cmd: "channelreact", status: "ok" }); } catch { /* ignore */ }
        } catch (e) {
            console.error("[CHANNEL REACT ERROR]", e.message);
            try { require("../panel/logger").event({ phone, type: "channelreact", status: "error", error: e.message }); } catch { /* ignore */ }
        } finally {
            if (pending && sidKey) pending.delete(sidKey);
        }
    }
}

module.exports = { getConfig, saveConfig, resolveChannel, prepare, onConnect, handle, EMOJIS };
