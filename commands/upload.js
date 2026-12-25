'use strict';

/**
 * .tourl / .url / .upload — turn a photo, video, audio, sticker or document into a link.
 *
 * Main commands are loaded in alphabetical order and a later file replaces an earlier command with
 * the same name, so this file (u) replaces the older tourl in converter.js (c). It uses utils/upload.js,
 * which tries six file hosts instead of three.
 */

const config = require('../config/config');
const {
  getMediaTarget,
  download
} = require('../utils/media');
const {
  uploadBuffer
} = require('../utils/upload');

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const KINDS = ['image', 'video', 'audio', 'sticker', 'document'];

const say = (sock, from, msg, text) => sock.sendMessage(from, {
  text
}, {
  quoted: msg
});

function safeExtension(mimetype) {
  const raw = String(mimetype || 'application/octet-stream').split(';')[0].split('/')[1] || 'bin';
  return raw.replace(/[^a-zA-Z0-9.+-]/g, '') || 'bin';
}

function makeFilename(node, mimetype) {
  const supplied = String(node?.fileName || '').trim();
  if (supplied) return supplied.replace(/[\\/\0]/g, '_');
  return `legends_${Date.now()}.${safeExtension(mimetype)}`;
}
module.exports = [{
  name: 'tourl',
  aliases: ['upload', 'url'],
  async execute(sock, from, args, msg) {
    try {
      const target = getMediaTarget(msg);
      if (!target || !KINDS.includes(target.kind)) {
        return say(sock, from, msg, `❌ Reply to a photo, video, audio, sticker or file with *${config.PREFIX}tourl*.`);
      }
      await sock.sendMessage(from, {
        react: {
          text: '⏳',
          key: msg.key
        }
      }).catch(() => {});
      const buffer = await download(sock, target);
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error('WhatsApp media download returned an empty file.');
      }
      if (buffer.length > MAX_UPLOAD_BYTES) {
        throw new Error('The file is larger than the 200 MB upload limit.');
      }
      const mimetype = target.node?.mimetype || 'application/octet-stream';
      const filename = makeFilename(target.node, mimetype);
      const hosted = await uploadBuffer(buffer, filename, mimetype);
      await sock.sendMessage(from, {
        react: {
          text: '✅',
          key: msg.key
        }
      }).catch(() => {});
      return say(sock, from, msg, `🔗 *Your link (${hosted.host}):*\n${hosted.url}` + (hosted.note ? `\n\n_${hosted.note}_` : ''));
    } catch (error) {
      console.error('[3X] tourl upload failed:', error.message);
      await sock.sendMessage(from, {
        react: {
          text: '❌',
          key: msg.key
        }
      }).catch(() => {});
      return say(sock, from, msg, `❌ *Upload failed*\n${error.message || 'Unknown error'}`);
    }
  }
}];
