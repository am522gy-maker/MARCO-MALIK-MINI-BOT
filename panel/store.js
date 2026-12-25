"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DATA_DIR } = require("./paths");

const USERS = path.join(DATA_DIR, "panel-users.json");
const SECRET_FILE = path.join(DATA_DIR, ".panel-secret");

function load() { try { return JSON.parse(fs.readFileSync(USERS, "utf8")); } catch { return {}; } }
function save(d) { fs.writeFileSync(USERS, JSON.stringify(d, null, 2)); }

const SECRET = (() => {
    if (process.env.PANEL_SECRET) return process.env.PANEL_SECRET;
    try { return fs.readFileSync(SECRET_FILE, "utf8"); } catch { /* create */ }
    const s = crypto.randomBytes(32).toString("hex");
    try { fs.writeFileSync(SECRET_FILE, s); } catch { /* ignore */ }
    return s;
})();

const hash = (code, salt) => crypto.scryptSync(String(code), salt, 32).toString("hex");

function makeCode() {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let c = "";
    for (const b of crypto.randomBytes(8)) c += abc[b % abc.length];
    return `${c.slice(0, 4)}-${c.slice(4)}`;
}

// Fresh login code for a connected number (sent in the WhatsApp welcome message)
function issueUserCode(phone) {
    phone = String(phone).replace(/\D/g, "");
    const code = makeCode();
    const salt = crypto.randomBytes(8).toString("hex");
    const db = load();
    db[phone] = { salt, hash: hash(code, salt), createdAt: Date.now() };
    save(db);
    return code;
}

function verifyUser(phone, code) {
    phone = String(phone).replace(/\D/g, "");
    const u = load()[phone];
    if (!u) return false;
    const a = Buffer.from(hash(String(code).trim().toUpperCase(), u.salt), "hex");
    const b = Buffer.from(u.hash, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function safeEq(a, b) {
    const x = crypto.createHash("sha256").update(String(a)).digest();
    const y = crypto.createHash("sha256").update(String(b)).digest();
    return crypto.timingSafeEqual(x, y);
}

function adminConfigured() {
    return Boolean(String(process.env.ADMIN_EMAIL || "").trim() && process.env.ADMIN_PASSWORD);
}

function verifyAdmin(email, password) {
    if (!adminConfigured()) return false;
    const E = String(process.env.ADMIN_EMAIL).trim().toLowerCase();
    const P = String(process.env.ADMIN_PASSWORD);
    return safeEq(String(email).trim().toLowerCase(), E) && safeEq(password, P);
}

function sign(role, id, ttlMs = 7 * 864e5) {
    const body = `${role}.${id}.${Date.now() + ttlMs}`;
    const sig = crypto.createHmac("sha256", SECRET).update(body).digest("hex");
    return Buffer.from(`${body}.${sig}`).toString("base64url");
}

function parse(token) {
    try {
        const raw = Buffer.from(String(token), "base64url").toString();
        const i = raw.lastIndexOf(".");
        const body = raw.slice(0, i), sig = raw.slice(i + 1);
        const good = crypto.createHmac("sha256", SECRET).update(body).digest("hex");
        if (!safeEq(sig, good)) return null;
        const [role, id, exp] = body.split(".");
        if (Date.now() > Number(exp)) return null;
        return { role, id };
    } catch { return null; }
}

const hits = new Map();
function limited(key, max = 8, windowMs = 10 * 60 * 1000) {
    const now = Date.now();
    const list = (hits.get(key) || []).filter(t => now - t < windowMs);
    list.push(now);
    hits.set(key, list);
    return list.length > max;
}

module.exports = { issueUserCode, verifyUser, adminConfigured, verifyAdmin, sign, parse, limited, load };
