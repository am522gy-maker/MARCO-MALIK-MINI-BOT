"use strict";

const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../panel/paths");

// Keep all runtime settings beside panel data so local runs and deployed runs
// use the same durable location. DATA_DIR can point to a mounted volume.
const DATA_PATH = path.join(DATA_DIR, "settings.json");

function load() {
    try {
        return fs.existsSync(DATA_PATH)
            ? JSON.parse(fs.readFileSync(DATA_PATH, "utf8"))
            : {};
    } catch {
        return {};
    }
}

function save(data) {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    const temp = `${DATA_PATH}.tmp-${process.pid}`;
    fs.writeFileSync(temp, JSON.stringify(data, null, 2));
    fs.renameSync(temp, DATA_PATH);
}

let state = load();

function get(key, fallback = undefined) {
    return key in state ? state[key] : fallback;
}

function set(key, value) {
    state[key] = value;
    save(state);
}

module.exports = { get, set };
