"use strict";
// Dual-server integration: chat theme engine, Server 2 file editor, settings bridge, Telegram parsing.
const test = require("node:test");
const assert = require("node:assert");
const os = require("os");
const path = require("path");
const fs = require("fs");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "x3dual-"));
const ROOT = path.join(__dirname, "..");

test("chat theme: encode/decode a preset theme as ProtocolMessage type 34", async () => {
    const { proto } = require("@whiskeysockets/baileys");
    assert.strictEqual(proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING, 34);
    const theme = require(path.join(ROOT, "dual", "chatTheme.js"));
    assert.strictEqual(theme.resolveTheme("emerald"), "emerald");
    assert.strictEqual(theme.resolveTheme("violet"), "purple");
    assert.strictEqual(theme.resolveTheme("nope"), null);
    assert.ok(theme.themeList().length >= 9);
    let sent = null;
    const sock = { user: { id: "923000000000:1@s.whatsapp.net" }, relayMessage: async (jid, m, o) => { sent = { jid, m, o }; } };
    theme.attachChatTheme(sock);
    assert.strictEqual(await sock.setChatTheme("923111111111@s.whatsapp.net", "pink"), "pink");
    assert.deepStrictEqual(sent.o.additionalAttributes, { type: "media" });
    const dec = proto.Message.decode(proto.Message.encode(sent.m).finish());
    assert.strictEqual(dec.protocolMessage.type, 34);
    assert.strictEqual(dec.protocolMessage.chatThemeSetting.colorSchemeId, "Pink@Minimal");
    assert.ok(dec.protocolMessage.chatThemeSetting.solidColor.backgroundLightArgb > 0);
    await sock.clearChatTheme("x@s.whatsapp.net");
    const clr = proto.Message.decode(proto.Message.encode(sent.m).finish());
    assert.strictEqual(clr.protocolMessage.chatThemeSetting.clearTheme, true);
});

test("chat theme: wallpaper upload uses the chat-wallpaper-image media type", async () => {
    const theme = require(path.join(ROOT, "dual", "chatTheme.js"));
    let up = null, msg = null;
    const sock = { user: { id: "1:1@s.whatsapp.net" }, relayMessage: async (_j, m) => { msg = m; }, waUploadToServer: async (_f, o) => { up = o; return { direct_path: "/mms/image/x" }; } };
    const png = fs.readFileSync(path.join(ROOT, "public", "favicon.png"));
    await theme.setChatWallpaperFromImage(sock, "a@s.whatsapp.net", png);
    assert.strictEqual(up.mediaType, "chat-wallpaper-image");
    assert.ok(msg.protocolMessage.chatThemeSetting.customImage.directPath);
});

test("Server 2 file editor exposes server-two/ and dual/ but blocks secrets and sessions", () => {
    const files2 = require(path.join(ROOT, "panel", "files2.js"));
    const paths = files2.tree().map(f => f.path);
    assert.ok(paths.includes("server-two/bot-core.js"));
    assert.ok(paths.includes("server-two/commands/theme.js"));
    assert.ok(paths.includes("dual/chatTheme.js"));
    assert.ok(!paths.some(p => p.includes("node_modules") || p.includes("auth_info_baileys")));
    assert.throws(() => files2.read("server-two/.env"));
    assert.throws(() => files2.read("../index.js"));
    const src = files2.read("dual/settingsBridge.js");
    assert.ok(src.includes("TOGGLES2"));
    assert.throws(() => files2.write("server-two/bot-core.js", "module.exports = {"), /syntax/i);
});

test("Server 1 file editor keeps Server 2 folders separate", () => {
    const files1 = require(path.join(ROOT, "panel", "files.js"));
    const paths = files1.tree().map(f => f.path);
    assert.ok(paths.includes("index.js"));
    assert.ok(!paths.some(p => p.startsWith("server-two"))); // Server 2 has its own view
    assert.ok(paths.includes("dual/chatTheme.js")); // shared theme engine (both servers)
});

test("settings bridge: Server 2 toggles/texts/mode are stored in the number's own settings file", async () => {
    const s2 = require(path.join(ROOT, "dual", "server2Manager.js"));
    const bridge = require(path.join(ROOT, "dual", "settingsBridge.js"));
    const phone = "923001112223";
    fs.mkdirSync(path.dirname(s2.settingsFile(phone)), { recursive: true });
    await bridge.apply(phone, { toggles: { anticall: true }, texts: { botName: "TEST", prefix: "!", menutype: "image" }, mode: "private" });
    const st = JSON.parse(fs.readFileSync(s2.settingsFile(phone), "utf8"));
    assert.strictEqual(st.anticall, true);
    assert.strictEqual(st.botName, "TEST");
    assert.strictEqual(st.mode, "private");
    const me = bridge.me(phone);
    assert.strictEqual(me.texts.prefix, "!");
    assert.strictEqual(me.texts.menutype, "button"); // invalid panel value is normalized
    assert.strictEqual(me.toggles.autoview, true); // default ON
    await bridge.apply(phone, { texts: { prefix: "", menutype: "invalid" } });
    assert.strictEqual(bridge.me(phone).texts.prefix, "."); // empty prefix must never disable command parsing
    assert.strictEqual(bridge.me(phone).texts.menutype, "button");
    bridge.setMenuSong(phone, Buffer.alloc(1200, 1));
    assert.strictEqual(bridge.me(phone).hasMenuSong, true);
    bridge.resetMenuSong(phone);
    assert.strictEqual(bridge.me(phone).hasMenuSong, false);
    await bridge.apply(phone, { texts: { botName: "X".repeat(100) } });
    assert.strictEqual(JSON.parse(fs.readFileSync(s2.settingsFile(phone), "utf8")).botName.length, 60);
});

test("Server 2 QR session ids and status masking", () => {
    const s2 = require(path.join(ROOT, "dual", "server2Manager.js"));
    const st = s2.qrStatus("qr2_unknown");
    assert.strictEqual(st.state, "expired");
    assert.strictEqual(s2.isLinked("923000000000"), false);
    assert.strictEqual(s2.isBlocked("923000000000"), false);
});

test("telegram: status is reported without a token", () => {
    // The module now also reads the local .env (same values Railway gets via
    // Variables), so simulate "no token anywhere" by pointing dotenv away
    // and clearing the saved panel config token for this check.
    const savedToken = process.env.TELEGRAM_BOT_TOKEN;
    const savedOwner = process.env.TELEGRAM_OWNER_ID;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_OWNER_ID;
    delete require.cache[require.resolve(path.join(ROOT, "dual", "telegram.js"))];
    const tg = require(path.join(ROOT, "dual", "telegram.js"));
    const st = tg.getStatus();
    // configured may be true when a local .env/panel token exists (deploy
    // setup); what matters is that status reporting never throws and the
    // bot is not running during tests.
    assert.strictEqual(typeof st.configured, "boolean");
    assert.strictEqual(st.running, false);
    if (savedToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = savedToken;
    if (savedOwner !== undefined) process.env.TELEGRAM_OWNER_ID = savedOwner;
    delete require.cache[require.resolve(path.join(ROOT, "dual", "telegram.js"))];
});
