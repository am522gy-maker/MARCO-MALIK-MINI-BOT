"use strict";

/*
 * Puts the "WhatsApp Business ✓ / Contact: <bot name>" bubble above the
 * replies of the commands listed below (instead of quoting the person's
 * own message).
 *
 * To add or remove a command, edit the list. Use the main command name.
 */

const config = require("../config/config");
const { verifiedQuote } = require("./menuButtons");

const VERIFIED_COMMANDS = new Set([
    // Repo and song / video
    "repo",
    "play",
    "play3",
    "song",
    "ytvideo",
    "video",
    "video2",
    "video3",
    "yts",
    "spotify",
    "spotify2",
    "soundcloud",
    "lyrics",

    // Downloads
    "tiktok",
    "tt",
    "twitter",

    // Lists and info cards
    "list",
    "mygroups",
    "pair",
    "botinfo",
    "botstatus",
    "getsettings",
    "weather"
]);

function botName() {
    return String(config.BOT_NAME || "3X LEGENDS")
        .replace(/[🔱⚜️]/gu, "")
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim() || "3X LEGENDS";
}

function textOf(message) {
    let m = message?.message;
    m = m?.ephemeralMessage?.message || m;

    return String(
        m?.conversation ||
        m?.extendedTextMessage?.text ||
        m?.imageMessage?.caption ||
        m?.videoMessage?.caption ||
        ""
    ).trim();
}

// Which command did this message trigger? (aliases resolve to the main name)
function commandNameOf(message) {
    const prefix = String(config.PREFIX || ".");
    const text = textOf(message);

    if (!text || !text.startsWith(prefix)) return null;

    const word = text.slice(prefix.length).trim().split(/\s+/)[0].toLowerCase();
    if (!word) return null;

    try {
        const { commands } = require("./commandLoader");
        const command = commands.get(word);

        return String(command?.name || word).toLowerCase();
    } catch {
        return word;
    }
}

function swapQuoted(sock, options) {
    try {
        const quoted = options?.quoted;

        if (!quoted?.key || quoted.key.id === "3X-MENU-QUOTE") return options;

        const name = commandNameOf(quoted);
        if (!name || !VERIFIED_COMMANDS.has(name)) return options;

        const phone = String(sock?.user?.id || "").split(":")[0].split("@")[0];

        return { ...options, quoted: verifiedQuote(botName(), phone) };
    } catch {
        return options;
    }
}

// Commands that send their buttons with gifted-btns go through here.
let giftedPatched = false;

function patchGifted() {
    if (giftedPatched) return;
    giftedPatched = true;

    try {
        const gifted = require("gifted-btns");
        const original = gifted.sendButtons;

        if (typeof original !== "function") return;

        gifted.sendButtons = function (sock, jid, content, options) {
            return original.call(this, sock, jid, content, swapQuoted(sock, options));
        };
    } catch {
        // gifted-btns not available: nothing to patch
    }
}

module.exports = { swapQuoted, patchGifted, VERIFIED_COMMANDS };
