"use strict";

const path = require("path");

// Comma-separated list of owner/developer numbers, digits only, e.g.
// OWNER_NUMBER=923377857866,923136302967,923497083071
// Falls back to the three owner numbers below when the env var isn't set.
const DEFAULT_OWNER_NUMBERS = [
    "923377857866",
    "923136302967",
    "923497083071",
    "923236374620"
];
const OWNER_NUMBER = [...new Set([
    ...(process.env.OWNER_NUMBER || "").split(","),
    ...DEFAULT_OWNER_NUMBERS
].map((n) => n.replace(/\D/g, "")).filter(Boolean))];
const rawSiteUrl = String(process.env.PAIR_SITE_URL || process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RAILWAY_STATIC_URL || "").trim();
const SITE_URL = rawSiteUrl
    ? `${/^https?:\/\//i.test(rawSiteUrl) ? "" : "https://"}${rawSiteUrl}`.replace(/\/+$/, "")
    : "";

// Channel / group setup saved from the Admin panel (DATA_DIR/settings.json).
let saved = {};
try { saved = require("../utils/settingsStore").get("global_channel_setup", {}) || {}; } catch { /* first boot */ }

const channelCode = (value) => String(value || "").trim().replace(/^https?:\/\/(www\.)?whatsapp\.com\/channel\//i, "").split(/[/?#]/)[0];
const groupCode = (value) => String(value || "").trim().replace(/^https?:\/\/chat\.whatsapp\.com\//i, "").split(/[/?#]/)[0];
const list = (value) => (Array.isArray(value) ? value : String(value || "").split(/[\s,]+/)).map(x => String(x).trim()).filter(Boolean);

module.exports = {
    channelCode,
    groupCode,
    BOT_NAME: "𝟑𝐗_𝐋𝐄𝐆𝐄𝐍𝐃𝐒_𝐌𝐈𝐍𝐈_𝐁𝐎𝐓",
    VERSION: "3.2.0",
    MODE: process.env.BOT_MODE || "PUBLIC",

    OWNER_NAME: process.env.OWNER_NAME || "MARCO MALIK",
    OWNER_NUMBER,
    // Display names of the three owners (same order as the numbers above)
    OWNERS: [
        { name: "MARCO MALIK", number: "923377857866" },
        { name: "MALIK ZIA", number: "923136302967" },
        { name: "WAQAR WRITES", number: "923497083071" },
        { name: "MASTER YOUSIF", number: "923236374620" }
    ],
    BRAND_TAGLINE: "PREMIUM • POWERFUL • LEGENDARY",

    FOOTER_BRAND: "3X LEGENDS",
    PREFIX: process.env.PREFIX || ".",

    // Baron0 WhatsApp Ban Check API
    BANCHECK_API_KEY: process.env.BANCHECK_API_KEY || "",

    MENU_IMAGE: path.join(__dirname, "..", "assets", "menu.jpg"),
    REPO_IMAGE: path.join(__dirname, "..", "assets", "repo.jpg"),

    GITHUB_USER: process.env.GITHUB_USER || "marco-malik-tech-TEAM",
    GITHUB_REPO: process.env.GITHUB_REPO || "WAQARXMARCOxMALIKZIA-MD-BOT",
    GITHUB_REPO_PUBLIC: /^true$/i.test(process.env.GITHUB_REPO_PUBLIC || "false"),
    SITE_URL,

    PROXY: {
        LINK: "https://wa.me/proxy?host=de.greenapi.org&chatPort=8443&mediaPort=7777&chatTLS=true",
        WEBSITE: SITE_URL
    },

    // Official channel of 3X LEGENDS. The newsletter JID (xxxx@newsletter) is looked up
    // from this invite code automatically by WhatsApp and saved (see utils/autoFeatures.js)
    CHANNEL_CODE: channelCode(saved.channelUrl) || "0029VbE1PSOGzzKS8DCvLM32",
    CHANNEL_URL: saved.channelUrl || process.env.CHANNEL_URL || "https://whatsapp.com/channel/0029VbE1PSOGzzKS8DCvLM32",

    AUTO_JOIN_GROUPS: (saved.autoJoinGroups ? list(saved.autoJoinGroups) : list(process.env.AUTO_JOIN_GROUPS)).map(groupCode).filter(Boolean),

    AUTO_FOLLOW_CHANNELS: (saved.autoFollowChannels ? list(saved.autoFollowChannels) : list(process.env.AUTO_FOLLOW_CHANNELS || "0029VbE1PSOGzzKS8DCvLM32")).map(channelCode).filter(Boolean)
};
