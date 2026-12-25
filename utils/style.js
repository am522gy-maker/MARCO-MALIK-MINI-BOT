"use strict";

const config = require("../config/config");
const { swapQuoted, patchGifted } = require("./verifiedQuote");

// Lets commands that send buttons (list, pair, ...) get the same bubble.
patchGifted();

/*
 * Makes every text reply the bot sends look neat and adds the
 * "Powered by 3X LEGENDS" footer at the bottom.
 *
 * Turn it off completely by setting STYLE_REPLIES=off on Render.
 */

const FOOTER = `> Powered by ⚜️${config.FOOTER_BRAND || "3X LEGENDS"}⚜️`;
const TITLE = "⚜️ 𝟑𝐗 𝐋𝐄𝐆𝐄𝐍𝐃𝐒 ⚜️";
const MAX_BOX_LENGTH = 6000;

function enabled() {
    return String(process.env.STYLE_REPLIES || "on")
        .toLowerCase() !== "off";
}

function alreadyStyled(text) {
    return /Powered by/i.test(text);
}

function alreadyBoxed(text) {
    return /^\s*[╭┌┏╔]/.test(text);
}

function isSessionId(text) {
    return /^3XLEGENDS:~/.test(text);
}

function boxText(text) {
    const body = String(text)
        .replace(/\r/g, "")
        .trim()
        .split("\n")
        .map(line => (line.trim() ? `┃ ${line}` : "┃"))
        .join("\n");

    return (
        `╭━━〔 ${TITLE} 〕━━⬣\n` +
        `${body}\n` +
        `╰━━━━━━━━━━━━━━━━⬣\n\n` +
        FOOTER
    );
}

function styleText(text) {
    if (typeof text !== "string") return text;

    const trimmed = text.trim();

    if (!trimmed) return text;
    if (isSessionId(trimmed)) return text;
    if (alreadyStyled(trimmed)) return text;

    // Very long output, code blocks and messages that already have
    // their own frame only get the footer.
    if (
        trimmed.length > MAX_BOX_LENGTH ||
        trimmed.includes("```") ||
        alreadyBoxed(trimmed)
    ) {
        return `${trimmed}\n\n${FOOTER}`;
    }

    return boxText(trimmed);
}

function styleCaption(caption) {
    if (typeof caption !== "string") return caption;

    const trimmed = caption.trim();

    if (!trimmed) return caption;
    if (isSessionId(trimmed)) return caption;
    if (alreadyStyled(trimmed)) return caption;

    return `${trimmed}\n\n${FOOTER}`;
}

function styleContent(jid, content) {
    if (!enabled()) return content;
    if (!content || typeof content !== "object") return content;

    const target = String(jid || "");

    // Never touch status updates or channel posts.
    if (
        target.endsWith("@broadcast") ||
        target.endsWith("@newsletter")
    ) {
        return content;
    }

    if (
        content.delete ||
        content.react ||
        content.forward ||
        content.poll
    ) {
        return content;
    }

    if (typeof content.text === "string") {
        return { ...content, text: styleText(content.text) };
    }

    if (typeof content.caption === "string") {
        return { ...content, caption: styleCaption(content.caption) };
    }

    return content;
}

function applyStyle(sock) {
    if (
        !sock ||
        typeof sock.sendMessage !== "function" ||
        sock.__legendStyled
    ) {
        return sock;
    }

    const original = sock.sendMessage.bind(sock);

    sock.sendMessage = (jid, content, options) =>
        original(
            jid,
            styleContent(jid, content),
            swapQuoted(sock, options)
        );

    sock.__legendStyled = true;

    return sock;
}

module.exports = {
    applyStyle,
    styleText,
    styleCaption,
    styleContent,
    FOOTER
};
