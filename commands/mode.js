"use strict";

const config = require("../config/config");
const settingsStore = require("../utils/settingsStore");
const { isOwner } = require("../utils/auth");

const MODES = ["public", "private", "group"];

function say(sock, from, msg, text) {
    return sock.sendMessage(from, { text }, { quoted: msg });
}

module.exports = {
    name: "mode",
    description: "Set bot access mode",
    category: "owner",

    async execute(sock, from, args, msg, extra = {}) {
        const sender = extra.sender || msg?.key?.participant || msg?.key?.remoteJid;

        if (!isOwner(sender, extra)) {
            return say(sock, from, msg, "❌ Owner only.");
        }

        const sessionOwner = String(extra.sessionOwner || "").replace(/\D/g, "");
        if (!sessionOwner) {
            return say(sock, from, msg, "❌ Could not identify this bot session.");
        }

        const key = `${sessionOwner}_mode`;
        const current = String(settingsStore.get(key, config.MODE || "PUBLIC")).toLowerCase();
        const requested = String(args[0] || "").toLowerCase().trim();

        if (!requested || !MODES.includes(requested)) {
            return say(sock, from, msg, [
                "╭━━〔 🛡️ *BOT MODE* 〕━━⬣",
                `┃ Current: *${current.toUpperCase()}*`,
                "┃",
                "┃ 🌐 *public* — everyone can use commands",
                "┃ 🔒 *private* — only the bot owner can use commands",
                "┃ 👥 *group* — everyone can use commands in groups; private chats are owner-only",
                "┃",
                `┃ Usage: *${config.PREFIX}mode public*`,
                `┃        *${config.PREFIX}mode private*`,
                `┃        *${config.PREFIX}mode group*`,
                "╰━━━━━━━━━━━━━━━━━━⬣"
            ].join("\n"));
        }

        settingsStore.set(key, requested);

        const descriptions = {
            public: "Everyone can now use the bot.",
            private: "Only the bot owner can use commands.",
            group: "Commands are enabled in groups; private chats are owner-only."
        };

        return say(
            sock,
            from,
            msg,
            `✅ Bot mode changed to *${requested.toUpperCase()}*.\n${descriptions[requested]}`
        );
    }
};
