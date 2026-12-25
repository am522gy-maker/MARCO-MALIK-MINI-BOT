"use strict";
// Every command must work inside a WhatsApp CHANNEL the same way it works in
// a chat/group: songs, videos, pictures, stickers, TTS voice, APKs, files,
// button cards (auto-tapped), templates and group-only API calls.
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");

const channel = require("../utils/channelSock");
const CH = "120363000000000000@newsletter";
const GRP = "120363000000000001@g.us";

function fakeSock(opts = {}) {
    const sent = [];
    const groupCalls = [];
    const ev = new EventEmitter();
    const raw = {
        user: { id: "923000000000:1@s.whatsapp.net" },
        ev,
        sendMessage: async (jid, content, options) => {
            if (opts.failVideo && content.video) throw new Error("video bubble refused in channel");
            if (opts.failAudio && content.audio) throw new Error("audio bubble refused in channel");
            if (opts.failImage && content.image) throw new Error("image refused in channel");
            sent.push({ jid, content, options });
            return { key: { id: "X" } };
        },
        relayMessage: async () => { throw new Error("must never relay raw into a channel"); },
        groupMetadata: async (jid) => { groupCalls.push(["groupMetadata", jid]); return { id: jid, subject: "G", participants: [] }; },
        groupParticipantsUpdate: async (jid, list, action) => { groupCalls.push(["groupParticipantsUpdate", jid, action]); return []; },
        sendPresenceUpdate: async () => { throw new Error("presence must not be called for channels"); },
        readMessages: async (keys) => { groupCalls.push(["readMessages", keys.length]); },
    };
    return { sock: channel.wrap(raw), sent, ev, groupCalls };
}

test("a sticker command posts the picture instead of a sticker in a channel", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { sticker: { url: "/tmp/s.webp" } });
    assert.ok(sent[0].content.image);
    assert.equal(sent[0].content.sticker, undefined);
});

test("audio is posted to a channel as a voice note, the only audio a channel shows", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { audio: Buffer.from("voice"), mimetype: "audio/ogg; codecs=opus", ptt: true });
    assert.ok(sent[0].content.audio);
    assert.equal(sent[0].content.ptt, true);
    assert.equal(sent[0].content.document, undefined);
});

test("when WhatsApp refuses a video in a channel, a clear text is posted (never a document)", async () => {
    const { sock, sent } = fakeSock({ failVideo: true });
    await sock.sendMessage(CH, { video: { url: "/tmp/movie.mp4" }, mimetype: "video/mp4", caption: "My trailer" });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content.document, undefined);
    assert.match(sent[0].content.text, /My trailer/);
    assert.match(sent[0].content.text, /did not accept/);
});

test("when WhatsApp refuses a song in a channel, a clear text is posted (never a document)", async () => {
    const { sock, sent } = fakeSock({ failAudio: true });
    await sock.sendMessage(CH, { audio: { url: "/tmp/song.mp3" }, mimetype: "audio/mpeg", fileName: "song.mp3" });
    assert.equal(sent.length, 1);
    assert.match(sent[0].content.text, /did not accept/);
});

test("a song sent as a document becomes a voice note in a channel, title follows as text", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, { document: { url: "/tmp/big.mp3" }, mimetype: "audio/mpeg", fileName: "big.mp3", caption: "Long song" });
    assert.ok(sent[0].content.audio);
    assert.equal(sent[0].content.ptt, true);
    assert.equal(sent[0].content.document, undefined);
    assert.equal(sent[1].content.text, "Long song");
});

test("a real song file is converted to an OGG-Opus voice note for the channel", async () => {
    const fs = require("fs");
    const os = require("os");
    const path = require("path");
    const { execFileSync } = require("child_process");
    const mp3 = path.join(os.tmpdir(), `ch-test-${Date.now()}.mp3`);
    try {
        execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", mp3], { stdio: "ignore" });
    } catch { return; } // no ffmpeg on this machine: nothing to check
    try {
        const { sock, sent } = fakeSock();
        await sock.sendMessage(CH, { audio: { url: mp3 }, mimetype: "audio/mpeg", fileName: "a.mp3", ptt: false });
        assert.equal(sent[0].content.ptt, true);
        assert.equal(sent[0].content.mimetype, "audio/ogg; codecs=opus");
        assert.ok(Buffer.isBuffer(sent[0].content.audio));
        assert.equal(sent[0].content.audio.subarray(0, 4).toString(), "OggS");
    } finally { fs.rmSync(mp3, { force: true }); }
});

function sparseFile(name, bytes) {
    const fs = require("fs");
    const os = require("os");
    const path = require("path");
    const file = path.join(os.tmpdir(), `ch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${name}`);
    const fd = fs.openSync(file, "w");
    fs.ftruncateSync(fd, bytes);
    fs.closeSync(fd);
    return file;
}
const MB = 1024 * 1024;

test("channel limits: video, film and song 64 MB (WhatsApp's video limit)", () => {
    const { getChannelLimits } = require("../utils/downloadLimits");
    const lim = getChannelLimits({});
    assert.equal(lim.video.mb, 64);
    assert.equal(lim.audio.mb, 64);
    assert.equal(lim.movie.mb, 64);
    assert.equal(getChannelLimits({ CHANNEL_VIDEO_MB: "30" }).video.mb, 30);
    assert.equal(getChannelLimits({ CHANNEL_MOVIE_MB: "9000" }).movie.mb, 2000);
});

test("a video above 64 MB that cannot be made smaller is refused with a clear text", async () => {
    const fs = require("fs");
    const big = sparseFile("clip.mp4", 65 * MB); // not a real video: cannot be converted
    try {
        const { sock, sent } = fakeSock();
        await sock.sendMessage(CH, { document: { url: big }, mimetype: "video/mp4", fileName: "clip.mp4", caption: "Clip" });
        assert.equal(sent.length, 1);
        assert.match(sent[0].content.text, /too big for a channel/);
        assert.match(sent[0].content.text, /64 MB/);
    } finally { fs.rmSync(big, { force: true }); }
});

test("a video of 64 MB or less is posted as a video", async () => {
    const fs = require("fs");
    const ok = sparseFile("clip.mp4", 63 * MB);
    try {
        const { sock, sent } = fakeSock();
        await sock.sendMessage(CH, { video: { url: ok }, mimetype: "video/mp4", caption: "Clip" });
        assert.equal(sent.length, 1);
        assert.ok(sent[0].content.video);
    } finally { fs.rmSync(ok, { force: true }); }
});

test("a real video above the limit is made smaller and posted as a video", async () => {
    const fs = require("fs");
    const os = require("os");
    const path = require("path");
    const { execFileSync } = require("child_process");
    const { shrinkVideo } = require("../utils/channelSock");
    const src = path.join(os.tmpdir(), `x3-shrink-${Date.now()}.mp4`);
    // 20 seconds of noisy video, about 6 MB
    execFileSync(require("../utils/ffmpegPath"), ["-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30", "-f", "lavfi", "-i", "sine=frequency=440",
        "-t", "20", "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "2500k", "-c:a", "aac", src], { stdio: "ignore" });
    let out = null;
    try {
        const target = 2 * MB;
        assert.ok(fs.statSync(src).size > target);
        out = await shrinkVideo({ url: src }, target);
        assert.ok(out, "a smaller file is produced");
        assert.ok(fs.statSync(out).size <= target);
        // a 2-hour film cannot fit: refused, not sent
        assert.equal(await shrinkVideo({ url: sparseFile("fake.mp4", 3 * MB) }, target), null);
    } finally { fs.rmSync(src, { force: true }); if (out) fs.rmSync(out, { force: true }); }
});

test("a song above 64 MB is refused in a channel", async () => {
    const fs = require("fs");
    const big = sparseFile("song.mp3", 65 * MB);
    try {
        const { sock, sent } = fakeSock();
        await sock.sendMessage(CH, { audio: { url: big }, mimetype: "audio/mpeg", ptt: false });
        assert.equal(sent.length, 1);
        assert.match(sent[0].content.text, /song limit in channels: 64 MB/);
    } finally { fs.rmSync(big, { force: true }); }
});

test("a film above 64 MB sent by .fullmovie is not posted as a broken update", async () => {
    const fs = require("fs");
    const bigDownload = require("../utils/bigDownload");
    const film = sparseFile("film.mp4", 1500 * MB);
    try {
        const { sock, sent } = fakeSock();
        await bigDownload.sendFile(sock, CH, film, { fileName: "film.mp4", mimetype: "video/mp4", caption: "Film", channelKind: "movie" });
        assert.equal(sent.length, 1);
        assert.equal(sent[0].content.video, undefined);
        assert.match(sent[0].content.text, /too big for a channel/);
    } finally { fs.rmSync(film, { force: true }); }
});

test("a template card sent via sendMessage becomes text and auto-taps its first button", async () => {
    const { sock, sent } = fakeSock();
    await sock.sendMessage(CH, {
        templateMessage: {
            hydratedTemplate: {
                hydratedTitleText: "TikTok Downloader",
                hydratedContentText: "Pick a format",
                hydratedFooterText: "Marco Malik",
                hydratedButtons: [
                    { hydratedButton: { displayText: "Video", quickReplyButton: { id: ".ttvideo_1_999" } } },
                    { hydratedButton: { displayText: "Open", urlButton: { url: "https://example.com/v" } } },
                ],
            },
        },
    });
    assert.equal(sent.length, 1);
    assert.match(sent[0].content.text, /TikTok Downloader/);
    assert.match(sent[0].content.text, /https:\/\/example\.com\/v/);
    assert.equal(sent[0].content.templateMessage, undefined);
    const tap = await sock.__waitForTap(CH, ".ttvideo_1_999", 10).catch(() => null);
    assert.equal(tap, null); // already tapped synchronously; waiter registered after misses it
});

test("waitForTap resolves when the channel wrapper auto-taps a button", async () => {
    const { sock } = fakeSock();
    const waiting = sock.__waitForTap(CH, ".dl_video_42", 5000);
    await sock.sendMessage(CH, { text: "Pick", buttons: [{ buttonId: ".dl_video_42", buttonText: { displayText: "Video" }, type: 1 }] });
    const tapMsg = await waiting;
    assert.ok(tapMsg);
    const params = tapMsg.message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson;
    assert.equal(JSON.parse(params).id, ".dl_video_42");
});

test("a relayed template message becomes text in a channel (never relayed raw)", async () => {
    const { sock, sent } = fakeSock();
    const waiting = sock.__waitForTap(CH, ".ttvideo_7_123", 5000);
    await sock.relayMessage(CH, {
        templateMessage: {
            hydratedTemplate: {
                hydratedContentText: "Choose quality",
                hydratedButtons: [
                    { hydratedButton: { displayText: "HD Video", quickReplyButton: { id: ".ttvideo_7_123" } } },
                ],
            },
        },
    });
    assert.match(sent[0].content.text, /Choose quality/);
    const tapMsg = await waiting;
    assert.ok(tapMsg);
});

test("a viewOnce-wrapped interactive relay becomes text + auto-tap", async () => {
    const { sock, sent } = fakeSock();
    const waiting = sock.__waitForTap(CH, ".song_1_2", 5000);
    await sock.relayMessage(CH, {
        viewOnceMessage: {
            message: {
                interactiveMessage: {
                    body: { text: "Audio or Video?" },
                    nativeFlowMessage: {
                        buttons: [
                            { name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: "Audio", id: ".song_1_2" }) },
                            { name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: "Video", id: ".video_1_2" }) },
                        ],
                    },
                },
            },
        },
    });
    assert.match(sent[0].content.text, /Audio or Video/);
    assert.ok(await waiting);
});

test("group-only APIs are harmless no-ops for channel ids but pass through for groups", async () => {
    const { sock, groupCalls } = fakeSock();
    const meta = await sock.groupMetadata(CH);
    assert.deepEqual(meta.participants, []);
    assert.equal(await sock.groupParticipantsUpdate(CH, ["1@s.whatsapp.net"], "remove"), null);
    assert.equal(groupCalls.length, 0); // raw socket never touched with a channel id
    await sock.groupMetadata(GRP);
    assert.equal(groupCalls.length, 1);
});

test("presence and readMessages never touch a channel", async () => {
    const { sock, groupCalls } = fakeSock();
    assert.equal(await sock.sendPresenceUpdate("composing", CH), null);
    await sock.readMessages([{ remoteJid: CH }, { remoteJid: GRP }]);
    assert.deepEqual(groupCalls, [["readMessages", 1]]);
});

test("Server 2 button UI posts text (with picture) into channels, never relays", async () => {
    const ui = require("../server-two/utils/ui");
    const sent = [];
    const fake = {
        user: { id: "923000000000:1@s.whatsapp.net" },
        waUploadToServer: async () => { throw new Error("must not upload for channels"); },
        relayMessage: async () => { throw new Error("must not relay for channels"); },
        sendMessage: async (jid, content, options) => { sent.push({ jid, content, options }); return { key: { id: "Y" } }; },
    };
    await ui.sendButtons(fake, CH, {
        title: "Downloader",
        body: "Pick a format",
        footer: "Marco Malik",
        image: Buffer.from("img"),
        buttons: [
            { type: "reply", text: "Audio", id: ".play2 song" },
            { type: "url", text: "Open", url: "https://example.com" },
        ],
    });
    assert.equal(sent.length, 1);
    assert.ok(sent[0].content.image);
    assert.match(sent[0].content.caption, /Pick a format/);
    assert.match(sent[0].content.caption, /https:\/\/example\.com/);
    assert.equal(sent[0].options.quoted, undefined);
});

test("Bot 2 (child copy) has the same channel engine and 2000 MB audio limits", () => {
    const b2 = require("../server-two/bot2/utils/channelSock");
    assert.equal(typeof b2.wrap, "function");
    assert.equal(b2.isChannel(CH), true);
    const af = require("../server-two/bot2/utils/audioFetch");
    assert.equal(af.MAX_SECONDS, 0);
    assert.equal(af.MAX_AUDIO_BYTES, 2000 * 1024 * 1024);
    assert.equal(typeof af.getAudioToFile, "function");
});
