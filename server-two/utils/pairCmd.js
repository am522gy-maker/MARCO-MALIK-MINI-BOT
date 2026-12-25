"use strict";
/**
 * .pair1 <number> / .pair2 <number>  — Server 2 commands.
 *   .pair1 923001234567  -> pairing code for SERVER 1 (3X LEGENDS MINI BOT)
 *   .pair2 923001234567  -> pairing code for SERVER 2 (MARCO MALIK MINI BOT)
 * Works in private chat (anyone) and in groups (owner only, code is sent privately).
 */
const { jidNormalizedUser } = require("@whiskeysockets/baileys");
const { isOwner } = require("./isOwner");
const pr = require("./pairRequest");
const brand = require("./brand");

const NAME = s => (s === 2 ? "SERVER 2 · MARCO MALIK MINI BOT" : "SERVER 1 · 3X LEGENDS MINI BOT");
const fmt = c => { const s = String(c || ""); return s.length === 8 ? s.slice(0, 4) + "-" + s.slice(4) : s; };
const prefixOf = () => { try { return require("./settingsStore").get("prefix", require("../config/config").prefix || "."); } catch (_) { return "."; } };

const cool = new Map();
function allowedSender(key, ms) {
  const now = Date.now();
  if (now - (cool.get(key) || 0) < ms) return false;
  cool.set(key, now);
  if (cool.size > 5000) cool.delete(cool.keys().next().value);
  return true;
}

async function run(server, sock, msg, args = []) {
  const jid = msg.key.remoteJid;
  const inGroup = String(jid || "").endsWith("@g.us");
  const owner = isOwner(msg);
  const p = prefixOf();
  const react = e => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});

  if (inGroup && !owner) {
    return sock.sendMessage(jid, { text: `🔗 Send *${p}pair${server} <number>* to me in a *private chat* to get a ${NAME(server)} pairing code.` }, { quoted: msg });
  }
  let dest = jid;
  if (inGroup && sock.user?.id) { try { dest = jidNormalizedUser(sock.user.id); } catch { /* ignore */ } }
  const reply = text => sock.sendMessage(dest, { text }, { quoted: inGroup ? undefined : msg });

  const sender = String(msg.key.participant || jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
  const number = String((args || []).join(" ")).replace(/\D/g, "");
  if (!number) {
    return reply(`🔗 *${NAME(server)} — PAIRING*\n\nUsage: *${p}pair${server} 923001234567*\n(number with country code, digits only)\n\nThis links that number's WhatsApp to *Server ${server}*.\n_${brand.FOOTER}_`);
  }
  if (number.length < 10 || number.length > 15) return reply(`❌ Invalid number. Example: *${p}pair${server} 923001234567*`);
  if (sender && !allowedSender("s:" + sender, 15000)) return reply("⏳ Please wait a few seconds before the next request.");
  if (!pr.allowed(number)) return reply("⏳ Too many pairing requests for this number. Wait 5 minutes.");

  await react("⏳");
  const wait = await sock.sendMessage(dest, { text: "⏳ Generating the pairing code, please wait..." }, { quoted: inGroup ? undefined : msg }).catch(() => null);
  try {
    const code = await pr.ask(server, number);
    await react("🎉");
    const text = `✅ *${NAME(server)}*\n\n🔑 *PAIRING CODE:* \`${fmt(code)}\`\n📱 +${number}\n\n📲 WhatsApp → Linked devices → Link a device → *Link with phone number instead* → enter the code.\n\n⚠️ Enter it right away — it expires in about 60 seconds.\n_After linking, the welcome message with your settings login code is sent on WhatsApp._`;
    if (wait?.key) await sock.sendMessage(dest, { text, edit: wait.key });
    else await reply(text);
  } catch (e) {
    await react("❌");
    const text = "⚠️ " + String(e.message || e).replace(/✅/g, "").trim();
    if (wait?.key) await sock.sendMessage(dest, { text, edit: wait.key });
    else await reply(text);
  }
}

function make(server) {
  return {
    name: "pair" + server,
    aliases: ["pairing" + server, "paircode" + server, "code" + server, ...(server === 1 ? ["pair", "rent"] : ["pair2code", "rent2"])],
    description: `Get a Server ${server} pairing code. Usage: .pair${server} <number>`,
    async execute(sock, msg, args) { return run(server, sock, msg, args); }
  };
}

module.exports = { make, run, NAME };
