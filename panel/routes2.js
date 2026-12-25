"use strict";
/**
 * Shared website APIs for BOTH servers.
 *  - public : Server 2 pairing (code + QR), status of Server 1 / Server 2
 *  - admin  : Server 2 overview, files, reload, restart, remove, block, Telegram
 *  - user   : Server 2 settings (same settings code as Server 1)
 * Server 1 keeps its original routes in panel/routes.js.
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const store = require("./store");
const files2 = require("./files2");
const logger = require("./logger");
const s2 = require("../dual/server2Manager");
const bridge = require("../dual/settingsBridge");
const telegram = require("../dual/telegram");
const { ROOT } = require("./paths");

const COOKIE = "x3token";
const cookieOf = req => Object.fromEntries(String(req.headers.cookie || "").split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf("="); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
const sess = req => store.parse(cookieOf(req)[COOKIE] || (req.headers.authorization || "").replace(/^Bearer /, ""));
const ip = req => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
const clean = n => String(n || "").replace(/\D/g, "");
const mask = n => (n ? n.slice(0, 4) + "****" + n.slice(-2) : "");

function server1Sessions(sockets) {
    const out = [];
    for (const [k, s] of sockets) {
        if (!k.startsWith("user_")) continue;
        out.push({ phone: k.slice(5), online: Boolean(s && s.user), linked: Boolean(s) });
    }
    return out.sort((a, b) => Number(b.online) - Number(a.online));
}

function statusJson(ctx) {
    const s1 = server1Sessions(ctx.sockets);
    const s2l = s2.list();
    return {
        server1: { count: s1.length, online: s1.filter(s => s.online).length, sessions: s1.map(s => ({ ...s, phone: mask(s.phone) })) },
        server2: { count: s2l.filter(r => r.linked).length, online: s2l.filter(r => r.online).length, sessions: s2l.filter(r => r.linked).map(r => ({ ...r, number: mask(r.number) })) }
    };
}

/** Is `phone` connected on server 1 or 2? (used by login + Telegram) */
function linked(server, phone) {
    phone = clean(phone);
    if (Number(server) === 2) return s2.isLinked(phone) && !s2.isBlocked(phone);
    if (mountCtx && mountCtx.sockets) {
        const s = mountCtx.sockets.get(`user_${phone}`);
        return Boolean(s && s.user);
    }
    return false;
}

async function statusText() {
    const ctx = mountCtx || { sockets: new Map() };
    const s1 = server1Sessions(ctx.sockets);
    const s2l = s2.list().filter(r => r.linked);
    const lines = ["<b>📊 CONNECTED NUMBERS</b>", ""];
    lines.push(`🔷 <b>Server 1</b> (3X LEGENDS): ${s1.length} number(s), ${s1.filter(s => s.online).length} online`);
    for (const s of s1.slice(0, 15)) lines.push(`   • +${s.phone} ${s.online ? "🟢" : "🟡"}`);
    lines.push("");
    lines.push(`🟣 <b>Server 2</b> (MARCO MALIK): ${s2l.length} number(s), ${s2l.filter(r => r.online).length} online`);
    for (const r of s2l.slice(0, 15)) lines.push(`   • +${r.number} ${r.online ? "🟢" : "🟡"}${r.blocked ? " ⛔" : ""}`);
    lines.push("");
    lines.push(`🖥 RAM: ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
    const tg = telegram.getStatus();
    lines.push(`✈️ Telegram bot: ${tg.configured ? (tg.running ? `running${tg.username ? " @" + tg.username : ""}` : "stopped") : "no token"}`);
    return lines.join("\n");
}

let mountCtx = null;

function mount(app, express, ctx) {
    mountCtx = ctx;
    const admin = (req, res, next) => { const s = sess(req); if (s && s.role === "admin") return next(); res.status(401).json({ error: "Admin login required" }); };
    const user = (req, res, next) => {
        const s = sess(req);
        if (!s || s.role !== "user") return res.status(401).json({ error: "Login required" });
        req.phone = s.id;
        if (!linked(1, s.id) && !linked(2, s.id)) return res.status(403).json({ error: "This number is no longer connected to the bot." });
        next();
    };

    // ---------------- public ----------------
    app.get("/api/status", (req, res) => {
        res.set("Cache-Control", "no-store");
        const j = statusJson(ctx);
        if (req.query.phone) {
            const p = clean(req.query.phone);
            return res.json({ phone: mask(p), server1: Boolean(ctx.sockets.get(`user_${p}`)?.user), server2: s2.isLinked(p) && !s2.isBlocked(p), blocked: s2.isBlocked(p) });
        }
        res.json(j);
    });

    app.post("/pair2", async (req, res) => {
        res.set("Cache-Control", "no-store");
        const phone = clean((req.body || {}).phone);
        if (phone.length < 10 || phone.length > 15) return res.status(400).json({ error: "Invalid phone number. Use the full number with country code, digits only." });
        if (store.limited("pair2:" + ip(req), 10, 10 * 60 * 1000)) return res.status(429).json({ error: "Too many pairing requests. Wait a few minutes." });
        try {
            const code = await s2.pair(phone, { source: "web", ip: ip(req) });
            res.json({ success: true, server: 2, code });
        } catch (e) {
            const already = /already linked/i.test(e.message);
            res.status(already ? 409 : 400).json({ error: e.message, already });
        }
    });

    app.post("/pair2/qr", async (req, res) => {
        res.set("Cache-Control", "no-store");
        if (store.limited("qr2:" + ip(req), 15, 10 * 60 * 1000)) return res.status(429).json({ error: "Too many QR requests right now. Try again in a minute." });
        try {
            const { id, qr } = await s2.startQr();
            res.json({ success: true, server: 2, id, qr });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    app.get("/pair2/qr/:id", (req, res) => {
        res.set("Cache-Control", "no-store");
        const st = s2.qrStatus(req.params.id);
        if (st.state === "expired") return res.status(404).json({ state: "expired", error: "QR session not found or expired." });
        res.json(st);
    });

    // ---------------- admin ----------------
    app.get("/api/admin/servers", admin, (_q, res) => {
        const s1 = server1Sessions(ctx.sockets);
        res.json({
            server1: { name: "3X LEGENDS MINI BOT", sessions: s1, online: s1.filter(s => s.online).length, commands: new Set(ctx.commands.values()).size },
            server2: { name: "MARCO MALIK MINI BOT", sessions: s2.list(), linked: s2.list().filter(r => r.linked).length, online: s2.list().filter(r => r.online).length, running: s2.count() },
            telegram: telegram.getStatus(),
            uptime: process.uptime(),
            ramMB: Math.round(process.memoryUsage().rss / 1048576),
            totalMB: Math.round(os.totalmem() / 1048576)
        });
    });
    app.get("/api/admin/s2/overview", admin, (_q, res) => {
        res.json({ sessions: s2.list(), running: s2.count(), uptime: process.uptime(), ramMB: Math.round(process.memoryUsage().rss / 1048576), dataDir: path.dirname(s2.SESSIONS) });
    });
    app.get("/api/admin/s2/logs", admin, (req, res) => {
        const evs = logger.recentEvents({ n: 600, onlyIssues: req.query.issues === "1" }).filter(e => e.server === 2 || (req.query.phone && clean(req.query.phone) === e.phone));
        res.json({ events: evs.slice(-300), lines: logger.recentLines(300).filter(l => /\[S2\]|server-2|server-two/.test(l)).slice(-200) });
    });

    app.get("/api/admin/s2/files", admin, (_q, res) => res.json({ files: files2.tree() }));
    app.get("/api/admin/s2/file", admin, (req, res) => { try { res.json({ path: req.query.path, content: files2.read(req.query.path) }); } catch (e) { res.status(400).json({ error: e.message }); } });
    app.post("/api/admin/s2/file", admin, (req, res) => {
        try {
            const { path: p, content, base64, force } = req.body || {};
            const buf = base64 ? Buffer.from(String(base64), "base64") : Buffer.from(String(content ?? ""), "utf8");
            res.json({ ok: true, ...files2.write(p, buf, { force: Boolean(force) }) });
        } catch (e) { res.status(400).json({ error: e.message, syntax: Boolean(e.syntax) }); }
    });
    app.delete("/api/admin/s2/file", admin, (req, res) => { try { files2.remove(req.query.path); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); } });

    // Validate -> clear require cache -> every running Server 2 session reloads its commands.
    app.post("/api/admin/s2/reload", admin, (_q, res) => {
        try {
            files2.clearCache();
            const n = s2.sendToAll({ type: "reload_commands" });
            res.json({ ok: true, notified: n });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
    // Restart every Server 2 bot process (WhatsApp sessions stay linked), or one number.
    app.post("/api/admin/s2/restart", admin, (req, res) => {
        const phone = clean((req.body || {}).phone);
        if (phone) return res.json({ ok: true, restarting: true, notified: s2.sendToChild(phone, { type: "restart" }) ? 1 : 0 });
        res.json({ ok: true, restarting: true, notified: s2.sendToAll({ type: "restart" }) });
    });
    app.post("/api/admin/s2/remove", admin, async (req, res) => {
        try {
            const phone = clean((req.body || {}).phone);
            if (!phone) throw new Error("Phone required");
            await s2.remove(phone, { logout: (req.body || {}).logout !== false });
            res.json({ ok: true });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.post("/api/admin/s2/block", admin, (req, res) => {
        try {
            const b = req.body || {}, phone = clean(b.phone);
            if (!phone) throw new Error("Phone required");
            s2.setBlocked(phone, Boolean(b.on), String(b.reason || "").slice(0, 120));
            res.json({ ok: true });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.post("/api/admin/s2/forget", admin, (req, res) => {
        try { const phone = clean((req.body || {}).phone); s2.forget(phone); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
    });

    // Telegram bot (pairing for Server 1 + Server 2)
    app.get("/api/admin/telegram", admin, (_q, res) => res.json(telegram.getStatus()));
    app.post("/api/admin/telegram", admin, (req, res) => {
        try {
            const b = req.body || {};
            if (b.token !== undefined && b.token !== "" && !/^\d{6,}:[\w-]{20,}$/.test(String(b.token).trim())) throw new Error("That does not look like a Telegram bot token (123456789:AA...).");
            if (b.ownerId !== undefined && b.ownerId !== "" && !/^\d{5,15}$/.test(String(b.ownerId).replace(/\D/g, ""))) throw new Error("Owner ID must be a numeric Telegram user id (send /id to the bot).");
            res.json(telegram.setConfig({ token: b.token === "" ? null : b.token, ownerId: b.ownerId === "" ? null : b.ownerId }));
        } catch (e) { res.status(400).json({ error: e.message }); }
    });

    // ---------------- user (Server 2 numbers) ----------------
    app.get("/api/user/servers", user, (req, res) => {
        res.json({
            phone: req.phone,
            server1: { linked: Boolean(ctx.sockets.get(`user_${req.phone}`)), online: Boolean(ctx.sockets.get(`user_${req.phone}`)?.user) },
            server2: { linked: s2.isLinked(req.phone), online: s2.isOnline(req.phone), blocked: s2.isBlocked(req.phone) }
        });
    });
    app.get("/api/user/s2/me", user, (req, res) => {
        if (!s2.isLinked(req.phone)) return res.status(403).json({ error: "This number is not connected to Server 2." });
        const out = bridge.me(req.phone);
        out.labels = bridge.TOGGLES2;
        out.defaults = bridge.DEFAULTS2;
        res.json(out);
    });
    app.post("/api/user/s2/settings", user, async (req, res) => {
        if (!s2.isLinked(req.phone)) return res.status(403).json({ error: "This number is not connected to Server 2." });
        try {
            const warning = await bridge.apply(req.phone, req.body || {});
            res.json({ ok: true, ...(warning ? { warning } : {}) });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.post("/api/user/s2/menu-image", user, async (req, res) => {
        try {
            const b = String((req.body || {}).base64 || "").replace(/^data:[^,]+,/, "");
            const buf = Buffer.from(b, "base64");
            if (buf.length < 100 || buf.length > 6 * 1024 * 1024) throw new Error("Image must be under 6 MB");
            const r = await bridge.setMenuImage(req.phone, buf);
            const warning = r && r.ok === false ? "Picture saved for the menu, but WhatsApp did not update the profile photo: " + (r.error || "error") : (!r ? "Picture saved for the menu; the WhatsApp profile photo updates when the bot is online." : "");
            res.json({ ok: true, ...(warning ? { warning } : {}) });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.delete("/api/user/s2/menu-image", user, async (req, res) => {
        try { await bridge.resetMenuImage(req.phone); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.get("/api/user/s2/menu-image", user, (req, res) => {
        const f = bridge.menuImagePath(req.phone);
        if (fs.existsSync(f)) return res.sendFile(f, { headers: { "Cache-Control": "no-store" } });
        res.status(404).end();
    });
    app.post("/api/user/s2/menu-song", user, (req, res) => {
        try {
            const b = String((req.body || {}).base64 || "").replace(/^data:[^,]+,/, "");
            const buf = Buffer.from(b, "base64");
            if (buf.length < 1000 || buf.length > 9 * 1024 * 1024) throw new Error("Song must be an audio file under 9 MB");
            bridge.setMenuSong(req.phone, buf);
            res.json({ ok: true });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.delete("/api/user/s2/menu-song", user, (req, res) => {
        try { bridge.resetMenuSong(req.phone); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.get("/api/user/s2/menu-song", user, (req, res) => {
        const f = bridge.menuSongPath(req.phone);
        if (f) return res.sendFile(f, { headers: { "Cache-Control": "no-store" } });
        res.status(404).end();
    });
    app.get("/api/user/s2/logs", user, (req, res) => res.json({ events: logger.recentEvents({ phone: req.phone, n: 150 }).filter(e => e.server === 2) }));
}

module.exports = { mount, linked, statusText, statusJson, server1Sessions };
