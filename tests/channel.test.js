"use strict";
// Rules for commands used inside a WhatsApp channel (v3.3).
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const channel = require("../utils/channelSock");
const { idOf } = require("../utils/buttonReply");

const CH = "120363000000000000@newsletter";

function fakeSock(failFirst = 0) {
    const sent = [];
    let failures = failFirst;
    const ev = new EventEmitter();
    const raw = {
        user: { id: "923000000000:1@s.whatsapp.net" },
        ev,
        sendMessage: async (jid, content, options) => {
            if (failures > 0) { failures--; throw new Error("rejected"); }
            sent.push({ jid, content, options });
            return { key: { id: "X" } };
        },
        relayMessage: async () => { throw new Error("buttons must never be relayed into a channel"); }
    };
    return { sock: channel.wrap(raw), sent, ev };
}

test("a video sent as a file becomes a playable video in a channel", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { document: { url: "/tmp/a.mp4" }, mimetype: "video/mp4", fileName: "a.mp4", caption: "c" }, { quoted: { key: {} } });
    assert.ok(sent[0].content.video);
    assert.equal(sent[0].content.document, undefined);
    assert.equal(sent[0].options.quoted, undefined);
});

test("a song sent as a file becomes playable audio in a channel", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { document: { url: "/tmp/a.mp3" }, mimetype: "audio/mpeg", fileName: "a.mp3" });
    assert.ok(sent[0].content.audio);
});

test("an APK is never posted as a file in a channel: a clear text is posted instead", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { document: { url: "/tmp/a.apk" }, mimetype: "application/vnd.android.package-archive", fileName: "a.apk", caption: "My app" });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content.document, undefined);
    assert.match(sent[0].content.text, /My app/);
    assert.match(sent[0].content.text, /channels cannot show files \(a\.apk\)/);
});

test("reactions on the command are skipped in a channel but kept in chats", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { react: { text: "✅", key: {} } });
    assert.equal(sent.length, 0);
    await sock.sendMessage("923111111111@s.whatsapp.net", { react: { text: "✅", key: {} } });
    assert.equal(sent.length, 1);
});

test("a refused video is never retried as a file in a channel", async () => {
    const { sock, sent } = fakeSock(1);
    await sock.sendMessage(CH, { document: { url: "/tmp/a.mp4" }, mimetype: "video/mp4", fileName: "a.mp4" });
    assert.equal(sent.every(s => !s.content.document), true);
});

test("the channel always gets a clear message for a file", async () => {
    const { sock, sent } = fakeSock(1);
    await sock.sendMessage(CH, { document: { url: "/tmp/a.apk" }, mimetype: "application/vnd.android.package-archive", fileName: "a.apk" });
    assert.match(sent[sent.length - 1].content.text, /channels cannot show files/);
});

test("a button card becomes text and its first choice is picked automatically", async () => {
    const { sock, sent, ev } = fakeSock();
    const tapped = new Promise(resolve => ev.once("messages.upsert", resolve));
    await sock.relayMessage(CH, {
        interactiveMessage: {
            body: { text: "Pick a format" },
            nativeFlowMessage: {
                buttons: [
                    { name: "cta_url", buttonParamsJson: JSON.stringify({ display_text: "Open", url: "https://example.com" }) },
                    { name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: "Video", id: ".ttvideo_1_2" }) }
                ]
            }
        }
    });
    assert.match(sent[0].content.text, /Pick a format/);
    assert.match(sent[0].content.text, /https:\/\/example\.com/);
    const event = await tapped;
    const params = event.messages[0].message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson;
    assert.equal(idOf(params), ".ttvideo_1_2");
    assert.equal(event.messages[0].key.remoteJid, CH);
});

test("a tapped button id is read from its JSON", () => {
    assert.equal(idOf('{"id":".sctrack_0_123"}'), ".sctrack_0_123");
    assert.equal(idOf(".plain_id"), ".plain_id");
    assert.equal(idOf(""), null);
});
