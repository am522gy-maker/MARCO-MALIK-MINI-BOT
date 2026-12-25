"use strict";

const fs = require("fs");
const config = require("../config/config");

// Always use the deployed pairing page. SITE_URL is derived from PAIR_SITE_URL
// or Railway's current public domain, so renaming the Railway service/domain
// does not leave a stale GitHub link in the bot.
const PAIR_SITE_URL = config.SITE_URL;
const FOOTER_TEXT = "⚜️ 3X LEGENDS ⚜️";

function urlButton(label, url) {
    return {
        name: "cta_url",
        buttonParamsJson: JSON.stringify({
            display_text: label,
            url
        })
    };
}

module.exports = {
    name: "repo",
    aliases: ["repository", "script", "source"],

    async execute(sock, from, args, msg) {
        const hasImage = fs.existsSync(config.MENU_IMAGE);
        const card = [
            "┌─〔 3X LEGENDS PAIRING 〕",
            "│",
            "│ 🔐 Open the pairing website below.",
            "│ 📱 Generate a successful WhatsApp pairing code.",
            "│",
            "└────"
        ].join("\n");

        if (!PAIR_SITE_URL) {
            return sock.sendMessage(from, {
                text: `${card}\n\n⚠️ Pairing site URL is not configured. Set PAIR_SITE_URL or deploy on Railway with a public domain.`
            }, { quoted: msg });
        }

        try {
            const { sendButtons } = require("gifted-btns");
            await sendButtons(sock, from, {
                title: "",
                text: card,
                footer: FOOTER_TEXT,
                ...(hasImage ? { image: { url: config.MENU_IMAGE } } : {}),
                buttons: [urlButton("🔐 PAIRING SITE", PAIR_SITE_URL)]
            }, { quoted: msg });
            return;
        } catch (error) {
            console.log("Pairing button failed, sending plain card:", error.message);
        }

        const caption = `${card}\n\n🔐 *Pairing site:* ${PAIR_SITE_URL}`;
        if (hasImage) {
            try {
                return await sock.sendMessage(
                    from,
                    { image: fs.readFileSync(config.MENU_IMAGE), caption },
                    { quoted: msg }
                );
            } catch (error) {
                console.log("Pairing image failed:", error.message);
            }
        }

        return sock.sendMessage(from, { text: caption }, { quoted: msg });
    }
};
