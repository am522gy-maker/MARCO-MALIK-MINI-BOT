"use strict";
/**
 * SERVER 2 ENGINE MANAGER (MARCO MALIK MINI BOT — server-two folder)
 *
 * Runs every Server 2 WhatsApp session as its own child process (server-two/bot-core.js),
 * exactly like the old server-two launcher did, but controlled from ONE place:
 *   - the Server 1 website (pairing page, admin panel, settings page)
 *   - the Telegram pairing bot
 *
 * Layout (on the persistent volume):
 *   DATA_DIR/server-two/sessions/e1/<number>/auth_info_baileys   WhatsApp login of that number
 *   DATA_DIR/server-two/sessions/e1/<number>/data/settings.json  that number's Server 2 settings
 *   DATA_DIR/server-two/registry.json                            every number that asked for a code
 *   DATA_DIR/server-two/blocked.json                             blocked numbers
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { fork } = require("child_process");

const ROOT = path.join(__dirname, "..");
const S2_DIR = path.join(ROOT, "server-two");
const ENTRY = path.join(S2_DIR, "bot-core.js");
const DATA_DIR = require("../panel/paths").DATA_DIR;
const BASE = path.join(DATA_DIR, "server-two");
// ONE shared SESSIONS_DIR for the whole board; S2_SESSIONS_DIR is the old alias.
const SESSIONS = path.resolve(process.env.SESSIONS_DIR || process.env.S2_SESSIONS_DIR || path.join(BASE, "sessions"));
const REG_FILE = path.join(BASE, "registry.json");
const BLOCK_FILE = path.join(BASE, "blocked.json");

for (const d of [BASE, SESSIONS, path.join(SESSIONS, "e1"), path.join(SESSIONS, "qr")]) {
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
}

const CODE_TIMEOUT_MS = 60000;
const LINK_WAIT_MS = 4 * 60 * 1000;
const QR_LIFETIME_MS = 3 * 60 * 1000;
const MAX_MB = Number(process.env.BOT_MAX_MB) > 0 ? Number(process.env.BOT_MAX_MB) : (Number(process.env.S2_MAX_MB) > 0 ? Number(process.env.S2_MAX_MB) : 420);

const children = new Map();   // phone -> { child, phone, dir, startedAt, restarts, online, pairMode }
const pending = new Map();    // requestId -> { resolve, reject, timer, phone }
const qrs = new Map();        // id -> { state, qr, phone, child, dir, timer, waiter }
const restartTimers = new Map();

const clean = n => String(n || "").replace(/\D/g, "");
const log = (...a) => console.log("[S2]", ...a);
const safeJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

let registry = safeJson(REG_FILE, {});
let blocked = safeJson(BLOCK_FILE, {});
function saveRegistry() { try { fs.writeFileSync(REG_FILE, JSON.stringify(registry, null, 2)); } catch { /* ignore */ } }
function saveBlocked() { try { fs.writeFileSync(BLOCK_FILE, JSON.stringify(blocked, null, 2)); } catch { /* ignore */ } }

const sessionDir = phone => path.join(SESSIONS, "e1", clean(phone));
const credsOf = phone => path.join(sessionDir(phone), "auth_info_baileys", "creds.json");
const settingsFile = phone => path.join(sessionDir(phone), "data", "settings.json");

function isLinked(phone) {
    try { return !!JSON.parse(fs.readFileSync(credsOf(phone), "utf8")).registered; } catch { return false; }
}
const isRunning = phone => children.has(clean(phone));
const isOnline = phone => Boolean(children.get(clean(phone))?.online);
const isBlocked = phone => Boolean(blocked[clean(phone)]);
function setBlocked(phone, on, reason) {
    phone = clean(phone);
    if (on) blocked[phone] = { reason: String(reason || "Misuse").slice(0, 120), at: Date.now() };
    else delete blocked[phone];
    saveBlocked();
}
function forget(phone) { delete registry[clean(phone)]; saveRegistry(); }

function recordPair(phone, source, ip) {
    const now = Date.now();
    const r = registry[phone] || (registry[phone] = { firstSeen: now, requests: 0 });
    r.lastSeen = now; r.requests = (r.requests || 0) + 1; r.source = source || r.source || "web";
    if (ip) r.ipHash = crypto.createHash("sha256").update("ip:" + ip).digest("hex").slice(0, 16);
    saveRegistry();
}
function markLinked(phone) {
    const r = registry[phone] || (registry[phone] = { firstSeen: Date.now(), requests: 1 });
    r.lastSeen = Date.now();
    if (!r.linkedAt) r.linkedAt = Date.now();
    saveRegistry();
}

function pipe(child, tag) {
    if (child.stdout) child.stdout.on("data", b => {
        for (const line of String(b).split(/\r?\n/)) {
            if (!line.trim()) continue;
            if (/commandLoader\] Loaded command/i.test(line)) continue;
            console.log(`[S2 ${tag}] ${line.replace(/\u001b\[[0-9;]*m/g, "").slice(0, 1500)}`);
        }
    });
    if (child.stderr) child.stderr.on("data", b => {
        for (const line of String(b).split(/\r?\n/)) {
            if (!line.trim()) continue;
            console.log(`[S2 ${tag}] ${line.replace(/\u001b\[[0-9;]*m/g, "").slice(0, 1500)}`);
        }
    });
}

function childEnv(dir, extra = {}) {
    const env = { ...process.env, UV_THREADPOOL_SIZE: "16", SESSION_DIR: dir, DATA_DIR, S2_SERVER: "2", OWNER_NUMBER: extra.S2_PHONE || process.env.OWNER_NUMBER || "" };
    for (const k of ["PORT", "POTR", "RAILWAY_TCP_PROXY_PORT", "PAIR_NUMBER", "PAIR_REQUEST_ID", "PAIR_REQUEST", "HOST_API_URL", "BOT_KEY", "SESSION_ID", "BOT_SETTINGS_DATA", "SESSIONS_DIR", "DASHBOARD_PORT", "TELEGRAM_BOT_TOKEN", "TELEGRAM_OWNER_ID"]) delete env[k]; // main process owns the Telegram pairing bot
    // The website link shown by Server 2 messages = this website.
    try { env.WEBSITE_URL = require("../config/config").SITE_URL || env.WEBSITE_URL || ""; } catch { /* ignore */ }
    return { ...env, ...extra };
}

function spawn(phone, { pair = false, requestId = null, dir = null, qrSession = false } = {}) {
    phone = clean(phone);
    const key = dir || phone;
    if (children.has(key)) return children.get(key).child;
    if (!fs.existsSync(ENTRY)) throw new Error("Server 2 files are missing (server-two/bot-core.js).");
    const sdir = dir || sessionDir(phone);
    for (const d of [sdir, path.join(sdir, "auth_info_baileys"), path.join(sdir, "data"), path.join(sdir, "config")]) {
        fs.mkdirSync(d, { recursive: true });
    }
    const extra = { S2_PHONE: phone, OWNER_NUMBER: phone };
    if (pair) { extra.PAIR_NUMBER = phone; extra.PAIR_REQUEST_ID = requestId; extra.S2_ASK_WELCOME = "1"; }
    if (qrSession) extra.S2_QR_SESSION = "1";
    const child = fork(ENTRY, [], { cwd: S2_DIR, env: childEnv(sdir, extra), execArgv: ["--max-old-space-size=384"], stdio: ["ignore", "pipe", "pipe", "ipc"] });
    const rec = { child, phone, dir: sdir, startedAt: Date.now(), restarts: 0, online: false, pairMode: pair, removed: false };
    children.set(key, rec);
    pipe(child, phone ? `+${phone}` : path.basename(sdir));

    child.on("message", msg => handleIpc(key, rec, msg));
    child.on("error", e => log(`${key} process error: ${e.message}`));
    child.on("exit", code => {
        children.delete(key);
        log(`+${phone || "?"} process exited (code ${code})`);
        for (const [id, p] of pending) {
            if (p.key === key) { clearTimeout(p.timer); p.reject(new Error("Server 2 closed before the code was ready. Try again.")); pending.delete(id); }
        }
        for (const [id, q] of qrs) {
            if (q.key === key) { q.state = "failed"; clearTimeout(q.timer); if (q.waiter) { q.waiter.reject(new Error("QR session closed.")); q.waiter = null; } }
        }
        if (rec.removed || !phone || !isLinked(phone)) return;
        if (code === 42) { log(`+${phone} logged out of WhatsApp — pair again to use Server 2.`); return; }
        const fast = Date.now() - rec.startedAt < 20000;
        scheduleRestart(phone, fast ? 15000 : 4000);
    });
    return child;
}

function scheduleRestart(phone, delay) {
    phone = clean(phone);
    if (restartTimers.has(phone)) return;
    const t = setTimeout(() => {
        restartTimers.delete(phone);
        if (!children.has(phone) && isLinked(phone) && !isBlocked(phone)) {
            log(`Restarting Server 2 session +${phone}`);
            try { spawn(phone); } catch (e) { log("restart failed:", e.message); scheduleRestart(phone, 15000); }
        }
    }, delay);
    t.unref?.();
    restartTimers.set(phone, t);
}

function handleIpc(key, rec, msg) {
    if (!msg || typeof msg !== "object") return;
    const phone = rec.phone;
    if (/^(profile_name|profile_picture|status)_done$|^status$/.test(msg.type)) {
        try { require("./settingsBridge").settle(msg); } catch { /* ignore */ }
    }
    switch (msg.type) {
        case "pairing_code": {
            const p = pending.get(msg.requestId);
            if (p) { clearTimeout(p.timer); pending.delete(msg.requestId); p.resolve(msg.code); }
            break;
        }
        case "pairing_error": {
            const p = pending.get(msg.requestId);
            if (p) { clearTimeout(p.timer); pending.delete(msg.requestId); p.reject(new Error(String(msg.message || "Pairing failed").replace(/✅/g, ""))); }
            break;
        }
        case "qr": {
            for (const [, q] of qrs) if (q.key === key && q.state === "waiting") {
                q.qr = msg.qr;
                if (q.waiter) { clearTimeout(q.waiter.timer); q.waiter.resolve(msg.qr); q.waiter = null; }
            }
            break;
        }
        case "open":
        case "connected": {
            rec.online = true;
            if (msg.number) markLinked(clean(msg.number));
            try { require("../panel/logger").event({ server: 2, phone: phone || clean(msg.number), type: "connection", status: "open" }); } catch { /* ignore */ }
            break;
        }
        case "close": {
            rec.online = false;
            try { require("../panel/logger").event({ server: 2, phone, type: "connection", status: "close", error: msg.error || "" }); } catch { /* ignore */ }
            break;
        }
        case "first_open": {
            if (phone && !rec.pairMode) break;
            if (phone) welcomeLater(phone, true);
            break;
        }
        case "linked": {
            // QR flow: the number is known only after scanning.
            const number = clean(msg.number);
            for (const [id, q] of qrs) {
                if (q.key !== key) continue;
                q.state = "connected"; q.phone = number;
                clearTimeout(q.timer);
                rec.removed = true;
                try { q.child.kill(); } catch { /* ignore */ }
                const target = sessionDir(number);
                try { fs.rmSync(target, { recursive: true, force: true }); fs.renameSync(q.dir, target); } catch (e) { log("QR move failed:", e.message); }
                markLinked(number);
                log(`✅ QR link finished for +${number} on Server 2`);
                setTimeout(() => { try { spawn(number); } catch (e) { log("spawn after QR failed:", e.message); } welcomeLater(number, true); }, 1500);
                setTimeout(() => qrs.delete(id), 2 * 60 * 1000).unref?.();
            }
            break;
        }
        case "pair_other": {
            // .pair1 / .pair2 inside a Server 2 bot -> pairing code from the main process
            const reply = m => { if (rec.child && rec.child.connected) { try { rec.child.send(m); } catch { /* ignore */ } } };
            require("./pairHub").request(msg.server, msg.number)
                .then(code => reply({ type: "pair_other_done", requestId: msg.requestId, ok: true, code }))
                .catch(e => reply({ type: "pair_other_done", requestId: msg.requestId, ok: false, error: String(e && e.message || e).replace(/✅/g, "").trim() }));
            break;
        }
        case "cmd_log": {
            try { require("../panel/logger").event({ server: 2, phone, type: "command", cmd: msg.cmd, from: msg.from, group: Boolean(msg.group), status: msg.status || "ok", ms: msg.ms, error: msg.error }); } catch { /* ignore */ }
            break;
        }
        default: break;
    }
}

function pair(phone, { source = "web", ip = "" } = {}) {
    phone = clean(phone);
    if (phone.length < 8 || phone.length > 15) return Promise.reject(new Error("Invalid number. Use the country code, digits only. Example: 923001234567"));
    if (isBlocked(phone)) return Promise.reject(new Error("This number has been blocked by the administrator."));
    recordPair(phone, source, ip);
    if (!fs.existsSync(ENTRY)) return Promise.reject(new Error("Server 2 files are missing."));
    if (isLinked(phone)) {
        if (!children.has(phone)) { try { spawn(phone); } catch { /* ignore */ } }
        return Promise.reject(new Error(`This number is already linked to Server 2 ✅ It is starting now.`));
    }
    // supersede any half-finished attempt for this number
    const old = children.get(phone);
    if (old) {
        old.removed = true;
        // Remove the record before spawn(). Otherwise spawn() returns the old
        // child, which still reports the previous requestId and leaves the
        // second website click waiting forever for a code.
        children.delete(phone);
        try { old.child.kill(); } catch { /* ignore */ }
    }
    for (const [id, p] of pending) if (p.key === phone) { clearTimeout(p.timer); pending.delete(id); p.reject(new Error("Superseded by a new pairing request")); }
    try { fs.rmSync(sessionDir(phone), { recursive: true, force: true }); } catch { /* ignore */ }

    const requestId = Date.now() + "-" + crypto.randomBytes(3).toString("hex");
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            pending.delete(requestId);
            const rec = children.get(phone);
            if (rec && !isLinked(phone)) {
                rec.removed = true;
                children.delete(phone);
                try { rec.child.kill(); } catch { /* ignore */ }
            }
            try { fs.rmSync(sessionDir(phone), { recursive: true, force: true }); } catch { /* ignore */ }
            reject(new Error("Timed out waiting for the Server 2 code. Try again."));
        }, CODE_TIMEOUT_MS);
        pending.set(requestId, { resolve, reject, timer, key: phone });
        try {
            spawn(phone, { pair: true, requestId });
            watchLink(phone);
        } catch (e) { clearTimeout(timer); pending.delete(requestId); reject(e); }
    });
}

/** After a code was requested: wait for the link, then send the welcome + shared settings code. */
function watchLink(phone) {
    const started = Date.now();
    const t = setInterval(() => {
        if (isLinked(phone)) {
            clearInterval(t);
            markLinked(phone);
            log(`✅ +${phone} linked to Server 2`);
        } else if (Date.now() - started > LINK_WAIT_MS) {
            clearInterval(t);
        }
    }, 3000);
    t.unref?.();
}

function welcomeLater(phone, fresh) {
    setTimeout(() => {
        let code = null;
        try { code = require("../panel/store").issueUserCode(phone); } catch (e) { log("panel code failed:", e.message); }
        let site = "";
        try { site = require("../config/config").SITE_URL || ""; } catch { /* ignore */ }
        sendToChild(phone, { type: "welcome", code, site, fresh: Boolean(fresh) });
    }, 9000);
}

function startQr() {
    const id = "qr2_" + crypto.randomBytes(8).toString("hex");
    const dir = path.join(SESSIONS, "qr", id);
    fs.mkdirSync(dir, { recursive: true });
    return new Promise((resolve, reject) => {
        const q = { key: dir, state: "waiting", qr: null, phone: null, child: null, dir, waiter: null, timer: null };
        q.timer = setTimeout(() => {
            if (q.state === "waiting" || q.state === "scanned") {
                q.state = "expired";
                const rec = children.get(dir);
                if (rec) { rec.removed = true; try { rec.child.kill(); } catch { /* ignore */ } }
                try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
            }
        }, QR_LIFETIME_MS);
        q.waiter = { resolve, reject, timer: setTimeout(() => { q.waiter = null; reject(new Error("Timed out waiting for WhatsApp. Try again.")); }, 45000) };
        qrs.set(id, q);
        try {
            q.child = spawn("", { dir, qrSession: true });
        } catch (e) {
            clearTimeout(q.timer);
            qrs.delete(id);
            reject(e);
        }
    }).then(qr => ({ id, qr }));
}

function qrStatus(id) {
    const q = qrs.get(String(id || ""));
    if (!q) return { state: "expired", qr: null, phone: null };
    return { state: q.state, qr: q.state === "waiting" ? q.qr : null, phone: q.phone ? q.phone.slice(0, 4) + "****" + q.phone.slice(-2) : null };
}

function sendToChild(phone, msg) {
    const rec = children.get(clean(phone));
    if (rec && rec.child && rec.child.connected) {
        try { rec.child.send(msg); return true; } catch { /* ignore */ }
    }
    return false;
}

function sendToAll(msg) {
    let n = 0;
    for (const [, rec] of children) {
        if (rec.child && rec.child.connected && !rec.pairMode) { try { rec.child.send(msg); n++; } catch { /* ignore */ } }
    }
    return n;
}

async function remove(phone, { logout = true } = {}) {
    phone = clean(phone);
    const rec = children.get(phone);
    if (rec) {
        rec.removed = true;
        if (logout && rec.child && rec.child.connected && rec.online) {
            try {
                await new Promise(resolve => {
                    const t = setTimeout(resolve, 6000);
                    rec.child.once("exit", () => { clearTimeout(t); resolve(); });
                    rec.child.send({ type: "logout" });
                });
            } catch { /* ignore */ }
        }
        try { rec.child.kill(); } catch { /* ignore */ }
    }
    const t = restartTimers.get(phone);
    if (t) { clearTimeout(t); restartTimers.delete(phone); }
    try { fs.rmSync(sessionDir(phone), { recursive: true, force: true }); } catch { /* ignore */ }
    delete registry[phone]; saveRegistry();
}

function list() {
    const out = new Map();
    for (const r of Object.values(registry)) out.set(r && r.number ? r.number : "", null);
    const base = path.join(SESSIONS, "e1");
    let names = [];
    try { names = fs.readdirSync(base); } catch { /* ignore */ }
    const rows = [];
    for (const n of names) {
        if (!/^\d{6,16}$/.test(n)) continue;
        const r = registry[n] || {};
        rows.push({ number: n, linked: isLinked(n), running: isRunning(n), online: isOnline(n), blocked: isBlocked(n), source: r.source || "", firstSeen: r.firstSeen || null, lastSeen: r.lastSeen || null, linkedAt: r.linkedAt || null, requests: r.requests || 0 });
    }
    for (const [n, r] of Object.entries(registry)) {
        if (!/^\d{6,16}$/.test(n) || names.includes(n)) continue;
        rows.push({ number: n, linked: false, running: false, online: false, blocked: isBlocked(n), source: r.source || "", firstSeen: r.firstSeen || null, lastSeen: r.lastSeen || null, linkedAt: r.linkedAt || null, requests: r.requests || 0 });
    }
    rows.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    return rows;
}

function linkedNumbers() {
    const base = path.join(SESSIONS, "e1");
    let names = [];
    try { names = fs.readdirSync(base); } catch { /* ignore */ }
    return names.filter(n => /^\d{6,16}$/.test(n) && isLinked(n) && !isBlocked(n));
}

function autoStartAll() {
    const list = linkedNumbers();
    list.forEach((n, i) => setTimeout(() => {
        if (children.has(n)) return;
        try { spawn(n); log(`restoring +${n}`); } catch (e) { log("restore failed:", n, e.message); }
    }, 2500 + i * 2500));
    if (list.length) log(`restoring ${list.length} linked Server 2 session(s)...`);
}

function rssMB(pid) {
    try {
        const m = fs.readFileSync("/proc/" + pid + "/status", "utf8").match(/VmRSS:\s+(\d+)\s+kB/);
        return m ? Math.round(Number(m[1]) / 1024) : 0;
    } catch { return 0; }
}
setInterval(() => {
    for (const [, rec] of children) {
        if (!rec.child || !rec.child.pid) continue;
        const mb = rssMB(rec.child.pid);
        if (mb && mb > MAX_MB) {
            log(`+${rec.phone} uses ${mb} MB (limit ${MAX_MB} MB) — restarting it cleanly`);
            rec.removed = true;
            try { rec.child.kill("SIGTERM"); } catch { /* ignore */ }
            setTimeout(() => { if (rec.phone && !children.has(rec.phone) && isLinked(rec.phone)) scheduleRestart(rec.phone, 3000); }, 9000).unref?.();
        }
    }
}, 60000).unref?.();

process.on("exit", () => { for (const [, rec] of children) { try { rec.child.kill(); } catch { /* ignore */ } } });
process.on("SIGTERM", () => { for (const [, rec] of children) { try { rec.child.kill("SIGTERM"); } catch { /* ignore */ } } });

module.exports = {
    BASE, SESSIONS, sessionDir, settingsFile, credsOf,
    isLinked, isRunning, isOnline, isBlocked, setBlocked, forget, list, linkedNumbers,
    pair, startQr, qrStatus, spawn, remove, autoStartAll, sendToChild, sendToAll, markLinked,
    count: () => children.size
};
