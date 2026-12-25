"use strict";
/**
 * .theme  /  .chattheme  /  .wallpaper   (Server 2)
 *
 *   .theme                 -> list of themes
 *   .theme <name>          -> change the chat / group theme for everyone
 *   .theme off | reset     -> default theme
 *   .wallpaper             -> reply to a photo to use it as the wallpaper
 *   .wallpaper reset       -> remove the wallpaper / theme
 *
 * Works in private chats and in groups (group admins only). Uses WhatsApp's own
 * CHAT_THEME_SETTING protocol message through ../dual/chatTheme.js.
 */
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const { isOwner } = require("../utils/isOwner");
const { isSenderAdmin } = require("../utils/isAdmin");
const theme = require("../../dual/chatTheme");

function prefixOf() {
  try { return require("../utils/settingsStore").get("prefix", require("../config/config").prefix || "."); } catch (_) { return "."; }
}

async function targetJid(msg) {
  const jid = msg.key.remoteJid;
  if (String(jid || "").endsWith("@lid") && msg.key.remoteJidAlt) return msg.key.remoteJidAlt;
  return jid;
}

async function allowed(sock, msg, jid) {
  if (isOwner(msg)) return true;
  if (!String(jid || "").endsWith("@g.us")) return false;
  try {
    const meta = await sock.groupMetadata(jid);
    return isSenderAdmin(meta, msg.key.participant || msg.key.remoteJid);
  } catch (_) { return false; }
}

function helpText(p) {
  return `╭─⌈ 🎨 *CHAT / GROUP THEME* ⌋\n│\n` +
    `├─⊷ *${p}theme*  — see all themes\n` +
    `├─⊷ *${p}theme <name>*  — e.g. ${p}theme emerald\n` +
    `├─⊷ *${p}theme off*  — back to default\n` +
    `├─⊷ *${p}wallpaper*  — reply to a photo to set it as wallpaper\n` +
    `├─⊷ *${p}wallpaper reset*  — remove the wallpaper\n│\n` +
    `│ In a group it changes the theme for *everyone* (admins only).\n│\n╰⊷ _Server 2_`;
}

async function getImage(sock, msg) {
  const m = msg.message || {};
  const inner = m.documentWithCaptionMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m;
  if (inner.imageMessage) return downloadMediaMessage({ message: inner, key: msg.key }, "buffer", {}, {});
  const quoted = inner.extendedTextMessage?.contextInfo?.quotedMessage;
  if (quoted) {
    const q = quoted.documentWithCaptionMessage?.message || quoted;
    if (q.imageMessage) return downloadMediaMessage({ message: { imageMessage: q.imageMessage }, key: msg.key }, "buffer", {}, {});
  }
  return null;
}

module.exports = {
  name: "theme",
  aliases: ["chattheme", "themes", "themecolor", "settheme", "wallpaper", "bg", "background"],
  description: "Change the chat / group theme or wallpaper. Usage: .theme <name> | .theme off | .wallpaper (reply to photo)",
  async execute(sock, msg, args) {
    const jid = await targetJid(msg);
    const p = prefixOf();
    const reply = text => sock.sendMessage(jid, { text }, { quoted: msg });
    const react = e => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});
    const invoked = String(msg.message?.extendedTextMessage?.text || msg.message?.conversation || "").trim().replace(/^[^\w]+/, "").split(/\s+/)[0].toLowerCase();
    const isWallpaperCmd = /^(wallpaper|bg|background)$/.test(invoked);
    const sub = String(args[0] || "").toLowerCase();

    if (!(await allowed(sock, msg, jid))) {
      return reply(`❌ Only the owner${jid.endsWith("@g.us") ? " or a group admin" : ""} can change the theme here.`);
    }

    if (!isWallpaperCmd && (!sub || sub === "list" || sub === "help")) {
      return reply(`🎨 *CHAT / GROUP THEME*\n\n${theme.themeList().join("\n")}\n\n*${p}theme <name>* to apply\n*${p}theme off* for default\n*${p}wallpaper* (reply to a photo) for your own picture\n\n_In a group the theme changes for everyone._`);
    }
    if (isWallpaperCmd && sub === "help") return reply(helpText(p));

    try {
      await react("⏳");
      if (sub === "off" || sub === "reset" || sub === "clear" || sub === "remove" || sub === "default") {
        await theme.clearChatTheme(sock, jid);
        await react("✅");
        return reply("🎨 *Theme cleared!* This chat is back to WhatsApp's default colours and wallpaper.");
      }
      if (!isWallpaperCmd) {
        const key = theme.resolveTheme(sub);
        if (!key) {
          await react("❌");
          return reply(`❌ Unknown theme *${sub}*.\n\n${theme.themeList().join("\n")}`);
        }
        await theme.setChatTheme(sock, jid, key);
        await react("🎨");
        return reply(`🎨 *Theme applied!* ${theme.LABELS[key]}\n${jid.endsWith("@g.us") ? "Everyone in this group now sees this theme." : "This chat now uses this theme."}`);
      }
      const img = await getImage(sock, msg);
      if (!img) {
        await react("❌");
        return reply(`🖼️ Reply to a *photo* with *${p}wallpaper* to use it as the wallpaper.\nOr use *${p}theme <name>* for a preset theme.\n\n${theme.themeList().join("\n")}`);
      }
      await theme.setChatWallpaperFromImage(sock, jid, img);
      await react("🖼️");
      return reply("🖼️ *Wallpaper set!* " + (jid.endsWith("@g.us") ? "Everyone in this group now uses this picture as wallpaper." : "This chat now uses this picture as wallpaper."));
    } catch (e) {
      await react("❌");
      return reply(`❌ Theme change failed: ${e.message}`);
    }
  }
};
