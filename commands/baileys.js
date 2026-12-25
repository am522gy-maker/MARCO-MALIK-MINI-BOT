
"use strict";

const fs = require("fs");
const path = require("path");

function getPackageInfo() {
    let current = require.resolve("@whiskeysockets/baileys");

    while (current && current !== path.dirname(current)) {
        const packageFile = path.join(current, "package.json");

        if (fs.existsSync(packageFile)) {
            try {
                const pkg = JSON.parse(
                    fs.readFileSync(packageFile, "utf8")
                );

                if (pkg.name === "@whiskeysockets/baileys") {
                    return pkg;
                }
            } catch {
                // Continue searching the parent directories.
            }
        }

        current = path.dirname(current);
    }

    return null;
}

module.exports = {
    name: "baileys",
    aliases: ["baileysinfo", "libraryinfo"],
    description: "Display installed Baileys library information",
    category: "tools",

    async execute(sock, from, args, msg) {
        const pkg = getPackageInfo();

        if (!pkg) {
            return sock.sendMessage(from, {
                text: "❌ Unable to read the installed Baileys package information."
            }, { quoted: msg });
        }

        const version = pkg.version || "Unknown";
        const author = typeof pkg.author === "string"
            ? pkg.author
            : pkg.author?.name || "Unknown";

        const license = typeof pkg.license === "string"
            ? pkg.license
            : "Unknown";

        const text = [
            "╭━━〔 ⚜️ 𝟑𝐗 𝐋𝐄𝐆𝐄𝐍𝐃𝐒 ⚜️ 〕━━⬣",
            "┃ 📦 *Baileys Info*",
            "┃",
            "┃ ╭━━〔 📦 *BAILEYS INFO* 〕━━⬣",
            "┃ ┃",
            "┃ ┃ 📚 *Library:* @whiskeysockets/baileys",
            `┃ ┃ 🧩 *Installed:* v${version}`,
            `┃ ┃ 📥 *Source:* ${version}`,
            `┃ ┃ 👤 *Author:* ${author}`,
            `┃ ┃ 📄 *License:* ${license}`,
            "┃ ┃",
            "┃ ┃ 📝 *About:*",
            "┃ ┃ Baileys is a WebSocket library",
            "┃ ┃ for interacting with WhatsApp Web.",
            "┃ ┃",
            "┃ ┃ 🌐 *WA Web:* Not exposed by this connection",
            `┃ ┃ 🟢 *Node:* ${process.version}`,
            "┃ ╰━━━━━━━━━━━━━━━━━━⬣",
            "┃",
            "┃ _3X LEGENDS MINI BOT • Baileys information_",
            "╰━━━━━━━━━━━━━━━━⬣",
            "",
            "> Powered by ⚜️3X LEGENDS⚜️"
        ].join("\n");

        return sock.sendMessage(from, {
            text
        }, { quoted: msg });
    }
};
