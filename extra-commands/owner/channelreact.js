/**
 * CHANNEL AUTO REACT (owner only)
 *   .channelreact set <channel link | official>  (or .channel react set ...)
 *   .channelreact on | off | status
 * Reacts from YOUR connected WhatsApp account only (genuine, one reaction per new post).
 */
const config = require('../../config/config');
const cr = require('../../utils/channelReact');

module.exports = {
  name: 'channelreact',
  aliases: ['chreact', 'channelautoreact'],
  category: 'owner',
  description: 'Auto react to new posts of a WhatsApp channel',
  usage: '.channelreact set <link> | .channel react set <link> | on | off | status',
  ownerOnly: true,
  async execute(sock, msg, args, extra) {
    const phone = String(extra.sessionOwner || '').replace(/\D/g, '');
    if (!phone) return extra.reply('❌ Session owner not found.');
    const p = extra.prefix || '.';
    const sub = String(args[0] || '').toLowerCase();
    const cfg = cr.getConfig(phone);

    try {
      if (sub === 'off') {
        cr.saveConfig(phone, { ...cfg, enabled: false });
        return extra.reply('✅ Channel Auto React Disabled');
      }
      if (sub === 'on') {
        if (!cfg.channelJid) return extra.reply(`❌ No channel set yet. Use ${p}channelreact set <link>`);
        cr.saveConfig(phone, { ...cfg, enabled: true });
        cr.prepare(sock, cfg.channelJid);
        return extra.reply('✅ Channel Auto React Enabled');
      }
      if (sub === 'status') {
        return extra.reply(`*CHANNEL REACT STATUS*\n\nStatus: ${cfg.enabled ? 'ON ✅' : 'OFF ❌'}\nChannel: ${cfg.channelJid || 'Not Set'}\nEmojis: ${cr.EMOJIS.join(' ')}`);
      }
      if (sub === 'set') {
        const link = args[1] && args[1].toLowerCase() !== 'official' ? args.slice(1).join(' ') : config.CHANNEL_URL;
        const ch = await cr.resolveChannel(sock, link);
        cr.saveConfig(phone, { enabled: true, channelJid: ch.jid, emojiIndex: 0 });
        await cr.prepare(sock, ch.jid);
        return extra.reply(`✅ *CHANNEL AUTO REACT ACTIVATED*\n\nChannel: ${ch.name || ''}\nJID: ${ch.jid}\nYour account will react to every new post.`);
      }
      return extra.reply(`*CHANNEL AUTO REACT*\n\n${p}channelreact set <link>\n${p}channel react set <link>\n${p}channelreact set official\n${p}channelreact on\n${p}channelreact off\n${p}channelreact status\n\nOne reaction from this account per new post.`);
    } catch (e) {
      return extra.reply('❌ Error: ' + e.message);
    }
  }
};
