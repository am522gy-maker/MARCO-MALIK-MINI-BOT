"use strict";

/*
 * Menu buttons.
 *
 *  - sendMenuWithButtons(): the style-1 menu card (picture, text, and the
 *    PAIRING SITE / PING buttons), sent with gifted-btns.
 *  - attachMenuButtons(): makes the PING button work when someone taps it.
 *    (The main message handler only reads typed text, so taps need this.)
 *  - verifiedQuote(): the "WhatsApp Business ✓ / Contact: <name>" bubble
 *    shown above the menu.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const PING_ID = "legends_menu_ping";

const attached = new WeakSet();

// The "WhatsApp Business ✓ / Contact: <name>" bubble shown above the menu.
function verifiedQuote(name, phone) {
    const number = String(phone || "0").replace(/\D/g, "") || "0";

    const vcard = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `N:;${name};;;`,
        `FN:${name}`,
        `ORG:${name};`,
        `TEL;type=CELL;type=VOICE;waid=${number}:+${number}`,
        `X-WA-BIZ-NAME:${name}`,
        `X-WA-BIZ-DESCRIPTION:${name}`,
        "END:VCARD"
    ].join("\n");

    return {
        key: {
            remoteJid: "status@broadcast",
            fromMe: false,
            participant: "13135550002@s.whatsapp.net",
            id: "3X-MENU-QUOTE"
        },
        message: {
            contactMessage: {
                displayName: name,
                vcard
            }
        }
    };
}

function isGroupJid(jid) {
    return String(jid || "").endsWith("@g.us");
}

// gifted-btns wants a file path or URL for the picture, so a Buffer is saved first.
function imageSource(image) {
    if (image && typeof image === "object" && image.url) return { url: image.url };

    const file = path.join(os.tmpdir(), "legends-menu-image.jpg");
    fs.writeFileSync(file, image);

    return { url: file };
}

async function sendMenuWithButtons(sock, from, quoted, { image, body, footer, pairUrl }) {
    // Same button library the rest of the bot already uses.
    const { sendButtons } = require("gifted-btns");

    await sendButtons(sock, from, {
        title: "",
        text: body,
        footer,
        image: imageSource(image),
        buttons: [
            ...(pairUrl ? [{
                name: "cta_url",
                buttonParamsJson: JSON.stringify({
                    display_text: "🔐 PAIRING SITE",
                    url: pairUrl
                })
            }] : []),
            {
                id: PING_ID,
                text: "📍 PING"
            }
        ]
    }, { quoted });

    console.log("[3X] Style 1 menu sent with buttons");
}

/*
 * v3.2 — "all buttons" menu (style 2).
 * Row / button ids:
 *   3xcmd:<name>     runs that command
 *   3xmenu:<section> opens that menu section as its own button card
 */
const CMD_PREFIX = "3xcmd:";
const MENU_PREFIX = "3xmenu:";

async function sendButtonCard(sock, from, quoted, { image, title, body, footer, buttons }) {
    // sendInteractiveMessage allows every button kind (lists, quick replies, links).
    const { sendInteractiveMessage } = require("gifted-btns");
    await sendInteractiveMessage(sock, from, {
        ...(title ? { title } : {}),
        text: body,
        footer,
        ...(image ? { image: imageSource(image) } : {}),
        interactiveButtons: buttons
    }, quoted ? { quoted } : undefined);
}

// Splits a long list of rows into several "single_select" buttons so WhatsApp accepts them.
function selectButtons(label, sections, maxRows = 120) {
    const buttons = [];
    let current = [];
    let count = 0;
    const flush = () => {
        if (!current.length) return;
        buttons.push(current);
        current = [];
        count = 0;
    };
    for (const section of sections) {
        let rows = section.rows.slice();
        while (rows.length) {
            const room = maxRows - count;
            if (room <= 0) { flush(); continue; }
            const part = rows.splice(0, room);
            current.push({ title: section.title, rows: part });
            count += part.length;
        }
    }
    flush();
    return buttons.map((secs, i) => ({
        name: "single_select",
        buttonParamsJson: JSON.stringify({
            title: buttons.length > 1 ? `${label} ${i + 1}/${buttons.length}` : label,
            sections: secs
        })
    }));
}

function quickReply(text, id) {
    return { name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: text, id }) };
}

function urlButton(text, url) {
    return { name: "cta_url", buttonParamsJson: JSON.stringify({ display_text: text, url }) };
}

function getTapId(message) {
    const m = message?.message;
    if (!m) return null;

    const raw =
        m.buttonsResponseMessage?.selectedButtonId ||
        m.templateButtonReplyMessage?.selectedId ||
        m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
        null;

    if (!raw) return null;

    try {
        const parsed = JSON.parse(raw);
        return parsed?.id || null;
    } catch {
        return String(raw);
    }
}

function attachMenuButtons(sock) {
    sock = sock?.__raw || sock;
    if (!sock?.ev || attached.has(sock)) return false;
    attached.add(sock);

    const seenTaps = new Set();

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
        for (const message of messages || []) {
            try {
                const tap = getTapId(message);
                if (!tap) continue;

                // The owner's own taps (from the linked phone) can arrive as "append".
                if (type && type !== "notify") {
                    if (!message.key?.fromMe) continue;
                    const ts = Number(message.messageTimestamp?.toString?.() || message.messageTimestamp || 0);
                    if (!ts || Math.abs(Date.now() / 1000 - ts) > 90) continue;
                }
                const tapKey = message.key?.id;
                if (tapKey) {
                    if (seenTaps.has(tapKey)) continue;
                    seenTaps.add(tapKey);
                    if (seenTaps.size > 500) seenTaps.delete(seenTaps.values().next().value);
                }

                let commandName = null;
                let args = [];
                if (tap === PING_ID) commandName = "ping";
                else if (String(tap).startsWith(CMD_PREFIX)) commandName = String(tap).slice(CMD_PREFIX.length).trim().toLowerCase();
                else if (String(tap).startsWith(MENU_PREFIX)) { commandName = "menu"; args = String(tap).slice(MENU_PREFIX.length).trim().toLowerCase().split(":").filter(Boolean); }
                if (!commandName) continue;

                const { commands } = require("./commandLoader");
                const command = commands.get(commandName);
                if (!command) continue;

                const from = message.key.remoteJid;
                const isGroup = isGroupJid(from);
                const fromMe = Boolean(message.key.fromMe);
                const isChannelTap = String(from || "").endsWith("@newsletter");
                const phone = String(sock.user?.id || "").split(":")[0].split("@")[0];
                const isPn = j => typeof j === "string" && j.endsWith("@s.whatsapp.net");
                const k = message.key;

                const sender = fromMe
                    ? `${phone}@s.whatsapp.net`
                    : (isChannelTap
                        ? `${phone}@s.whatsapp.net` // channel poster = the bot owner/admin
                        : (isGroup
                        ? ([k.participantAlt, k.participantPn, k.participant].find(isPn) || k.participant || from)
                        : ([k.remoteJidAlt, k.senderPn, from].find(isPn) || from)));

                let prefix = ".";
                try { prefix = require("./settingsStore").get(`${phone}_prefix`, null) || require("../config/config").PREFIX || "."; } catch { /* default */ }

                // Channel taps execute through the channel-safe wrapper with
                // the same helpers the text dispatch provides, so a tapped
                // menu button behaves exactly like typing in chat/group.
                let execSock = sock;
                let execExtra = {
                    commands,
                    sender,
                    isGroup,
                    fromMe: fromMe || isChannelTap,
                    prefix,
                    sessionOwner: phone,
                    pushName: message.pushName || "",
                    fromButton: true
                };
                if (isChannelTap) {
                    try {
                        const _ch = require("./channelSock");
                        if (!(await _ch.canUseChannel(sock, from, Boolean(message.key?.fromMe)))) continue;
                        execSock = _ch.wrap(sock);
                        execExtra = {
                            ...execExtra,
                            from,
                            isChannel: true,
                            reply: (text) => execSock.sendMessage(from, { text }).catch(() => {}),
                            react: () => Promise.resolve(),
                            isOwner: true,
                            isAdmin: false
                        };
                    } catch { continue; }
                }
                // Goes through the normal mode guard, so private mode still applies.
                await command.execute(execSock, from, args, message, execExtra);
            } catch (error) {
                console.error("[3X] Menu button error:", error.message);
            }
        }
    });

    return true;
}

module.exports = { sendMenuWithButtons, sendButtonCard, selectButtons, quickReply, urlButton, attachMenuButtons, verifiedQuote, PING_ID, CMD_PREFIX, MENU_PREFIX };
