'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../config/config');
const { formatUptime, getRAMUsage, readImage, box } = require('./helpers');
const settingsStore = require('./settingsStore');
const { DATA_DIR } = require('../panel/paths');

// Send the welcome message after successful pairing
async function sendWelcome(sock, phone, commands, opts = {}) {
    const jid = phone + '@s.whatsapp.net';
    const total = new Set(commands.values()).size;
    const ram = getRAMUsage();
    const botName = settingsStore.get(`${phone}_botName`, config.BOT_NAME) || config.BOT_NAME;
    const settingsUrl = config.SITE_URL ? `${config.SITE_URL}/settings` : 'your bot website → Settings';

    const caption = box(botName, [
        '🔥  *CONNECTION SUCCESSFUL*  🔥',
        '',
        '🔥 *3X LEGENDS MINI BOT IS ONLINE*',
        '',
        `📱 *Connected Number:* ${phone}`,
        `🔑 *Command Prefix:* ${config.PREFIX}`,
        `📦 *Available Commands:* ${total}`,
        `🧠 *RAM Usage:* ${ram.used}MB / ${ram.total}MB`,
        `⏱️ *Uptime:* ${formatUptime()}`,
        '',
        '╭─────〔 🔥 QUICK START 🔥 〕',
        `│`,
        `│  Type *${config.PREFIX}menu*`,
        `│  to explore all available commands.`,
        `│`,
        '╰────────────────────',
        '',
        ...(opts.panelCode ? [
            '⚙️ *YOUR SETTINGS LOGIN*',
            `🌐 Open: ${settingsUrl}`,
            `📱 Number: ${phone}`,
            `🔑 Login Code: *${opts.panelCode}*`,
            '_Keep this code private. Send_ *' + config.PREFIX + 'settingscode* _for a new one._',
            ''
        ] : []),
        `📢 *Official Channel:* ${config.CHANNEL_URL}`,
        '',
        '🔥 Your WhatsApp assistant is connected and ready!',
        '✨ Enjoy the 3X LEGENDS experience.',
        '',
        `🔥 *Powered by ${config.FOOTER_BRAND}* 🔥`
    ]);

    // Use the configured menu logo as the welcome image
    const userImage = path.join(DATA_DIR, 'userimg', `${phone}.jpg`);
    const img = readImage(fs.existsSync(userImage) ? userImage : config.MENU_IMAGE);

    if (img) {
        try {
            await sock.sendMessage(jid, {
                image: img,
                caption
            });
            return;
        } catch (error) {
            console.log('⚠️ Welcome image failed:', error.message);
        }
    }

    // Text fallback if the image is unavailable
    await sock.sendMessage(jid, { text: caption });
}

module.exports = {
    sendWelcome
};
