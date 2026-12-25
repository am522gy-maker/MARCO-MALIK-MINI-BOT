"use strict";
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
// Everything that must survive a redeploy lives in DATA_DIR.
// On Railway: add a Volume mounted at /app/data and set DATA_DIR=/app/data
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));

for (const d of ["", "overrides", "backups", "logs", "userimg", "database"]) {
    try { fs.mkdirSync(path.join(DATA_DIR, d), { recursive: true }); } catch { /* read-only fs */ }
}

module.exports = { ROOT, DATA_DIR };
