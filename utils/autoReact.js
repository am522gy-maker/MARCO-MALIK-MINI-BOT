"use strict";

const db = require("../database");
const config = require("../config/config");

function load() {
    return {
        enabled: Boolean(db.getBotSetting("autoReact")),
        mode: db.getBotSetting("autoReactMode") || "bot"
    };
}

function save(data = {}) {
    const enabled = Boolean(data.enabled);
    const mode = data.mode || "bot";

    db.updateBotSettings({
        autoReact: enabled,
        autoReactMode: mode
    });

    // Keep runtime configuration synchronized.
    config.autoReact = enabled;
    config.autoReactMode = mode;

    return load();
}

module.exports = {
    load,
    save
};
