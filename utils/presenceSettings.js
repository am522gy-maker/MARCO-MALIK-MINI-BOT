"use strict";

const db = require("../database");

const KEY = "presenceMode";
const VALID_MODES = ["off", "typing", "recording", "recordtype"];

function load() {
    return {
        mode: getMode()
    };
}

function save(data = {}) {
    setMode(data.mode || "off");
}

function getMode() {
    const mode = db.getBotSetting(KEY) || "off";

    return VALID_MODES.includes(mode) ? mode : "off";
}

function setMode(mode) {
    if (!VALID_MODES.includes(mode)) {
        throw new Error(
            `Invalid presence mode: ${mode}. Valid modes: ${VALID_MODES.join(", ")}`
        );
    }

    db.setBotSetting(KEY, mode);
    return mode;
}

module.exports = {
    load,
    save,
    getMode,
    setMode,
    VALID_MODES
};
