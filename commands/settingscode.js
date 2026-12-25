"use strict";
const store = require("../panel/store");
const config = require("../config/config");

module.exports = {
    name: "settingscode",
    aliases: ["logincode", "mysettingscode"],
    category: "owner",
    async execute(sock, from, args, msg, extra = {}) {
        const phone = String(extra.sessionOwner || "").replace(/\D/g, "");
        const who = String(msg?.key?.participant || msg?.key?.remoteJid || "").split("@")[0].split(":")[0];
        if (!phone || !(msg?.key?.fromMe || who === phone)) {
            return sock.sendMessage(from, { text: "❌ Only the connected number can get the settings code." }, { quoted: msg });
        }
        const code = store.issueUserCode(phone);
        const base = String(config.SITE_URL || "").trim().replace(/\/+$/, "");
        const settingsLink = base ? `${base}/settings` : "Open your bot website and choose Settings.";
        const inGroup = String(from || "").endsWith("@g.us");
        const destination = inGroup ? `${phone}@s.whatsapp.net` : from;
        await sock.sendMessage(destination, {
            text: `🔐 *3X LEGENDS SETTINGS*\n\n🌐 ${settingsLink}\n📱 Number: ${phone}\n🔑 New Code: *${code}*\n\n_Old code no longer works._`
        }, inGroup ? undefined : { quoted: msg });
        if (inGroup) {
            await sock.sendMessage(from, { text: "🔐 Your new settings login code has been sent privately." }, { quoted: msg });
        }
    }
};
