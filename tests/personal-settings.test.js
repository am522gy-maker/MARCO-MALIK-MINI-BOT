"use strict";

// Rule: when one connected number changes its bot name / owner name / menu
// settings, only that number changes. Everyone else keeps their own.
// Run with:  npm test

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "3x-test-"));

const ctx = require("../utils/sessionContext");
const db = require("../database");
const config = require("../config");

test("bot name set by one number does not change another number", () => {
    ctx.run("923001111111", () => { config.botName = "ALI BOT"; });
    ctx.run("923002222222", () => { config.botName = "SARA BOT"; });

    ctx.run("923001111111", () => assert.strictEqual(config.botName, "ALI BOT"));
    ctx.run("923002222222", () => assert.strictEqual(config.botName, "SARA BOT"));
    ctx.run("923003333333", () => assert.notStrictEqual(config.botName, "ALI BOT"));
    ctx.run("923003333333", () => assert.notStrictEqual(config.botName, "SARA BOT"));
});

test("owner name is personal too", () => {
    ctx.run("923001111111", () => { config.ownerName = "Ali"; });
    ctx.run("923002222222", () => assert.notStrictEqual(config.ownerName, "Ali"));
    ctx.run("923001111111", () => assert.strictEqual(config.ownerName, "Ali"));
});

test("personal database settings (font, menu picture) stay with their number", () => {
    ctx.run("923001111111", () => db.setBotSetting("fontStyle", "gothic"));
    ctx.run("923001111111", () => db.setBotSetting("menuImageCustom", true));

    ctx.run("923001111111", () => assert.strictEqual(db.getBotSetting("fontStyle"), "gothic"));
    ctx.run("923002222222", () => assert.strictEqual(db.getBotSetting("fontStyle"), "normal"));
    ctx.run("923002222222", () => assert.strictEqual(db.getBotSetting("menuImageCustom"), false));
});

test("shared (non-personal) settings still work globally", () => {
    db.setBotSetting("antibug", true);
    ctx.run("923002222222", () => assert.strictEqual(db.getBotSetting("antibug"), true));
});
