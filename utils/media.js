
"use strict";

const { downloadMediaMessage } = require("@whiskeysockets/baileys");

const quietLogger = {
    level: "silent",
    child() { return this; },
    trace() {},
    debug() {},
    info() {},
    warn() {},
    error() {}
};

const WRAPPER_KEYS = [
    "ephemeralMessage",
    "viewOnceMessage",
    "viewOnceMessageV2",
    "viewOnceMessageV2Extension",
    "documentWithCaptionMessage"
];

function unwrap(message) {
    let current = message;

    for (let i = 0; i < 10 && current; i++) {
        let next = null;

        for (const key of WRAPPER_KEYS) {
            if (current[key]?.message) {
                next = current[key].message;
                break;
            }
        }

        if (!next) break;
        current = next;
    }

    return current || null;
}

function pickMedia(message) {
    if (!message) return null;

    for (const key of [
        "imageMessage",
        "videoMessage",
        "stickerMessage",
        "audioMessage",
        "documentMessage"
    ]) {
        if (message[key]) {
            return {
                kind: key.replace("Message", "").toLowerCase(),
                node: message[key]
            };
        }
    }

    return null;
}

function findQuotedContext(message) {
    const visited = new Set();

    function search(node, depth) {
        if (
            !node ||
            typeof node !== "object" ||
            depth > 10 ||
            visited.has(node)
        ) {
            return null;
        }

        visited.add(node);

        if (node.contextInfo?.quotedMessage) {
            return node.contextInfo;
        }

        for (const [key, value] of Object.entries(node)) {
            if (key === "contextInfo" || key === "quotedMessage") continue;
            if (!value || typeof value !== "object") continue;

            const found = Array.isArray(value)
                ? value.map(item => search(item, depth + 1)).find(Boolean)
                : search(value, depth + 1);

            if (found) return found;
        }

        return null;
    }

    return search(message, 0);
}

function getMediaTarget(msg) {
    if (!msg?.key || !msg?.message) return null;

    const directContent = unwrap(msg.message);
    const direct = pickMedia(directContent);

    if (direct) {
        return {
            ...direct,
            msg: {
                key: msg.key,
                message: msg.message
            }
        };
    }

    const context = findQuotedContext(msg.message);
    const originalQuoted = context?.quotedMessage;

    if (!originalQuoted) return null;

    const quotedContent = unwrap(originalQuoted);
    const quotedMedia = pickMedia(quotedContent);

    if (!quotedMedia) return null;

    return {
        ...quotedMedia,
        msg: {
            key: {
                remoteJid: context.remoteJid || msg.key.remoteJid,
                id: context.stanzaId,
                participant: context.participant,
                fromMe: Boolean(context.fromMe)
            },
            message: originalQuoted
        }
    };
}

// Media posted in a CHANNEL is not encrypted, so it has no media key and the
// normal decrypting download fails with "Cannot derive from empty media key".
// Such a file is fetched directly from WhatsApp's media server instead.
function plainMediaUrl(node) {
    if (!node || node.mediaKey?.length) return null;
    if (typeof node.url === "string" && /^https:\/\//i.test(node.url)) return node.url;
    if (typeof node.directPath === "string" && node.directPath.startsWith("/")) {
        return `https://mmg.whatsapp.net${node.directPath}`;
    }
    return null;
}

async function downloadPlain(url) {
    const axios = require("axios");
    const res = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: 180000,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        headers: { Origin: "https://web.whatsapp.com", "User-Agent": "Mozilla/5.0" }
    });
    const buffer = Buffer.from(res.data);
    if (!buffer.length) throw new Error("The media file was empty.");
    return buffer;
}

async function download(sock, target) {
    if (!target?.msg?.message) {
        throw new Error("The replied media message could not be identified.");
    }

    const node = target.node || pickMedia(unwrap(target.msg.message))?.node;
    const plain = plainMediaUrl(node);
    if (plain) return downloadPlain(plain);

    const reuploadRequest =
        typeof sock?.updateMediaMessage === "function"
            ? sock.updateMediaMessage.bind(sock)
            : undefined;

    return downloadMediaMessage(
        target.msg,
        "buffer",
        {},
        {
            logger: quietLogger,
            ...(reuploadRequest ? { reuploadRequest } : {})
        }
    );
}

module.exports = {
    getMediaTarget,
    download,
    plainMediaUrl,
    unwrap,
    pickMedia,
    findQuotedContext
};
