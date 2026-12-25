"use strict";
// Deploy-time Telegram setup:
//  - token/owner come from env (Railway Variables or local .env), never from
//    committed code
//  - TELEGRAM_ENABLED=0 turns the pairing bot fully off
//  - a token file must never be committed (gitignore coverage)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

test("local .env token and owner are picked up by the Telegram module", () => {
    const tg = require("../dual/telegram");
    const s = tg.getStatus();
    assert.equal(s.enabled, true);
    assert.equal(s.configured, true);
    assert.equal(s.fromEnv, true);
    assert.equal(s.ownerFromEnv, true);
    assert.ok(s.ownerId.length >= 5);
    assert.match(s.tokenHint, /^\d{6,}/);
});

test("TELEGRAM_ENABLED=0 keeps the bot off even with a token present", () => {
    process.env.TELEGRAM_ENABLED = "0";
    delete require.cache[require.resolve("../dual/telegram")];
    try {
        const tg = require("../dual/telegram");
        assert.equal(tg.getStatus().enabled, false);
        tg.start({});
        assert.equal(tg.getStatus().running, false);
    } finally {
        delete process.env.TELEGRAM_ENABLED;
        delete require.cache[require.resolve("../dual/telegram")];
    }
});

test("token files and .env are git-ignored", () => {
    const gi = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
    assert.match(gi, /^\.env$/m);
    assert.match(gi, /telegram_token\.txt/);
    assert.match(gi, /cookies\.txt/);
});

test("no real Telegram token is committed in source files", () => {
    const files = [
        "dual/telegram.js",
        "server-two/index.js",
        "server-two/telegram-pairing.js",
        ".env.example",
        "RAILWAY_VARIABLES.md",
    ];
    for (const f of files) {
        const src = fs.readFileSync(path.join(ROOT, f), "utf8");
        assert.ok(!/\d{8,}:[A-Za-z0-9_-]{30,}/.test(src), f + " must not contain a real token");
    }
});
