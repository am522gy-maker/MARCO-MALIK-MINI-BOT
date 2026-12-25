"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { getDownloadLimits, YTDLP_TIMEOUT_MS } = require("../utils/downloadLimits");

test("defaults allow video downloads up to the 2 GB WhatsApp file ceiling", () => {
    const limits = getDownloadLimits({});
    assert.equal(limits.videoMb, 2000);
    assert.equal(limits.videoBytes, 2000 * 1024 ** 2);
    assert.equal(limits.whatsappMb, 2000);
    assert.equal(limits.whatsappBytes, 2000 * 1024 ** 2);
});

test("video cap never exceeds the WhatsApp sending cap", () => {
    const limits = getDownloadLimits({ MAX_UPLOAD_MB: "900", MAX_VIDEO_MB: "1800" });
    assert.equal(limits.videoMb, 900);
});

test("limits reject invalid values and stay within the hard service ceilings", () => {
    const limits = getDownloadLimits({ MAX_UPLOAD_MB: "-5", MAX_VIDEO_MB: "NaN", MOVIE_MAX_MB: "5000" });
    assert.equal(limits.whatsappMb, 2000);
    assert.equal(limits.videoMb, 2000);
});

test("long media gets an eight-hour downloader timeout rather than a 20-minute duration cap", () => {
    assert.equal(YTDLP_TIMEOUT_MS, 8 * 60 * 60 * 1000);
});

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const big = require("../utils/bigDownload");

test("streamed downloads stop at their per-request byte limit", async () => {
    const server = http.createServer((_req, res) => {
        res.writeHead(200, { "Content-Length": "11", "Content-Type": "application/octet-stream" });
        res.end("hello world");
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    try {
        await assert.rejects(
            big.streamToFile(`http://127.0.0.1:${port}/sample`, { maxBytes: 10, minBytes: 0, tag: "limit-test" }),
            /download allows up to|download limit/
        );
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

test("sendFile rejects files above the WhatsApp ceiling without sending them", async () => {
    const file = path.join(os.tmpdir(), `3x-limit-test-${process.pid}.bin`);
    fs.writeFileSync(file, Buffer.alloc(1));
    fs.truncateSync(file, getDownloadLimits({}).whatsappBytes + 1);
    let sent = false;
    try {
        await assert.rejects(big.sendFile({ sendMessage: async () => { sent = true; } }, "chat", file), /WhatsApp can send files up to/);
        assert.equal(sent, false);
    } finally {
        fs.rmSync(file, { force: true });
    }
});
