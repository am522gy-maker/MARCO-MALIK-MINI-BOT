"use strict";

const baseConfig = require("./config");

const config = {
    ...baseConfig,

    // Cyntron compatibility aliases
    botName: process.env.BOT_NAME || baseConfig.BOT_NAME,
    prefix: process.env.PREFIX || baseConfig.PREFIX || ".",
    ownerName: process.env.OWNER_NAME || baseConfig.OWNER_NAME,
    // Always the parsed array from config.js - never re-derived from the
    // raw env var here, so there is exactly one place that understands the
    // comma-separated OWNER_NUMBER format.
    ownerNumber: baseConfig.OWNER_NUMBER,
    version: baseConfig.VERSION || "2.1.0",

    timezone: process.env.TIMEZONE || "UTC",
    sessionName: process.env.SESSION_NAME || "3X-LEGENDS-MINI-BOT",
    newsletterJid: process.env.NEWSLETTER_JID || require("../utils/channelStore").get() || "",

    maxWarnings: Number(process.env.MAX_WARNINGS || 3),

    social: {},

    autoRead: false,
    autoTyping: false,
    autoSticker: false,
    autoReact: false,
    autoReactMode: "all",
    autoDownload: false,

    AI_BOT_ID: process.env.AI_BOT_ID || "",
    AI_API_URL: process.env.AI_API_URL || "",
    AI_API_KEY: process.env.AI_API_KEY || "",

    defaultGroupSettings: {
        antilink: false,
        antiSpam: false,
        antiimage: false,
        antiaudio: false,
        antisticker: false,
        antitag: false,
        antigroupmention: false,
        antiviewonce: false,
        welcome: false,
        goodbye: false
    }
};

// botName and ownerName are personal: each connected number sees its own.
const DEFAULT_BOT_NAME = config.botName;
const DEFAULT_OWNER_NAME = config.ownerName;

function personal(field, settingsKey, fallback) {
    Object.defineProperty(config, field, {
        enumerable: true,
        configurable: true,
        get() {
            try {
                const phone = require("../utils/sessionContext").currentPhone();
                if (phone) {
                    const value = require("../utils/settingsStore").get(`${phone}_${settingsKey}`, "");
                    if (value) return value;
                }
            } catch { /* fall back to default */ }
            return fallback;
        },
        set(value) {
            const phone = require("../utils/sessionContext").currentPhone();
            if (phone) require("../utils/settingsStore").set(`${phone}_${settingsKey}`, value);
        }
    });
}

personal("botName", "botName", DEFAULT_BOT_NAME);
personal("ownerName", "ownerName", DEFAULT_OWNER_NAME);

module.exports = config;
