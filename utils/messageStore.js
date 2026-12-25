"use strict";

const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const viewOnceCache = require("./viewOnceCache");

const MAX_MESSAGES_PER_CHAT = 500;
const MAX_VIEW_ONCE_BYTES = 100 * 1024 * 1024;

const store = {
    messages: Object.create(null)
};

const quietLogger = {
    level: "silent",
    child() { return this; },
    trace() {},
    debug() {},
    info() {},
    warn() {},
    error() {}
};

/* View-once capture: WhatsApp only lets us read a view-once while it is
 * fresh, so it is downloaded the moment it arrives and kept for .vv. */

function findViewOnce(message) {
    const content = message?.message;
    if (!content) return null;

    const inner =
        content.viewOnceMessageV2?.message ||
        content.viewOnceMessageV2Extension?.message ||
        content.viewOnceMessage?.message ||
        content.ephemeralMessage?.message?.viewOnceMessage?.message ||
        content.ephemeralMessage?.message?.viewOnceMessageV2?.message ||
        null;

    for (const type of ["image", "video", "audio"]) {
        const key = `${type}Message`;

        if (content[key]?.viewOnce) return { type, node: content[key] };
        if (inner?.[key]) return { type, node: inner[key] };
    }

    return null;
}

let reuploader = null;

// index/vendor code can hand over the socket so expired media can be re-requested.
function setSocket(sock) {
    if (typeof sock?.updateMediaMessage === "function") {
        reuploader = sock.updateMediaMessage.bind(sock);
    }
}

async function downloadViewOnce(message) {
    const options = { logger: quietLogger, ...(reuploader ? { reuploadRequest: reuploader } : {}) };

    try {
        return await downloadMediaMessage(message, "buffer", {}, options);
    } catch (error) {
        // One more try a moment later; the media server is sometimes not ready yet.
        await new Promise(resolve => setTimeout(resolve, 2500));
        return downloadMediaMessage(message, "buffer", {}, options);
    }
}

function captureViewOnce(message) {
    try {
        const found = findViewOnce(message);
        const id = message?.key?.id;

        if (!found || !id || viewOnceCache.get(id)) return;
        if (!found.node?.mediaKey?.length) return;

        downloadViewOnce(message)
            .then(buffer => {
                if (!buffer?.length || buffer.length > MAX_VIEW_ONCE_BYTES) return;

                viewOnceCache.remember(id, {
                    buffer,
                    type: found.type,
                    node: found.node,
                    chat: message.key.remoteJid,
                    sender: message.key.participant || message.key.remoteJid
                });
            })
            .catch(error => {
                console.log("[VV-CACHE] could not save a view-once:", error.message);
            });
    } catch (error) {
        console.log("[VV-CACHE] error:", error.message);
    }
}

function saveMessage(message) {
    if (!message?.key?.id || !message?.key?.remoteJid) {
        return false;
    }

    const chatId = message.key.remoteJid;

    if (!store.messages[chatId]) {
        store.messages[chatId] = Object.create(null);
    }

    const chatMessages = store.messages[chatId];

    chatMessages[message.key.id] = message;

    const ids = Object.keys(chatMessages);

    while (ids.length > MAX_MESSAGES_PER_CHAT) {
        delete chatMessages[ids.shift()];
    }

    if (!message.key.fromMe) captureViewOnce(message);

    return true;
}

function clearMessages(chatId) {
    if (chatId) {
        delete store.messages[chatId];
        return true;
    }

    store.messages = Object.create(null);
    return true;
}

module.exports = {
    store,
    setSocket,
    saveMessage,
    clearMessages
};
