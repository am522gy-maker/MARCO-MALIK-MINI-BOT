/**
 * Pair Command - Generate a pairing code for a WhatsApp number
 *
 * This now calls the bot's OWN web pairing endpoint (the same one the
 * pairing website uses) instead of a third-party service
 * (cyntron-x-pair.onrender.com). That service is run by someone else,
 * unrelated to this bot, and "Failed to generate pairing code" simply
 * meant their server was unreachable or down - nothing on our side could
 * fix that. Using our own /pair endpoint removes that dependency
 * entirely and reuses the retry/version-lookup logic already built into
 * index.js.
 */

const axios = require('axios');
const {
  sendButtons
} = require('gifted-btns');
const config = require('../../config');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// The web server and this command run in the same process, so this never
// leaves the machine - it is a loopback call, not a real network request.
const LOCAL_PAIR_URL = `http://127.0.0.1:${process.env.PORT || 3000}/pair`;

module.exports = {
  name: 'pair',
  aliases: ['paircode', 'linkdevice'],
  category: 'general',
  description: 'Generate a pairing code to link a WhatsApp number',
  usage: '.pair <country-code+number>  e.g. .pair 923001234567',
  async execute(sock, msg, args, extra) {
    const chatId = extra.from;
    try {
      const q = args.join(' ').trim();
      if (!q) {
        await sock.sendMessage(chatId, {
          text: `⚠️ *Oops!* You forgot the number.\n\nUse the complete number with country code, digits only. Pakistan example: *.pair 923001234567*`
        }, {
          quoted: msg
        });
        await sock.sendMessage(chatId, {
          react: {
            text: '⚠️',
            key: msg.key
          }
        });
        return;
      }

      // Support comma-separated numbers, keep digits only
      const numbers = q.split(',').map(v => v.replace(/[^0-9]/g, '')).filter(v => v.length >= 10 && v.length <= 15);
      if (numbers.length === 0) {
        await sock.sendMessage(chatId, {
          text: '❌ *Invalid number format.* Use 10–15 digits with the country code. Example: *.pair 923001234567*'
        }, {
          quoted: msg
        });
        await sock.sendMessage(chatId, {
          react: {
            text: '❌',
            key: msg.key
          }
        });
        return;
      }
      for (const number of numbers) {
        const whatsappID = `${number}@s.whatsapp.net`;
        let result;
        try {
          result = await sock.onWhatsApp(whatsappID);
        } catch (error) {
          await sock.sendMessage(chatId, {
            text: `⚠️ WhatsApp could not verify *${number}* right now. Check the number and try again when the bot is online. No pairing code was generated.`
          }, { quoted: msg });
          continue;
        }
        if (!result?.[0]?.exists) {
          await sock.sendMessage(chatId, {
            text: `🚫 WhatsApp did not find *${number}*. Check the country code and every digit. For Pakistan, enter 92 followed by the full 10-digit mobile number (example: *.pair 923001234567*). No code was generated.`
          }, { quoted: msg });
          await sock.sendMessage(chatId, {
            react: {
              text: '🚫',
              key: msg.key
            }
          });
          continue;
        }
        await sock.sendMessage(chatId, {
          text: `⏳ Generating code for: *${number}* 🔐`
        }, {
          quoted: msg
        });
        await sock.sendMessage(chatId, {
          react: {
            text: '⏳',
            key: msg.key
          }
        });
        try {
          const response = await axios.post(
            LOCAL_PAIR_URL,
            { phone: number },
            { timeout: 60000, headers: { 'Content-Type': 'application/json' } }
          );
          const code = response.data?.code;
          if (!code) {
            throw new Error(response.data?.error || 'Service Unavailable');
          }
          await sleep(1000);
          const pairingText = `🔐 *Pairing Code for ${number}*\n\n\`\`\`${code}\`\`\`\n\n📲 *How to link your device:*\n1️⃣ Open WhatsApp on your phone\n2️⃣ Tap *Menu* (⋮) or *Settings*\n3️⃣ Go to *Linked Devices*\n4️⃣ Tap *Link a Device*\n5️⃣ Tap *Link with phone number instead*\n6️⃣ Enter the code above 👆\n\n⏱️ _Code expires in a few minutes. Act fast!_`;
          const buttonMessage = {
            text: pairingText,
            footer: `Powered by ${config.botName}`,
            buttons: [{
              name: 'cta_copy',
              buttonParamsJson: JSON.stringify({
                display_text: '📋 Copy Code',
                copy_code: code
              })
            }]
          };
          try {
            // Keep the copy button where the client supports native-flow messages.
            await sendButtons(sock, chatId, buttonMessage, { quoted: msg });
          } catch (buttonError) {
            // Some WhatsApp clients reject cta_copy cards. Never lose the code:
            // deliver the same code as a normal text message instead.
            console.warn('Pairing copy button failed; sending text fallback:', buttonError.message);
            await sock.sendMessage(chatId, { text: pairingText }, { quoted: msg });
          }
          await sock.sendMessage(chatId, {
            react: {
              text: '✅',
              key: msg.key
            }
          });
        } catch (apiError) {
          console.error('Pair API Error:', apiError.message);
          const errorMessage = `❌ Failed to generate pairing code 😔\n\n*Reason:* ${apiError.message}\n\nPlease try again in a moment.`;
          await sock.sendMessage(chatId, {
            text: errorMessage
          }, {
            quoted: msg
          });
          await sock.sendMessage(chatId, {
            react: {
              text: '⚠️',
              key: msg.key
            }
          });
        }
      }
    } catch (error) {
      console.error('Pair command error:', error);
      await sock.sendMessage(chatId, {
        text: '💥 Unexpected error occurred 😵\n\nPlease try again later 🙏'
      }, {
        quoted: msg
      });
      await sock.sendMessage(chatId, {
        react: {
          text: '💥',
          key: msg.key
        }
      });
    }
  }
};
