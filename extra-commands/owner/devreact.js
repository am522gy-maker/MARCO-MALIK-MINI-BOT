'use strict';

/**
 * Developer auto-react
 *
 * Whenever one of the developer/owner numbers (OWNER_NUMBER in config/config.js) sends a message in
 * any chat the bot can see, the bot reacts to it with 🔱. This only reacts; it does not change who
 * is allowed to run owner commands.
 *
 * It works through the "handleStatusReply" hook that utils/vendorEvents.js calls for every new
 * incoming message, so no change to index.js is needed.
 *
 * Settings (optional, on your host): DEV_REACT=off turns it off, DEV_REACT_EMOJI changes the emoji.
 */

const { CORE_DEVS } = require('../../utils/coreDevs');
let jidHelper = null;
try {
  jidHelper = require('../../utils/jidHelper');
} catch (_) {}

const EMOJI = process.env.DEV_REACT_EMOJI || '🔱';
const MAX_AGE_SECONDS = 120; // never react to old messages (for example after a reconnect)
const IGNORED_TYPES = new Set(['reactionMessage', 'encReactionMessage', 'protocolMessage', 'senderKeyDistributionMessage', 'pollUpdateMessage', 'editedMessage', 'keepInChatMessage', 'messageContextInfo']);
const reacted = new Set();

const digits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');

// Fixed developer numbers (utils/coreDevs.js) - the same on every
// deployment of this bot, not whatever OWNER_NUMBER a particular
// deployment has set. This is what makes the react work across everyone
// who runs 3X LEGENDS, not just the bot you personally paired.
function devNumbers() {
  return CORE_DEVS.map(dev => dev.number).filter(Boolean);
}

function unwrap(message) {
  return message?.ephemeralMessage?.message || message?.viewOnceMessageV2Extension?.message || message?.viewOnceMessageV2?.message || message?.viewOnceMessage?.message || message?.documentWithCaptionMessage?.message || message || {};
}

// Every phone number this message could belong to (handles normal IDs and the newer LID IDs)
async function senderNumbers(sock, msg) {
  const key = msg.key || {};
  const ids = [key.participant, key.participantPn, key.participantAlt, key.senderPn, msg.participant, key.remoteJidAlt];
  if (!String(key.remoteJid || '').endsWith('@g.us')) ids.push(key.remoteJid);
  const numbers = new Set();
  for (const id of ids) {
    if (!id || typeof id !== 'string') continue;
    if (/@(hosted\.)?lid$/.test(id)) {
      try {
        const phone = jidHelper?.resolvePhone ? await jidHelper.resolvePhone(sock, id) : null;
        if (phone) numbers.add(digits(phone));
      } catch (_) {}
    } else {
      numbers.add(digits(id));
    }
  }
  return numbers;
}
module.exports = {
  name: 'devreact',
  aliases: ['devreaction'],
  category: 'owner',
  description: 'Shows the developer auto-react settings',
  usage: '.devreact',
  ownerOnly: true,
  async execute(sock, msg, args, extra) {
    const on = String(process.env.DEV_REACT || 'on').toLowerCase() !== 'off';
    const list = devNumbers().map(n => `• +${n}`).join('\n') || '• (none set)';
    return extra.reply(`${EMOJI} *DEV AUTO-REACT*\n\nStatus: *${on ? 'ON' : 'OFF'}*\nEmoji: ${EMOJI}\n\n*Developers:*\n${list}\n\n_The bot reacts with ${EMOJI} whenever one of these numbers sends a message._`);
  },
  // Called by utils/vendorEvents.js for every new incoming message.
  async handleStatusReply(sock, msg) {
    try {
      if (String(process.env.DEV_REACT || 'on').toLowerCase() === 'off') return;
      if (!msg?.key?.id || !msg.message || msg.key.fromMe) return;
      const from = msg.key.remoteJid || '';
      if (!from || from === 'status@broadcast' || from.endsWith('@newsletter')) return;
      const timestamp = Number(msg.messageTimestamp?.toString?.() ?? msg.messageTimestamp ?? 0);
      if (timestamp && Date.now() / 1000 - timestamp > MAX_AGE_SECONDS) return;
      const types = Object.keys(unwrap(msg.message)).filter(type => !IGNORED_TYPES.has(type));
      const hasIgnored = Object.keys(unwrap(msg.message)).some(type => IGNORED_TYPES.has(type) && type !== 'messageContextInfo');
      if (!types.length || hasIgnored) return;
      const devs = devNumbers();
      if (!devs.length) return;
      const id = `${from}:${msg.key.id}`;
      if (reacted.has(id)) return;
      const numbers = await senderNumbers(sock, msg);
      if (![...numbers].some(number => devs.includes(number))) return;
      reacted.add(id);
      if (reacted.size > 500) reacted.delete(reacted.values().next().value);
      await sock.sendMessage(from, {
        react: {
          text: EMOJI,
          key: msg.key
        }
      });
    } catch (error) {
      console.error('[devreact]', error.message);
    }
  }
};
