"use strict";
// Button menus: a card never carries more than PAGE_ROWS commands, because WhatsApp
// shows "your version of WhatsApp doesn't support it" for oversized button lists.
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const ROOT = path.join(__dirname, "..");

const names = Array.from({ length: 95 }, (_, i) => `cmd${i + 1}`);

test("server 1: section list is split into pages of at most PAGE_ROWS", () => {
    const menu = require(path.join(ROOT, "commands", "menu.js"));
    assert.ok(menu.PAGE_ROWS <= 30);
    const first = menu.pageOf(names, 1);
    assert.strictEqual(first.pages, 4);
    assert.strictEqual(first.names.length, menu.PAGE_ROWS);
    const last = menu.pageOf(names, 4);
    assert.deepStrictEqual(last.names, names.slice(90));
    assert.strictEqual(menu.pageOf(names, 99).current, 4);
    assert.strictEqual(menu.pageOf(names, "x").current, 1);
});

test("server 2: category list is split into pages of at most PAGE_ROWS", () => {
    const menu = require(path.join(ROOT, "server-two", "commands", "menu.js"));
    assert.ok(menu.PAGE_ROWS <= 30);
    assert.strictEqual(menu.pageOf(names, 2).list[0], "cmd31");
    assert.strictEqual(menu.pageOf(names, 4).list.length, 5);
});
