"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const store = require("./store");
const files = require("./files");
const logger = require("./logger");
const settingsStore = require("../utils/settingsStore");
const config = require("../config/config");
const s2 = require("../dual/server2Manager");
const { DATA_DIR, ROOT } = require("./paths");

const COOKIE = "x3token";
const cookieOf = req => Object.fromEntries(String(req.headers.cookie || "").split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf("="); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
const setCookie = (res, token) => res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
const clearCookie = res => res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
const sess = req => store.parse(cookieOf(req)[COOKIE] || (req.headers.authorization || "").replace(/^Bearer /, ""));
const ip = req => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();

// switches a normal user can flip from the panel (stored as `<phone>_<key>`)
const TOGGLES = ["antilink", "antibadword", "antispam", "antitag", "anticall", "antidelete", "autoreact", "autoread",
    "autotyping", "autorecording", "alwaysonline", "autobio", "autostatusview", "autostatusreact", "autostatusreply", "menusong"];
const TEXTS = { botName: 60, ownerName: 40, age: 3, prefix: 3, autostatusreplytext: 200 };

function mount(app, express, ctx) {
    const admin = (req, res, next) => { const s = sess(req); if (s && s.role === "admin") return next(); res.status(401).json({ error: "Admin login required" }); };
    const user = (req, res, next) => { const s = sess(req); if (s && s.role === "user") { req.phone = s.id; return next(); } res.status(401).json({ error: "Login required" }); };
    const sockOf = phone => ctx.sockets.get(`user_${phone}`);

    // ---------- pages ----------
    app.get("/admin", (_q, r) => r.sendFile(path.join(ROOT, "public", "admin.html")));
    app.get("/settings", (_q, r) => r.sendFile(path.join(ROOT, "public", "settings.html")));
    app.get("/panel", (_q, r) => r.redirect("/settings")); // old link

    // ---------- admin ----------
    app.post("/api/admin/login", (req, res) => {
        if (!store.adminConfigured()) {
            return res.status(503).json({ error: "Admin login is not configured. Set ADMIN_EMAIL and ADMIN_PASSWORD in the host environment." });
        }
        if (store.limited("a:" + ip(req))) return res.status(429).json({ error: "Too many attempts. Wait 10 minutes." });
        const { email, password } = req.body || {};
        if (!store.verifyAdmin(email || "", password || "")) return res.status(401).json({ error: "Wrong email or password" });
        setCookie(res, store.sign("admin", "admin")); res.json({ ok: true });
    });
    app.post("/api/admin/logout", (_q, res) => { clearCookie(res); res.json({ ok: true }); });
    app.get("/api/admin/me", admin, (_q, res) => res.json({ ok: true }));

    app.get("/api/admin/overview", admin, (_q, res) => {
        const sessions = [...ctx.sockets.keys()].filter(k => k.startsWith("user_")).map(k => {
            const phone = k.slice(5), s = ctx.sockets.get(k);
            return { phone, online: Boolean(s && s.user), stats: logger.stats(phone) };
        });
        res.json({ commands: new Set(ctx.commands.values()).size, sessions, uptime: process.uptime(), ramMB: Math.round(process.memoryUsage().rss / 1048576), totalMB: Math.round(os.totalmem() / 1048576), stats: logger.stats(), dataDir: DATA_DIR });
    });
    app.get("/api/admin/logs", admin, (req, res) => res.json({ lines: logger.recentLines(400), events: logger.recentEvents({ n: 300, onlyIssues: req.query.issues === "1" }) }));
    app.get("/api/admin/stream", admin, (req, res) => {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
        res.write(": hi\n\n");
        const send = k => v => res.write(`event: ${k}\ndata: ${JSON.stringify(v)}\n\n`);
        const l = send("line"), e = send("event");
        logger.bus.on("line", l); logger.bus.on("event", e);
        const ka = setInterval(() => res.write(": ka\n\n"), 20000);
        req.on("close", () => { clearInterval(ka); logger.bus.off("line", l); logger.bus.off("event", e); });
    });

    app.get("/api/admin/files", admin, (_q, res) => res.json({ files: files.tree() }));
    app.get("/api/admin/file", admin, (req, res) => { try { res.json({ path: req.query.path, content: files.read(req.query.path) }); } catch (e) { res.status(400).json({ error: e.message }); } });
    app.post("/api/admin/file", admin, (req, res) => {
        try {
            const { path: p, content, base64, force } = req.body || {};
            const buf = base64 ? Buffer.from(String(base64), "base64") : Buffer.from(String(content ?? ""), "utf8");
            res.json({ ok: true, ...files.write(p, buf, { force: Boolean(force) }) });
        } catch (e) { res.status(400).json({ error: e.message, syntax: Boolean(e.syntax) }); }
    });
    app.delete("/api/admin/file", admin, (req, res) => { try { files.remove(req.query.path); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); } });

    // Validate -> clear cache -> reload every command. WhatsApp sessions stay connected.
    app.post("/api/admin/reload", admin, (_q, res) => {
        try {
            const before = new Set(ctx.commands.values()).size;
            files.clearCache();
            ctx.reloadCommands();
            const after = new Set(ctx.commands.values()).size;
            console.log(`[3X] Hot reload done: ${before} -> ${after} commands (all sessions stay online)`);
            res.json({ ok: true, before, after });
        } catch (e) { console.error("[3X] Reload failed:", e.message); res.status(500).json({ error: e.message }); }
    });
    // Full process restart (Railway restarts it; saved sessions reconnect automatically).
    // Give the HTTP response time to flush before exiting, otherwise mobile browsers
    // can report a failed request and leave the operator on a dead panel page.
    app.post("/api/admin/restart", admin, (_q, res) => {
        res.set("Connection", "close");
        res.json({ ok: true, restarting: true, retryAfterMs: 2000 });
        console.log("[3X] Restart requested from admin panel; exiting after response flush");
        setTimeout(() => process.exit(0), 1200).unref();
    });

    // ---------- WhatsApp channel / group setup ----------
    const channelState = () => ({
        channelUrl: config.CHANNEL_URL,
        autoFollowChannels: config.AUTO_FOLLOW_CHANNELS || [],
        autoJoinGroups: config.AUTO_JOIN_GROUPS || [],
        newsletterJid: require("../utils/channelStore").get() || ""
    });
    app.get("/api/admin/channel", admin, (_q, res) => res.json(channelState()));
    app.post("/api/admin/channel", admin, (req, res) => {
        try {
            const b = req.body || {};
            const toList = v => (Array.isArray(v) ? v : String(v || "").split(/[\s,]+/)).map(x => String(x).trim()).filter(Boolean).slice(0, 20);
            const channelUrl = String(b.channelUrl || "").trim().slice(0, 200);
            if (channelUrl && !config.channelCode(channelUrl)) throw new Error("That does not look like a WhatsApp channel link.");
            const follow = toList(b.autoFollowChannels).map(config.channelCode).filter(Boolean);
            const groups = toList(b.autoJoinGroups).map(config.groupCode).filter(Boolean);
            const changedChannel = channelUrl && channelUrl !== config.CHANNEL_URL;

            settingsStore.set("global_channel_setup", { channelUrl, autoFollowChannels: follow, autoJoinGroups: groups });
            if (channelUrl) { config.CHANNEL_URL = channelUrl; config.CHANNEL_CODE = config.channelCode(channelUrl); }
            config.AUTO_FOLLOW_CHANNELS = follow;
            config.AUTO_JOIN_GROUPS = groups;
            // Forget the remembered channel id so the new channel is looked up again.
            if (changedChannel) require("../utils/channelStore").set("");
            res.json({ ok: true, ...channelState() });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    // Make every connected number follow the channels / join the groups right now.
    app.post("/api/admin/channel/apply", admin, (_q, res) => {
        const auto = require("../utils/autoFeatures");
        let started = 0;
        for (const [key, sock] of ctx.sockets) {
            if (!key.startsWith("user_") || !sock?.user) continue;
            const phone = key.slice(5);
            started++;
            auto.autoFollowChannels(sock, phone, { force: true }).catch(e => console.log("Channel follow failed:", e.message));
            auto.autoJoinGroups(sock, phone, { force: true }).catch(e => console.log("Group join failed:", e.message));
        }
        res.json({ ok: true, started });
    });

    // ---------- user (each connected number) ----------
    app.post("/api/user/login", (req, res) => {
        const phone = String((req.body || {}).phone || "").replace(/\D/g, "");
        if (store.limited("u:" + ip(req)) || store.limited("p:" + phone)) return res.status(429).json({ error: "Too many attempts. Wait 10 minutes." });
        if (!phone || !store.verifyUser(phone, (req.body || {}).code || "")) return res.status(401).json({ error: "Wrong number or code" });
        // The number must really be connected (paired) to Server 1 OR Server 2.
        // One settings code works for both servers.
        const on1 = ctx.sockets.has(`user_${phone}`);
        const on2 = s2.isLinked(phone) && !s2.isBlocked(phone);
        if (!on1 && !on2) return res.status(403).json({ error: "This number is not connected to the bot. Pair it on the home page first (Server 1 or Server 2)." });
        setCookie(res, store.sign("user", phone)); res.json({ ok: true, servers: { server1: on1, server2: on2 } });
    });
    app.post("/api/user/logout", (_q, res) => { clearCookie(res); res.json({ ok: true }); });

    app.get("/api/user/me", user, (req, res) => {
        const p = req.phone, s = sockOf(p), out = { phone: p, online: Boolean(s && s.user), toggles: {}, texts: {}, mode: String(settingsStore.get(`${p}_mode`, "public")), stats: logger.stats(p), hasMenuImage: fs.existsSync(path.join(DATA_DIR, "userimg", `${p}.jpg`)), hasSong: fs.existsSync(path.join(DATA_DIR, "usersong", `${p}.mp3`)) };
        for (const k of TOGGLES) out.toggles[k] = Boolean(settingsStore.get(`${p}_${k}`, k === "menusong"));
        for (const k of Object.keys(TEXTS)) out.texts[k] = settingsStore.get(`${p}_${k}`, "") || "";
        res.json(out);
    });
    app.post("/api/user/settings", user, async (req, res) => {
        const p = req.phone, b = req.body || {};
        if (b.toggles) for (const k of TOGGLES) if (k in b.toggles) settingsStore.set(`${p}_${k}`, Boolean(b.toggles[k]));
        if (b.texts) for (const [k, max] of Object.entries(TEXTS)) if (k in b.texts) settingsStore.set(`${p}_${k}`, String(b.texts[k] || "").slice(0, max).trim());
        if (b.mode && ["public", "private", "group"].includes(b.mode)) settingsStore.set(`${p}_mode`, b.mode);
        let profileWarning = "";
        if (b.texts && Object.prototype.hasOwnProperty.call(b.texts, "botName")) {
            const sock = sockOf(p);
            const name = String(b.texts.botName || config.BOT_NAME).slice(0, TEXTS.botName).trim();
            if (sock?.user && typeof sock.updateProfileName === "function") {
                try { await sock.updateProfileName(name); } catch (e) { profileWarning = "Settings saved, but WhatsApp did not update the profile name: " + e.message; }
            } else profileWarning = "Name saved, but the WhatsApp profile name will update when the bot is online.";
        }
        res.json({ ok: true, ...(profileWarning ? { warning: profileWarning } : {}) });
    });
    app.post("/api/user/menu-image", user, async (req, res) => {
        try {
            const b = String((req.body || {}).base64 || "").replace(/^data:[^,]+,/, "");
            const buf = Buffer.from(b, "base64");
            if (buf.length < 100 || buf.length > 6 * 1024 * 1024) throw new Error("Image must be under 6 MB");
            fs.mkdirSync(path.join(DATA_DIR, "userimg"), { recursive: true });
            fs.writeFileSync(path.join(DATA_DIR, "userimg", `${req.phone}.jpg`), buf);
            const sock = sockOf(req.phone);
            let warning = "";
            if (sock?.user && typeof sock.updateProfilePicture === "function") {
                try { await sock.updateProfilePicture(`${req.phone}@s.whatsapp.net`, buf); } catch (e) { warning = "Picture saved, but WhatsApp did not update the profile photo: " + e.message; }
            } else {
                warning = "Picture saved for the menu; WhatsApp profile photo will update when the bot is online.";
            }
            res.json({ ok: true, ...(warning ? { warning } : {}) });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.delete("/api/user/menu-image", user, async (req, res) => {
        fs.rmSync(path.join(DATA_DIR, "userimg", `${req.phone}.jpg`), { force: true });
        const sock = sockOf(req.phone), defaultImage = path.join(ROOT, "assets", "menu.jpg");
        let warning = "";
        if (sock?.user && typeof sock.updateProfilePicture === "function" && fs.existsSync(defaultImage)) {
            try { await sock.updateProfilePicture(`${req.phone}@s.whatsapp.net`, fs.readFileSync(defaultImage)); } catch (e) { warning = "Menu picture reset, but WhatsApp did not reset the profile photo: " + e.message; }
        } else {
            warning = "Menu picture reset; WhatsApp profile photo will reset when the bot is online.";
        }
        res.json({ ok: true, ...(warning ? { warning } : {}) });
    });
    app.get("/api/user/menu-image", user, (req, res) => { const f = path.join(DATA_DIR, "userimg", `${req.phone}.jpg`); res.sendFile(fs.existsSync(f) ? f : path.join(ROOT, "assets", "menu.jpg")); });
    app.post("/api/user/menu-song", user, (req, res) => {
        try {
            const b = String((req.body || {}).base64 || "").replace(/^data:[^,]+,/, "");
            const buf = Buffer.from(b, "base64");
            if (buf.length < 1000 || buf.length > 9 * 1024 * 1024) throw new Error("Song must be an audio file under 9 MB");
            fs.mkdirSync(path.join(DATA_DIR, "usersong"), { recursive: true });
            fs.writeFileSync(path.join(DATA_DIR, "usersong", `${req.phone}.mp3`), buf);
            settingsStore.set(`${req.phone}_menusong`, true);
            res.json({ ok: true });
        } catch (e) { res.status(400).json({ error: e.message }); }
    });
    app.delete("/api/user/menu-song", user, (req, res) => { fs.rmSync(path.join(DATA_DIR, "usersong", `${req.phone}.mp3`), { force: true }); res.json({ ok: true }); });
    app.get("/api/user/menu-song", user, (req, res) => { const f = path.join(DATA_DIR, "usersong", `${req.phone}.mp3`); fs.existsSync(f) ? res.sendFile(f) : res.status(404).end(); });
    app.get("/api/user/logs", user, (req, res) => res.json({ events: logger.recentEvents({ phone: req.phone, n: 100 }) }));
}

module.exports = { mount };
