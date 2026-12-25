"use strict";

/*
 * Keeps view-once photos, videos and voice notes that the bot downloaded the
 * moment they arrived, so .vv can still open them later.
 *
 * v3.2: copies are also saved on disk (DATA_DIR/viewonce), so they survive a
 * restart or redeploy. Kept for 48 hours, max 400 MB in total.
 */

const fs = require("fs");
const path = require("path");

const MAX_ENTRIES = 150;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;   // memory
const MAX_DISK_BYTES = 400 * 1024 * 1024;    // disk
const MAX_AGE_MS = 48 * 60 * 60 * 1000;

const CACHE = new Map();
let totalBytes = 0;

function diskDir() {
    try {
        const { DATA_DIR } = require("../panel/paths");
        const dir = path.join(DATA_DIR, "viewonce");
        fs.mkdirSync(dir, { recursive: true });
        return dir;
    } catch {
        return null;
    }
}

const safeId = id => String(id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);

function sizeOf(entry) {
    return entry?.buffer?.length || 0;
}

function drop(id) {
    const entry = CACHE.get(id);
    if (entry) {
        totalBytes -= sizeOf(entry);
        CACHE.delete(id);
    }
}

function trim() {
    const now = Date.now();
    for (const [id, entry] of CACHE) {
        if (now - entry.cachedAt > MAX_AGE_MS) drop(id);
    }
    while (CACHE.size > MAX_ENTRIES || totalBytes > MAX_TOTAL_BYTES) {
        const oldest = CACHE.keys().next().value;
        if (oldest === undefined) break;
        drop(oldest);
    }
}

function trimDisk() {
    const dir = diskDir();
    if (!dir) return;
    try {
        const now = Date.now();
        const files = fs.readdirSync(dir)
            .filter(f => f.endsWith(".bin"))
            .map(f => {
                const full = path.join(dir, f);
                const st = fs.statSync(full);
                return { full, size: st.size, at: st.mtimeMs };
            })
            .sort((a, b) => a.at - b.at);
        let total = files.reduce((n, f) => n + f.size, 0);
        for (const f of files) {
            if (now - f.at > MAX_AGE_MS || total > MAX_DISK_BYTES) {
                total -= f.size;
                fs.rmSync(f.full, { force: true });
                fs.rmSync(f.full.replace(/\.bin$/, ".json"), { force: true });
            }
        }
    } catch { /* ignore */ }
}

function saveToDisk(id, data) {
    const dir = diskDir();
    const name = safeId(id);
    if (!dir || !name) return;
    try {
        fs.writeFileSync(path.join(dir, `${name}.bin`), data.buffer);
        const node = data.node || {};
        fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({
            type: data.type,
            chat: data.chat,
            sender: data.sender,
            node: { caption: node.caption, mimetype: node.mimetype, seconds: node.seconds, ptt: node.ptt }
        }));
        trimDisk();
    } catch (e) {
        console.log("[VV-CACHE] disk save failed:", e.message);
    }
}

function loadFromDisk(id) {
    const dir = diskDir();
    const name = safeId(id);
    if (!dir || !name) return undefined;
    try {
        const bin = path.join(dir, `${name}.bin`);
        if (!fs.existsSync(bin)) return undefined;
        if (Date.now() - fs.statSync(bin).mtimeMs > MAX_AGE_MS) return undefined;
        const meta = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));
        return { ...meta, buffer: fs.readFileSync(bin), cachedAt: Date.now() };
    } catch {
        return undefined;
    }
}

function remember(id, data) {
    if (!id || !data?.buffer?.length) return;
    drop(id);
    CACHE.set(id, { ...data, cachedAt: Date.now() });
    totalBytes += sizeOf(data);
    trim();
    saveToDisk(id, data);
}

function get(id) {
    if (!id) return undefined;
    return CACHE.get(id) || loadFromDisk(id);
}

module.exports = { remember, get };
