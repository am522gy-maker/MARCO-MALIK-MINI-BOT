"use strict";
/**
 * CHAT / GROUP THEME CHANGER for WhatsApp (Server 1 + Server 2)
 *
 * Uses WhatsApp Web's own "chat theme" protocol message
 * (ProtocolMessage type 34 = CHAT_THEME_SETTING, field 30).
 *
 *   .theme                -> list of themes
 *   .theme <name>         -> set a preset theme (bubble colours + matching background)
 *   .theme off            -> back to the default theme
 *   .wallpaper            -> reply to a photo: set it as the wallpaper
 *   .wallpaper reset      -> remove the custom wallpaper / theme
 *
 * Works in private chats and in groups (in a group it changes the theme for everyone).
 * The mechanism follows the wire format WhatsApp Web sends; the helper attaches itself
 * to any Baileys socket (setChatTheme / clearChatTheme / setChatWallpaperFromImage).
 */

let baileys = null;
let media = null;
let Defaults = null;

function lib() {
    if (!baileys) {
        baileys = require("@whiskeysockets/baileys");
        media = require("@whiskeysockets/baileys/lib/Utils/messages-media.js");
        Defaults = require("@whiskeysockets/baileys/lib/Defaults/index.js");
        // Teach the media uploader the wallpaper media type WhatsApp Web uses.
        if (!Defaults.MEDIA_PATH_MAP["chat-wallpaper-image"]) Defaults.MEDIA_PATH_MAP["chat-wallpaper-image"] = "/mms/image";
        if (!Defaults.MEDIA_HKDF_KEY_MAPPING["chat-wallpaper-image"]) Defaults.MEDIA_HKDF_KEY_MAPPING["chat-wallpaper-image"] = "Chat Wallpaper";
    }
    return baileys;
}

const TYPE_CHAT_THEME_SETTING = 34;

// Preset theme ids understood by WhatsApp's theme picker.
// Each id is paired with a solid background (light ARGB, dark ARGB).
const THEMES = {
    "blue": ["Default-Blue@Minimal", 0xffc08a3e, 0xff2e1e08],
    "blue2": ["Default-Blue@Tonal@Minimal", 0xffb26e6a, 0xff2c1714],
    "emerald": ["Emerald@Minimal", 0xff6a5aa8, 0xff1e1838],
    "emerald2": ["Emerald@Tonal@Minimal", 0xff2c5f8a, 0xff0c2036],
    "pink": ["Pink@Minimal", 0xff1e6e5c, 0xff08231c],
    "red": ["Red@Minimal", 0xff4e7fa0, 0xff142a3a],
    "royal": ["Royal-Blue@Minimal", 0xff5f7a5e, 0xff1c2a1a],
    "purple": ["Tyrian-Purple@Minimal", 0xff8a5f74, 0xff2a1a22],
    "green": ["WhatsApp-Green@Minimal", 0xff7a6aae, 0xff241c3e]
};

const LABELS = {
    "blue": "🔵 Blue",
    "blue2": "🔷 Tonal Blue",
    "emerald": "🟢 Emerald",
    "emerald2": "🌊 Tonal Emerald",
    "pink": "🌸 Pink",
    "red": "🔴 Red",
    "royal": "👑 Royal Blue",
    "purple": "🟣 Tyrian Purple",
    "green": "💚 WhatsApp Green"
};

const ALIASES = {
    "default": "blue", "classic": "blue", "bluetoned": "blue2", "tblue": "blue2",
    "mint": "emerald", "teal": "emerald", "t emerald": "emerald2",
    "rose": "pink", "hotpink": "pink", "maroon": "red", "blood": "red",
    "royalblue": "royal", "violet": "purple", "tyrian": "purple", "whatsapp": "green", "wa": "green"
};

function resolveTheme(word) {
    const w = String(word || "").toLowerCase().trim().replace(/[^a-z0-9-]/g, "");
    if (!w) return null;
    if (THEMES[w]) return w;
    if (ALIASES[w] && THEMES[ALIASES[w]]) return ALIASES[w];
    // fuzzy: first theme whose id starts with the word
    for (const key of Object.keys(THEMES)) if (THEMES[key][0].toLowerCase().startsWith(w)) return key;
    return null;
}

function themeList() {
    return Object.keys(THEMES).map(k => `• *.theme ${k}* — ${LABELS[k]}`);
}

function buildSetting(setting) {
    const { proto } = lib();
    if (typeof setting === "string") {
        const t = THEMES[setting];
        if (!t) throw new Error("Unknown theme");
        return { settingTimestampMs: Date.now(), colorSchemeId: t[0], solidColor: { backgroundLightArgb: t[1], backgroundDarkArgb: t[2], isDoodleEnabled: false } };
    }
    if (setting && setting.clear) return { settingTimestampMs: Date.now(), clearTheme: true };
    const out = { settingTimestampMs: Date.now() };
    if (setting.colorSchemeId) out.colorSchemeId = setting.colorSchemeId;
    if (setting.solidColor) out.solidColor = setting.solidColor;
    if (setting.customImage) out.customImage = setting.customImage;
    return proto.Message.ProtocolMessage.create ? out : out;
}

async function relayTheme(sock, jid, setting) {
    const { proto, generateMessageIDV2 } = lib();
    if (!sock || typeof sock.relayMessage !== "function") throw new Error("This bot connection cannot change chat themes.");
    const pm = proto.Message.ProtocolMessage.create({
        type: TYPE_CHAT_THEME_SETTING,
        chatThemeSetting: buildSetting(setting)
    });
    // Encode once so no field is lost (int64 timestamps etc.)
    const message = proto.Message.create ? proto.Message.create({ protocolMessage: pm }) : { protocolMessage: pm };
    const id = generateMessageIDV2(sock.user?.id);
    await sock.relayMessage(jid, message, { messageId: id, additionalAttributes: { type: "media" } });
    return id;
}

async function setChatTheme(sock, jid, name) {
    const key = typeof name === "string" ? resolveTheme(name) : null;
    if (!key) throw new Error("Unknown theme. Send .theme to see the list.");
    await relayTheme(sock, jid, key);
    return key;
}

async function clearChatTheme(sock, jid) {
    await relayTheme(sock, jid, { clear: true });
}

async function setChatWallpaperFromImage(sock, jid, image) {
    lib();
    if (!image || !image.length) throw new Error("Image is empty");
    const buf = Buffer.isBuffer(image) ? image : Buffer.from(image);
    const { mediaKey, encFilePath, fileEncSha256, fileSha256 } = await media.encryptedStream(buf, "chat-wallpaper-image", {});
    try {
        const fileEncSha256B64 = Buffer.from(fileEncSha256).toString("base64");
        let uploaded;
        try {
            uploaded = await sock.waUploadToServer(encFilePath, { fileEncSha256B64, mediaType: "chat-wallpaper-image", timeoutMs: 60000 });
        } catch (e) {
            // last resort: the generic image bucket
            Defaults.MEDIA_PATH_MAP["chat-wallpaper-image"] = Defaults.MEDIA_PATH_MAP["image"] || "/mms/image";
            uploaded = await sock.waUploadToServer(encFilePath, { fileEncSha256B64, mediaType: "chat-wallpaper-image", timeoutMs: 60000 });
        }
        const directPath = uploaded?.direct_path || uploaded?.directPath;
        if (!directPath) throw new Error("Wallpaper upload failed (no URL).");
        await relayTheme(sock, jid, {
            customImage: {
                directPath,
                mediaKey: Buffer.from(mediaKey),
                fileEncSha256: Buffer.from(fileEncSha256),
                fileSha256: Buffer.from(fileSha256)
            }
        });
        return directPath;
    } finally {
        try { require("fs").rmSync(encFilePath, { force: true }); } catch { /* ignore */ }
    }
}

/** Attach setChatTheme / clearChatTheme / setChatWallpaperFromImage to a socket (idempotent). */
function attachChatTheme(sock) {
    if (!sock || sock.__x3ChatTheme) return sock;
    sock.setChatTheme = (jid, name) => setChatTheme(sock, jid, name);
    sock.clearChatTheme = jid => clearChatTheme(sock, jid);
    sock.resetChatTheme = jid => clearChatTheme(sock, jid);
    sock.setChatWallpaperFromImage = (jid, img) => setChatWallpaperFromImage(sock, jid, img);
    Object.defineProperty(sock, "__x3ChatTheme", { value: true, configurable: true });
    return sock;
}

module.exports = {
    THEMES, LABELS, resolveTheme, themeList,
    setChatTheme, clearChatTheme, setChatWallpaperFromImage, attachChatTheme
};
