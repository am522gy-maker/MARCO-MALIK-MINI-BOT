"use strict";
// Remembers the real newsletter JID (xxxx@newsletter) of the official channel.
const fs = require("fs");
const path = require("path");
const FILE = path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "channel.json");
function get() { try { return JSON.parse(fs.readFileSync(FILE, "utf8")).jid || ""; } catch { return ""; } }
function set(jid) {
    try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ jid, savedAt: Date.now() })); } catch { /* ignore */ }
    try { require("../config/index").newsletterJid = jid; } catch { /* ignore */ }
}
module.exports = { get, set };
