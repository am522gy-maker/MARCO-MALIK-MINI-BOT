"use strict";
/**
 * .pair1 <number> / .pair2 <number>  — Server 1 (3X LEGENDS) commands.
 *   .pair1 923001234567  -> pairing code for SERVER 1
 *   .pair2 923001234567  -> pairing code for SERVER 2
 * Works in private chat (anyone) and in groups (owner only, code is sent privately).
 */
const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const hub = require("./pairHub");
const config = require("../config");

const fmt = c => { const s = String(c || ""); return s.length === 8 ? s.slice(0, 4) + "-" + s.slice(4) : s; };

const cool = new Map();
function allowed(key, ms) {
    const now = Date.now();
    if (now - (cool.get(key) || 0) < ms) return false;
    cool.set(key, now);
    if (cool.size > 5000) cool.delete(cool.keys().next().value);
    return true;
}

const NAME = s => (s === 2 ? "SERVER 2 · MARCO MALIK MINI BOT" : "SERVER 1 · 3X LEGENDS MINI BOT");

async function run(server, sock, msg, args, extra = {}) {
    const jid = extra.from || msg.key.remoteJid;
    const inGroup = String(jid).endsWith("@g.us");
    const isOwner = Boolean(extra.isOwner || extra.fromMe);
    const p = extra.prefix || config.prefix || ".";
    const react = e => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => { });

    if (inGroup && !isOwner) {
        return sock.sendMessage(jid, { text: `🔗 Send *${p}pair${server} <number>* to me in a *private chat* to get a ${NAME(server)} pairing code.` }, { quoted: msg });
    }
    let dest = jid;
    if (inGroup && sock.user?.id) { try { dest = jidNormalizedUser(sock.user.id); } catch { /* ignore */ } }
    const reply = text => sock.sendMessage(dest, { text }, { quoted: inGroup ? undefined : msg });

    const sender = String(msg.key.participant || msg.key.remoteJid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    const number = String((args || []).join(" ")).replace(/\D/g, "");
    if (!number) {
        return reply(`🔗 *${NAME(server)} — PAIRING*\n\nUsage: *${p}pair${server} 923001234567*\n(number with country code, digits only)\n\nThis links that number's WhatsApp to *Server ${server}*.`);
    }
    if (number.length < 10 || number.length > 15) return reply(`❌ Invalid number. Example: *${p}pair${server} 923001234567*`);
    if (sender && !allowed("s:" + sender, 15000)) return reply("⏳ Please wait a few seconds before the next request.");
    if (!hub.allowed(number)) return reply("⏳ Too many pairing requests for this number. Wait 5 minutes.");

    await react("⏳");
    try {
        const code = await hub.request(server, number);
        await react("🎉");
        await reply(`✅ *${NAME(server)}*\n\n🔑 *PAIRING CODE:* \`${fmt(code)}\`\n📱 +${number}\n\n📲 WhatsApp → Linked devices → Link a device → *Link with phone number instead* → enter the code.\n\n⚠️ Enter it right away — it expires in about 60 seconds.\n_After linking, the welcome message with your settings login code is sent on WhatsApp._`);
    } catch (e) {
        await react("❌");
        await reply("⚠️ " + String(e.message || e).replace(/✅/g, "").trim());
    }
}

module.exports = { run, fmt, NAME };
