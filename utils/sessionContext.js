"use strict";

/*
 * Remembers WHICH connected WhatsApp number a command is running for.
 *
 * Every command runs inside run(phone, ...). Personal settings (bot name, owner
 * name, menu picture, font, timezone ...) are then saved and read for that
 * number only, so when one person renames their bot, nobody else's bot changes.
 */

const { AsyncLocalStorage } = require("async_hooks");

const storage = new AsyncLocalStorage();

const clean = value => String(value || "").split("@")[0].split(":")[0].replace(/\D/g, "");

function run(phone, fn) {
    const id = clean(phone);
    if (!id) return fn();
    return storage.run({ phone: id }, fn);
}

function currentPhone() {
    return storage.getStore()?.phone || "";
}

module.exports = { run, currentPhone, clean };
