'use strict';

/*
 * .forward <number | group link id | here> [text]
 * Reply to any message (text, photo, video, audio, document, sticker) and the
 * bot sends it to the number(s) you give. Several numbers can be separated by commas.
 */

const { getMediaTarget, download, findQuotedContext, unwrap } = require('../../utils/media');

const GROUP_LINK = /chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,})/i;
const CHANNEL_LINK = /whatsapp\.com\/channel\/([A-Za-z0-9_-]{10,})/i;

function looksLikeTarget(token) {
  const t = String(token || '').trim();
  if (!t) return false;
  if (/^(here|this)$/i.test(t)) return true;
  if (GROUP_LINK.test(t) || CHANNEL_LINK.test(t)) return true;
  if (/@(s\.whatsapp\.net|g\.us|lid|newsletter)$/i.test(t)) return true;
  const digits = t.replace(/[^0-9]/g, '');
  return /^[+0-9\s()-]+$/.test(t) && digits.length >= 8 && digits.length <= 20;
}

// Number, group link, channel link, group/channel id or "here" -> { jid, label }
async function resolveTarget(sock, token, here) {
  const raw = String(token || '').trim();
  if (/^(here|this)$/i.test(raw)) return { jid: here, label: 'this chat' };

  const g = raw.match(GROUP_LINK);
  if (g) {
    const info = await sock.groupGetInviteInfo(g[1]);
    if (!info?.id) throw new Error('group link is invalid or expired');
    return { jid: info.id, label: `group "${info.subject || info.id}"` };
  }

  const c = raw.match(CHANNEL_LINK);
  if (c) {
    const meta = await sock.newsletterMetadata('invite', c[1]);
    if (!meta?.id) throw new Error('channel link is invalid');
    const name = meta.name || meta.thread_metadata?.name?.text || meta.id;
    return { jid: meta.id, label: `channel "${name}"` };
  }

  if (/@(s\.whatsapp\.net|g\.us|lid|newsletter)$/i.test(raw)) {
    const kind = raw.endsWith('@g.us') ? 'group' : raw.endsWith('@newsletter') ? 'channel' : 'number';
    return { jid: raw, label: `${kind} ${raw.split('@')[0]}` };
  }

  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length < 8 || digits.length > 20) throw new Error(`"${raw}" is not a number or link`);
  return { jid: `${digits}@s.whatsapp.net`, label: `+${digits}` };
}

// Channels accept text, photo, video, voice/audio and files, but no quotes/stickers/gif flags.
function forChannel(content) {
  if (content.sticker) return { image: content.sticker };
  const copy = { ...content };
  delete copy.gifPlayback;
  delete copy.contextInfo;
  return copy;
}

function quotedText(message) {
  const m = unwrap(message) || {};
  return m.conversation || m.extendedTextMessage?.text || '';
}

module.exports = {
  name: 'forward',
  aliases: ['fwd', 'sendto', 'fw'],
  category: 'owner',
  description: 'Forward a replied message or media to numbers, groups or channels',
  usage: '.forward <number | group link | channel link>[,...] [custom text] — reply to a message',
  ownerOnly: true,
  async execute(sock, msg, args, extra) {
    try {
      if (!args || !args.length) {
        return extra.reply('❌ *Usage:* .forward <number | group link | channel link | here> [text]\n\nReply to any message, photo, video, audio or file.\n\nExamples:\n• .forward 923001234567\n• .forward 923001234567,923007654321\n• .forward https://chat.whatsapp.com/XXXX\n• .forward https://whatsapp.com/channel/XXXX\n• .forward 923001234567,https://chat.whatsapp.com/XXXX Check this out\n\n_Channels: you must be the channel owner/admin. Groups: this number must be in the group._');
      }

      // Leading words that are numbers / links are targets; the rest is custom text.
      const tokens = [];
      let i = 0;
      for (; i < args.length; i++) {
        const parts = String(args[i]).split(',').map(x => x.trim()).filter(Boolean);
        if (!parts.length || !parts.every(looksLikeTarget)) break;
        tokens.push(...parts);
      }
      if (!tokens.length) return extra.reply('❌ Give a number (with country code), a group link, a channel link or "here".');

      const targets = [];
      const badTargets = [];
      for (const token of [...new Set(tokens)]) {
        try {
          const t = await resolveTarget(sock, token, extra.from);
          if (!targets.some(x => x.jid === t.jid)) targets.push(t);
        } catch (e) {
          badTargets.push(`${token} (${e.message})`);
        }
      }
      if (!targets.length) return extra.reply(`❌ Could not use: ${badTargets.join(', ')}`);

      const customText = args.slice(i).join(' ').trim();
      const context = findQuotedContext(msg.message);
      const quoted = context?.quotedMessage;

      let content = null;

      if (quoted) {
        const media = getMediaTarget({ key: msg.key, message: { extendedTextMessage: { text: '', contextInfo: context } } });

        if (media) {
          let buffer;
          try {
            buffer = await download(sock, media);
          } catch (e) {
            return extra.reply(`❌ Could not download that media: ${e.message}`);
          }
          if (!buffer?.length) return extra.reply('❌ The media came back empty. Ask the sender to send it again.');

          const node = media.node || {};
          const caption = customText || node.caption || undefined;

          if (media.kind === 'image') content = { image: buffer, caption };
          else if (media.kind === 'video') content = { video: buffer, caption, mimetype: node.mimetype || 'video/mp4', gifPlayback: Boolean(node.gifPlayback) };
          else if (media.kind === 'audio') content = { audio: buffer, mimetype: node.mimetype || 'audio/mp4', ptt: Boolean(node.ptt) };
          else if (media.kind === 'sticker') content = { sticker: buffer };
          else content = { document: buffer, mimetype: node.mimetype || 'application/octet-stream', fileName: node.fileName || 'file', caption };
        } else {
          const text = customText || quotedText(quoted);
          if (!text) return extra.reply('❌ I could not read that message. Reply to a text, photo, video, audio or file.');
          content = { text };
        }
      } else if (customText) {
        content = { text: customText };
      } else {
        return extra.reply('❌ Reply to a message to forward it, or write some text after the number.');
      }

      const done = [];
      const failed = [...badTargets];

      for (const { jid, label } of targets) {
        try {
          await sock.sendMessage(jid, jid.endsWith('@newsletter') ? forChannel(content) : content);
          done.push(label);
        } catch (e) {
          const hint = jid.endsWith('@newsletter') ? ' — only the channel owner/admin can post'
            : jid.endsWith('@g.us') ? ' — this number must be a member and allowed to send' : '';
          failed.push(`${label} (${e.message}${hint})`);
        }
        if (targets.length > 1) await new Promise(resolve => setTimeout(resolve, 1500));
      }

      const lines = [];
      if (done.length) lines.push(`✅ Forwarded to: ${done.join(', ')}`);
      if (failed.length) lines.push(`❌ Failed: ${failed.join(', ')}`);
      return extra.reply(lines.join('\n'));
    } catch (error) {
      try { await extra.reply(`❌ Forward failed: ${error.message || 'Unknown error'}`); } catch (_) {}
    }
  }
};
