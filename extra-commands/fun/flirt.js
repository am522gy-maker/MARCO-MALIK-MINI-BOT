/**
 * Flirt - Get a random flirty message from API
 */

// The old online service is gone, so the lines live in the bot itself.
const LINES = [
  "Are you WiFi? Because I'm feeling a strong connection. 📶",
  "If you were a message, I'd never leave you on read. 💬",
  "Is your name Google? Because you have everything I'm searching for. 🔍",
  "You must be a charger, because without you I'm at 1%. 🔋",
  "Are you a screenshot? Because I want to keep you forever. 📸",
  "My phone has many contacts, but only yours makes me smile. 😊",
  "If kindness were a status, yours would get a million views. ✨",
  "You're the notification I always hope to see. 🔔",
  "Do you have a map? I keep getting lost in your smile. 🗺️",
  "Even autocorrect can't find a better word for you than 'perfect'. 💖"
];
module.exports = {
  name: 'flirt',
  aliases: ['pickup', 'pickupline'],
  category: 'fun',
  desc: 'Get a random flirty pickup line',
  usage: 'flirt [@user]',
  execute: async (sock, msg, args, extra) => {
    try {
      // Fetch flirt message from API
      const flirtText = LINES[Math.floor(Math.random() * LINES.length)];
      const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
      if (mentioned.length > 0) {
        await sock.sendMessage(extra.from, {
          text: flirtText,
          mentions: mentioned
        }, {
          quoted: msg
        });
      } else {
        await extra.reply(flirtText);
      }
    } catch (error) {
      console.error('Flirt Error:', error);
      await extra.reply(`❌ Error: ${error.message}`);
    }
  }
};