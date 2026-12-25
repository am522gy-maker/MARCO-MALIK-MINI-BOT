"use strict";

const db = require("../database");

const VALID_MODES = ["public", "private", "group", "pm"];

function getMode() {
    const mode = db.getBotMode();

    return VALID_MODES.includes(mode) ? mode : "public";
}

function setMode(mode) {
    const normalized = String(mode || "").toLowerCase().trim();

    if (!VALID_MODES.includes(normalized)) {
        throw new Error(
            `Invalid bot mode. Choose: ${VALID_MODES.join(", ")}`
        );
    }

    return db.setBotMode(normalized);
}

function getModeLabel() {
    const labels = {
        public: "🌐 Public",
        private: "🔒 Private",
        group: "👥 Group Only",
        pm: "💬 PM Only"
    };

    return labels[getMode()];
}

module.exports = {
    getMode,
    setMode,
    getModeLabel,
    VALID_MODES
};
