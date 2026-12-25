"use strict";
// Regression tests for the 2026-12-23 media fixes (recording 1000005423):
//  - channel button cards must never reach WhatsApp as interactive updates
//  - Threads links are accepted by the Instagram downloader
//  - download limits are the 2000 MB WhatsApp ceiling everywhere
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");

const channel = require("../utils/channelSock");
const CH = "120363000000000000@newsletter";

function fakeSock() {
    const sent = [];
    const ev = new EventEmitter();
    const raw = {
        user: { id: "923000000000:1@s.whatsapp.net" },
        ev,
        sendMessage: async (jid, content, options) => {
            sent.push({ jid, content, options });
            return { key: { id: "X" } };
        },
        relayMessage: async () => { throw new Error("must not relay into channel"); }
    };
    return { sock: channel.wrap(raw), sent, ev };
}

test("a buttons card sent via sendMessage becomes plain text in a channel", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, {
        text: "Pick a format",
        footer: "Marco Malik",
        buttons: [
            { buttonId: ".song https://youtube.com/watch?v=abc", buttonText: { displayText: "Audio" }, type: 1 },
            { url: "https://example.com", buttonText: { displayText: "Open" }, type: 2 }
        ]
    }, { quoted: { key: {} } });
    assert.equal(sent.length, 1);
    assert.match(sent[0].content.text, /Pick a format/);
    assert.match(sent[0].content.text, /https:\/\/example\.com/);
    assert.equal(sent[0].content.buttons, undefined);
    assert.equal(sent[0].options.quoted, undefined);
});

test("edits and deletes are silently dropped inside a channel", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { text: "edited", edit: { remoteJid: CH, id: "1", fromMe: true } });
    await sock.sendMessage(CH, { delete: { remoteJid: CH, id: "1", fromMe: true } });
    assert.equal(sent.length, 0);
});

test("an APK document is replaced by a clear text in a channel", async () => {
    const channel = require("../utils/channelSock");
    const sent = [];
    const sock = channel.wrap({ user: { id: "1:1@s.whatsapp.net" }, ev: { emit() {} }, sendMessage: async (jid, content) => { sent.push(content); return { key: { id: "X" } }; } });
    await sock.sendMessage("120363000000000000@newsletter", { document: { url: "/tmp/a.apk" }, mimetype: "application/vnd.android.package-archive", fileName: "a.apk" });
    assert.equal(sent[0].document, undefined);
    assert.match(sent[0].text, /channels cannot show files/);
});

test("media posted in a channel (no media key) is fetched directly, encrypted chat media is not", () => {
    const { plainMediaUrl } = require("../utils/media");
    assert.equal(plainMediaUrl({ directPath: "/newsletter/newsletter-video/abc" }), "https://mmg.whatsapp.net/newsletter/newsletter-video/abc");
    assert.equal(plainMediaUrl({ url: "https://mmg.whatsapp.net/x", directPath: "/x" }), "https://mmg.whatsapp.net/x");
    assert.equal(plainMediaUrl({ directPath: "/v/t62", mediaKey: Buffer.from("k") }), null);
});

test("Instagram extractor accepts Threads and Instagram links, rejects junk", () => {
    const ig = require("../extra-commands/media/instagram");
    assert.match(ig.extractInstagramUrl("see https://www.threads.net/t/C8abcDEF/post"), /threads\.net\/t\//);
    assert.match(ig.extractInstagramUrl("https://www.instagram.com/reel/C8abcDEF/"), /instagram\.com\/reel\//);
    assert.match(ig.extractInstagramUrl("https://www.instagram.com/p/C8abcDEF/"), /instagram\.com\/p\//);
    assert.equal(ig.extractInstagramUrl("https://example.com/reel/abc"), null);
    assert.equal(ig.extractInstagramUrl("no link here"), null);
});

test("download limits are the 2000 MB WhatsApp ceiling", () => {
    const { getDownloadLimits } = require("../utils/downloadLimits");
    const lim = getDownloadLimits({});
    assert.equal(lim.whatsappMb, 2000);
    assert.equal(lim.videoMb, 2000);
    const ytdl = require("../utils/ytdl");
    assert.equal(ytdl.DEFAULT_MAX_BYTES, 2000 * 1024 * 1024);
});

test("friendlyError explains the YouTube bot check clearly", () => {
    const { friendlyError } = require("../utils/ytdl");
    assert.match(friendlyError(["yt-dlp: Sign in to confirm you're not a bot"]), /bot check|cookies\.txt/);
    assert.match(friendlyError(["provider: timeout"]), /busy or blocked/);
});

test("Server 2 audio has no duration limit and a 2000 MB ceiling", () => {
    const af = require("../server-two/utils/audioFetch");
    assert.equal(af.MAX_SECONDS, 0);
    assert.equal(af.MAX_AUDIO_BYTES, 2000 * 1024 * 1024);
});
