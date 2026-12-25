"use strict";
/**
 * .settingscode (Server 2) — same code as Server 1.
 * The login code for the website Settings page is created by the ONE shared panel store,
 * so a code sent by Server 2 works for both Server 1 and Server 2 settings.
 */
const { jidNormalizedUser } = require("@whiskeysockets/baileys");

module.exports = {
  name: "settingscode",
  aliases: ["logincode", "mysettingscode", "settingcode"],
  description: "Get a new login code for the website Settings page (Server 1 + Server 2).",
  async execute(sock, msg) {
    const from = msg.key.remoteJid;
    const me = String(sock.user?.id || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    const who = String(msg.key.participant || msg.key.remoteJid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
    if (!me || !(msg.key.fromMe || who === me)) {
      return sock.sendMessage(from, { text: "❌ Only the connected number can get the settings code." }, { quoted: msg });
    }
    let code = null;
    try { code = require("../../panel/store").issueUserCode(me); } catch (e) { return sock.sendMessage(from, { text: "❌ Could not create a code: " + e.message }, { quoted: msg }); }
    let base = "";
    try { base = String(require("../../config/config").SITE_URL || "").replace(/\/+$/, ""); } catch (_) {}
    const inGroup = String(from || "").endsWith("@g.us");
    const destination = inGroup ? jidNormalizedUser(sock.user.id) : from;
    await sock.sendMessage(destination, {
      text: `🔐 *SETTINGS LOGIN (Server 1 + Server 2)*\n\n🌐 ${base ? base + "/settings" : "Open the bot website → Settings"}\n📱 Number: ${me}\n🔑 New Code: *${code}*\n\n_Old code no longer works. Choose Server 1 or Server 2 on the settings page._`
    }, inGroup ? undefined : { quoted: msg });
    if (inGroup) await sock.sendMessage(from, { text: "🔐 Your new settings login code has been sent privately." }, { quoted: msg });
  }
};
