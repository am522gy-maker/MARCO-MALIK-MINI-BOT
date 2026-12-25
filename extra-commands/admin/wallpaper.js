'use strict';

/**
 * 🎨 CHAT / GROUP THEME CHANGER (Server 1) — now fully working
 *
 *   .theme                 list all themes
 *   .theme <name>          change the theme of this chat / group (for everyone in a group)
 *   .theme off             back to WhatsApp's default theme
 *   .wallpaper             reply to a photo -> set it as the chat / group wallpaper
 *   .wallpaper reset       remove the wallpaper / theme
 *
 * Uses WhatsApp's own CHAT_THEME_SETTING protocol message (see ../../dual/chatTheme.js).
 */

const config = require('../../config');
const { getMediaTarget, download } = require('../../utils/media');
const theme = require('../../dual/chatTheme');

function listText(prefix) {
  return `🎨 *CHAT / GROUP THEME*\n\n` + theme.themeList().join('\n') +
    `\n\n*${prefix}theme <name>* — apply a theme\n` +
    `*${prefix}theme off* — default theme\n` +
    `*${prefix}wallpaper* — reply to a photo to use it as wallpaper\n` +
    `*${prefix}wallpaper reset* — remove wallpaper\n\n_In a group the theme changes for everyone._`;
}

function invokedName(msg) {
  const m = msg?.message || {};
  const t = m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '';
  return String(t).trim().split(/\s+/)[0].replace(/^[^A-Za-z0-9]+/, '').toLowerCase();
}

module.exports = {
  name: 'theme',
  aliases: ['themes', 'chattheme', 'settheme', 'themecolor', 'wallpaper', 'bg', 'background'],
  category: 'admin',
  description: 'Change the chat / group theme or wallpaper (theme <name>, theme off, wallpaper)',
  usage: '.theme <name> | .theme off | .wallpaper (reply to a photo)',
  async execute(sock, msg, args, extra = {}) {
    const jid = extra.from || msg.key.remoteJid;
    const prefix = config.prefix || config.PREFIX || '.';
    const isGroup = String(jid).endsWith('@g.us');
    const isChannel = String(jid).endsWith('@newsletter');
    const isWallpaperCmd = /^(wallpaper|bg|background)$/.test(invokedName(msg));
    const sub = String(args[0] || '').toLowerCase();
    // Use the handler's reply/react helpers when present (channel-safe);
    // fall back to direct sends for older callers.
    const reply = text => (typeof extra.reply === 'function'
      ? extra.reply(text)
      : sock.sendMessage(jid, { text }, { quoted: msg }));
    const react = emoji => sock.sendMessage(jid, { react: { text: emoji, key: msg.key } }).catch(() => { });

    // Permission: owner / sender-is-me / group admin. Inside your own channel
    // the poster is you, so it is allowed there too.
    let allowed = Boolean(extra.isOwner || extra.fromMe || msg.key.fromMe || isChannel);
    if (!allowed && isGroup && extra.isAdmin) allowed = true;
    if (!allowed) {
      return reply(`❌ Only the owner${isGroup ? ' or a group admin' : ''} can change the theme here.\n\nSend *${prefix}theme* in this chat to see the list.`);
    }
    if (!isWallpaperCmd && (!sub || sub === 'list' || sub === 'help')) return reply(listText(prefix));
    if (isWallpaperCmd && sub === 'help') return reply(listText(prefix));

    try {
      await react('⏳');
      if (['off', 'reset', 'clear', 'remove', 'default'].includes(sub)) {
        await theme.clearChatTheme(sock, jid);
        await react('✅');
        return reply('🎨 *Theme cleared!* This chat is back to WhatsApp\'s default colours and wallpaper.');
      }
      if (!isWallpaperCmd) {
        const key = theme.resolveTheme(sub);
        if (!key) {
          await react('❌');
          return reply(`❌ Unknown theme *${sub}*.\n\n` + theme.themeList().join('\n'));
        }
        await theme.setChatTheme(sock, jid, key);
        await react('🎨');
        return reply(`🎨 *Theme applied!* ${theme.LABELS[key]}\n` + (isGroup ? 'Everyone in this group now sees this theme.' : 'This chat now uses this theme.'));
      }
      const target = getMediaTarget(msg);
      if (!target || target.kind !== 'image') {
        await react('❌');
        return reply(`🖼️ Reply to a *photo* with *${prefix}wallpaper* to use it as the wallpaper.\nOr use *${prefix}theme <name>* for a preset theme.`);
      }
      const buffer = await download(sock, target);
      if (!buffer?.length) {
        await react('❌');
        return reply('❌ Could not download that photo.');
      }
      await theme.setChatWallpaperFromImage(sock, jid, buffer);
      await react('🖼️');
      return reply('🖼️ *Wallpaper set!* ' + (isGroup ? 'Everyone in this group now uses this photo as wallpaper.' : 'This chat now uses this photo as wallpaper.'));
    } catch (error) {
      console.error('[theme]', error.message);
      await react('❌');
      const msgText = String(error.message || '');
      if (/not supported|Unsupported|channel update|cannot change/i.test(msgText)) {
        return reply(`❌ Chat wallpaper is not supported by this WhatsApp connection yet.\n\nTry a preset instead: *${prefix}theme <name>* — send *${prefix}theme* to see the list.`);
      }
      return reply(`❌ Theme change failed: ${error.message}\n\nSend *${prefix}theme* to see all themes.`);
    }
  }
};
