"use strict";

const db = require("../database");

const MANAGED_KEYS = [
    "prefix",
    "botName",
    "timezone",
    "menuStyle",
    "fontStyle"
];

const DEFAULTS = {
    prefix: ".",
    botName: "3X LEGENDS MINI BOT",
    timezone: "Africa/Nairobi",
    menuStyle: "1",
    fontStyle: "normal"
};

function get(key) {
    if (!key) return undefined;

    const value = db.getBotSetting(key);

    return value === undefined || value === null
        ? DEFAULTS[key]
        : value;
}

function set(key, value) {
    if (!key) {
        throw new Error("A settings key is required.");
    }

    return db.setBotSetting(key, value);
}

function load() {
    const all = db.getAllBotSettings() || {};
    const result = {};

    for (const key of MANAGED_KEYS) {
        result[key] = all[key] !== undefined && all[key] !== null
            ? all[key]
            : DEFAULTS[key];
    }

    return result;
}

function save(data = {}) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new TypeError("Settings must be an object.");
    }

    const allowed = {};

    for (const key of MANAGED_KEYS) {
        if (Object.prototype.hasOwnProperty.call(data, key)) {
            allowed[key] = data[key];
        }
    }

    return db.updateBotSettings(allowed);
}

function applyToConfig(config) {
    if (!config || typeof config !== "object") {
        throw new TypeError("A configuration object is required.");
    }

    const all = db.getAllBotSettings() || {};

    for (const key of MANAGED_KEYS) {
        if (
            all[key] !== undefined &&
            all[key] !== null &&
            Object.prototype.hasOwnProperty.call(config, key)
        ) {
            config[key] = all[key];
        }
    }

    return config;
}

module.exports = {
    get,
    set,
    load,
    save,
    applyToConfig,
    DEFAULTS,
    MANAGED_KEYS
};
