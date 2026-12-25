"use strict";

/*
 * One shared handler for every YouTube song / video command (v3.2).
 *   - no duration limit (10 min, 2 hours, 4 hours ... all allowed)
 *   - saved to disk while downloading, so large files do not crash the bot
 *   - only limit: WhatsApp's own 2 GB per file
 */

const yt = require("./ytdl");
const big = require("./bigDownload");

function makeYtCommand({ name, aliases = [], kind, asDocument = false, description }) {
    return {
        name,
        aliases,
        category: "media",
        description: description || (kind === "audio" ? "Find a song on YouTube and send it" : "Find a YouTube video and send it"),
        usage: `.${name} <name or YouTube link>`,
        async execute(sock, msg, args, extra = {}) {
            const chatId = extra.from || msg?.key?.remoteJid;
            if (!chatId) return;

            const quoted = extra.quoted;
            const query = (args || []).join(" ").trim() ||
                quoted?.conversation || quoted?.extendedTextMessage?.text || "";
            const prefix = extra.prefix || ".";
            const reply = text => sock.sendMessage(chatId, { text }, { quoted: msg });
            const react = emoji => sock.sendMessage(chatId, { react: { text: emoji, key: msg.key } }).catch(() => {});

            if (!query) return reply(`❌ Usage: ${prefix}${name} <name or YouTube link>`);

            await react("⏳");
            let video;
            let result;
            try {
                video = await yt.findVideo(query);
                const length = video.seconds ? big.formatDuration(video.seconds) : (video.timestamp || "");
                const long = Number(video.seconds) > 20 * 60;

                await reply([
                    `╭━━〔 ${kind === "audio" ? "🎵 *SONG*" : "🎬 *VIDEO*"} 〕━━⬣`,
                    `┃ 📌 *${String(video.title || "YouTube").slice(0, 90)}*`,
                    length ? `┃ ⏱️ ${length}` : null,
                    `┃ 📥 Downloading${long ? " (long file, this can take a few minutes)" : ""}...`,
                    `╰━━━━━━━━━━━━━━━━⬣`
                ].filter(Boolean).join("\n"));

                result = await yt.downloadToFile(video.url, kind, { seconds: video.seconds });

                await react("📤");
                await big.sendFile(sock, chatId, result.file, {
                    kind,
                    title: video.title,
                    caption: `${kind === "audio" ? "🎵" : "🎬"} ${video.title}\n📦 ${big.mb(result.size)} MB${length ? `  ⏱️ ${length}` : ""}`,
                    asDocument,
                    quoted: msg
                });
                await react("✅");
            } catch (error) {
                console.error(`[${name}]`, error?.message || error);
                await react("❌");
                const info = video?.url ? `\n\n${video.title}\n🔗 ${video.url}` : "";
                await reply(`❌ ${error?.message || "Download failed."}${info}`);
            } finally {
                if (result?.file) big.removeQuiet(result.file);
            }
        }
    };
}

module.exports = { makeYtCommand };
