"use strict";

const fs = require("fs");
const config = require("../config");
const { CORE_DEVS } = require("../utils/coreDevs");

const FOOTER_TEXT = "⚜️ 3X LEGENDS MINI BOT ⚜️";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const digits = value => String(value || "").split("@")[0].split(":")[0].replace(/\D/g, "");

const esc = text => String(text).replace(/\r?\n/g, " ").replace(/[\\;,]/g, match => "\\" + match);

function makeVCard({ name, number }) {
    return [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `N:;${esc(name)};;;`,
        `FN:${esc(name)}`,
        `ORG:${esc(config.botName || "3X LEGENDS MINI BOT")} Developers;`,
        "TITLE:Developer",
        `TEL;type=CELL;type=VOICE;waid=${number}:+${number}`,
        "END:VCARD"
    ].join("\n");
}

function buildCard(sessionOwnerNumber) {
    const lines = [
        "┏━━⪨ 👑 *3X LEGENDS MINI BOT* ⪩━━┓",
        "┃",
        "┃   ⚜️  THE  DEVELOPERS  ⚜️",
        "┃"
    ];

    CORE_DEVS.forEach((dev, index) => {
        lines.push(`┃  ✦ *${dev.name}*`);
        lines.push(`┃     💬 wa.me/${dev.number}`);
        if (index < CORE_DEVS.length - 1) lines.push("┃");
    });

    lines.push("┃");

    if (sessionOwnerNumber && !CORE_DEVS.some(dev => dev.number === sessionOwnerNumber)) {
        lines.push("┠─────────────────────");
        lines.push(`┃  📱 This bot's session: +${sessionOwnerNumber}`);
        lines.push("┃");
    }

    lines.push("┃  _Tap a button below to chat_ 💬");
    lines.push("┗━━━━━━━━━━━━━━━━━━━━━━━┛");

    return lines.join("\n");
}

module.exports = [{
    name: "owner",
    aliases: ["owners", "dev", "creator", "botowner", "developer", "developers"],

    async execute(sock, from, args, msg, extra = {}) {
        if (!CORE_DEVS.length) {
            return sock.sendMessage(from, {
                text: "❌ No developer is configured. Set them in utils/coreDevs.js."
            }, { quoted: msg });
        }

        try {
            await sock.sendMessage(from, {
                contacts: {
                    displayName: CORE_DEVS.length > 1
                        ? `${CORE_DEVS.length} Bot Developers`
                        : CORE_DEVS[0].name,
                    contacts: CORE_DEVS.map(dev => ({
                        displayName: dev.name,
                        vcard: makeVCard(dev)
                    }))
                }
            }, { quoted: msg });
        } catch (error) {
            console.error("[owner] contact card failed:", error.message);
        }

        await delay(500);

        const sessionOwnerNumber = digits(extra.sessionOwner);
        const card = buildCard(sessionOwnerNumber);
        const image = [config.MENU_IMAGE, config.REPO_IMAGE].find(file => file && fs.existsSync(file));

        try {
            const { sendButtons } = require("gifted-btns");

            await sendButtons(sock, from, {
                title: "",
                text: card,
                footer: FOOTER_TEXT,
                ...(image ? { image: { url: image } } : {}),
                buttons: CORE_DEVS.slice(0, 3).map((dev) => ({
                    name: "cta_url",
                    buttonParamsJson: JSON.stringify({
                        display_text: `💬 Chat ${dev.name}`,
                        url: `https://wa.me/${dev.number}`
                    })
                }))
            }, { quoted: msg });

            return;
        } catch (error) {
            console.error("[owner] buttons failed, sending plain card:", error.message);
        }

        if (image) {
            try {
                await sock.sendMessage(from, {
                    image: fs.readFileSync(image),
                    caption: card
                }, { quoted: msg });

                return;
            } catch (error) {
                console.error("[owner] picture failed:", error.message);
            }
        }

        await sock.sendMessage(from, { text: card }, { quoted: msg });
    }
}];
