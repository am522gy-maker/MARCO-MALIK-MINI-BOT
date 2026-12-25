const config = require('../../config');
const fs = require('fs');
const path = require('path');
const {
  downloadMediaMessage
} = require('@whiskeysockets/baileys');
const https = require('https');
const http = require('http');
const db = require('../../database');
const settings = require('../../utils/settings');
const IMAGE_PATH = path.join(__dirname, '../../utils/bot_image.jpg');
const MENU1_PATH = path.join(__dirname, '../../assets/menu1.jpg');
const PERSIST_PATH = path.join(__dirname, '../../data/custom_menu.jpg'); // survives resets
const DEFAULT_IMAGE = path.join(__dirname, '../../assets/menu2.jpg'); // always present, used for reset
const MENU_SETTINGS_FILE = path.join(__dirname, '../../data/menuSettings.json');

// Switch menu style to 3 (image + text + ad-reply) whenever a custom image is set
function applyMenuStyle3() {
  try {
    let current = {};
    if (fs.existsSync(MENU_SETTINGS_FILE)) {
      current = JSON.parse(fs.readFileSync(MENU_SETTINGS_FILE, 'utf8'));
    }
    current.menuStyle = '3';
    fs.mkdirSync(path.dirname(MENU_SETTINGS_FILE), {
      recursive: true
    });
    fs.writeFileSync(MENU_SETTINGS_FILE, JSON.stringify(current, null, 2));
    settings.set('menuStyle', '3');
  } catch (e) {
    console.error('[setmenuimage] Could not auto-set menu style:', e.message);
  }
}
function downloadFromUrl(url) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    client.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0'
      },
      timeout: 15000
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return downloadFromUrl(res.headers.location).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}
// Saves the picture for THIS connected number only (other users keep theirs).
function userImagePath() {
  const phone = require('../../utils/sessionContext').currentPhone();
  if (!phone) throw new Error('Could not tell which bot number this is.');
  const { DATA_DIR } = require('../../panel/paths');
  const dir = path.join(DATA_DIR, 'userimg');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${phone}.jpg`);
}
async function saveImage(buffer) {
  let finalBuffer = buffer;
  try {
    const Jimp = require('jimp');
    const image = await Jimp.read(buffer);
    finalBuffer = await image.quality(90).getBufferAsync(Jimp.MIME_JPEG);
  } catch {}
  fs.writeFileSync(userImagePath(), finalBuffer);
}
module.exports = {
  name: 'setmenuimage',
  aliases: ['setmenuimg', 'setbotimage', 'setbotimg', 'botimage', 'menuimage'],
  category: 'owner',
  description: 'Set bot/menu image. Reply to image, send URL, @mention, or use "reset".',
  usage: '.setmenuimage (reply to image) | .setmenuimage <url> | .setmenuimage @user | .setmenuimage reset',
  ownerOnly: true,
  async execute(sock, msg, args, extra) {
    try {
      const chatId = extra.from;
      const prefix = config.prefix || '';
      if (args[0] && args[0].toLowerCase() === 'reset') {
        try {
          const file = userImagePath();
          if (fs.existsSync(file)) fs.unlinkSync(file);
          return extra.reply('✅ Your menu picture has been reset to default.');
        } catch (e) {
          return extra.reply(`❌ Reset failed: ${e.message}`);
        }
      }
      if (args[0] && /^https?:\/\//i.test(args[0])) {
        await extra.react('⏳');
        try {
          const buffer = await downloadFromUrl(args[0]);
          await saveImage(buffer);
          await extra.react('✅');
          return extra.reply('✅ Bot image updated from URL!');
        } catch (e) {
          return extra.reply(`❌ Failed to download image: ${e.message}`);
        }
      }
      const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid;
      if (mentioned && mentioned.length > 0) {
        await extra.react('⏳');
        try {
          const ppUrl = await sock.profilePictureUrl(mentioned[0], 'image');
          const buffer = await downloadFromUrl(ppUrl);
          await saveImage(buffer);
          await extra.react('✅');
          return extra.reply('✅ Bot image set from mentioned user\'s profile picture!');
        } catch {
          return extra.reply('❌ Could not get profile picture of mentioned user. They may not have one set.');
        }
      }
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      const quotedMsg = ctx?.quotedMessage;
      if (!quotedMsg) {
        return extra.reply(`📷 *Set Bot Image*\n\n` + `*Methods:*\n` + `• Reply to an image: *${prefix}setmenuimage*\n` + `• From URL: *${prefix}setmenuimage <url>*\n` + `• From user: *${prefix}setmenuimage @user*\n` + `• Remove: *${prefix}setmenuimage reset*`);
      }
      const imageMsg = quotedMsg.imageMessage || quotedMsg.stickerMessage;
      if (!imageMsg) {
        return extra.reply('❌ Reply to an *image* or *sticker*.');
      }
      await extra.react('⏳');
      const targetMessage = {
        key: {
          remoteJid: chatId,
          id: ctx.stanzaId,
          participant: ctx.participant
        },
        message: quotedMsg
      };
      const mediaBuffer = await downloadMediaMessage(targetMessage, 'buffer', {}, {
        logger: undefined,
        reuploadRequest: sock.updateMediaMessage
      });
      if (!mediaBuffer || mediaBuffer.length === 0) {
        return extra.reply('❌ Failed to download the image. Try sending a fresh image and replying to it.');
      }
      await saveImage(mediaBuffer);
      await extra.react('✅');
      await extra.reply('✅ Bot image updated!');
    } catch (error) {
      console.error('setmenuimage error:', error);
      await extra.reply(`❌ Error: ${error.message}`);
    }
  }
};