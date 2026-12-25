/**
 * Single place for the bot's branding. Change a value here and every
 * module that imports it (menu, channel forwarding, etc.) follows.
 */
const CHANNEL_INVITE = "0029VbE1PSOGzzKS8DCvLM32";

const DEFAULT_NAME = "MARCO MALIK MINI BOT";
const brand = {
  get BOT_NAME() {
    try {
      const n = require("./settingsStore").get("botName", "");
      if (n && String(n).trim()) return String(n).trim();
    } catch (_) {}
    return DEFAULT_NAME;
  },
  set BOT_NAME(v) { try { require("./settingsStore").set("botName", String(v || DEFAULT_NAME)); } catch (_) {} },
  DEFAULT_NAME,
  get FOOTER() {
    try { const n = require("./settingsStore").get("botName", ""); if (n && String(n).trim()) return "Powered by " + String(n).trim(); } catch (_) {}
    return "Powered by " + DEFAULT_NAME;
  },
  DEVELOPER: "Marco Malik",
  TEAM: "MARCO MALIK MINI BOT",
  TAGLINE: "Premium Experience • Fast • Secure • 24/7 Online",

  // Set the public pairing URL in Railway. No project-specific URL is hardcoded.
  WEBSITE_URL: process.env.WEBSITE_URL || process.env.PAIR_SITE_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? "https://" + process.env.RAILWAY_PUBLIC_DOMAIN + "/pair" : ""),

  // WhatsApp channel
  CHANNEL_INVITE,
  CHANNEL_URL: `https://whatsapp.com/channel/${CHANNEL_INVITE}`,
  CHANNEL_NAME: "MARCO MALIK MINI BOT",

  // WhatsApp group
  GROUP_URL: "https://chat.whatsapp.com/IHulRNuqUf4H7Xkk5nQH9J?s=cl&p=a&iam=2",

  // Telegram bug bot
  BUG_BOT_URL: "https://t.me/MarcoXWqarBugBot",
};
module.exports = brand;
