"use strict";
/**
 * .download <YouTube URL> — download the audio of a YouTube link (Server 2).
 *
 * Tries the shared audio engine first (parallel APIs + yt-dlp), streams to
 * disk and sends from the file. Limit: WhatsApp's own 2000 MB (2 GB) ceiling,
 * no duration limit.
 */
const fs = require("fs");
const { getAudioToFile, clean } = require("../utils/audioFetch");
const kit = require("../utils/mediaKit");

module.exports = {
  name: "download",
  aliases: ["dl", "ytaudio"],
  description: "Downloads audio from a YouTube link (up to 2GB). Usage: .download <url>",
  async execute(sock, msg, args) {
    const jid = msg.key.remoteJid;
    const url = (args || []).find((a) => /^https?:\/\//i.test(a)) || args?.[0] || "";
    if (!url || !/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(url)) {
      return sock.sendMessage(jid, {
        text: "Usage: .download <YouTube URL>\nExample: .download https://youtube.com/watch?v=...",
      }, { quoted: msg });
    }

    const status = await sock.sendMessage(jid, { text: "⏳ Downloading audio, this may take a moment..." }, { quoted: msg }).catch(() => null);
    const edit = (text) => (status ? sock.sendMessage(jid, { text, edit: status.key }).catch(() => {}) : Promise.resolve());
    const dir = kit.makeDir("dl");
    try {
      const audio = await getAudioToFile(url, dir);
      const ext = audio.ext || "mp3";
      const fileName = clean("audio") + "." + (ext === "mp3" ? "mp3" : ext);
      const mime = ext === "m4a" || ext === "aac" ? "audio/mp4" : "audio/mpeg";
      const caption = "🎵 *Audio*\n📦 " + (audio.size / 1048576).toFixed(1) + " MB";
      if (audio.size > 100 * 1024 * 1024) {
        await sock.sendMessage(jid, { document: { url: audio.file }, mimetype: mime, fileName, caption }, { quoted: msg });
      } else {
        await sock.sendMessage(jid, { audio: { url: audio.file }, mimetype: mime, fileName, ptt: false, caption }, { quoted: msg });
      }
      await edit("✅ *Done*");
    } catch (e) {
      console.error("[DOWNLOAD ERROR]", e.message, e.details || "");
      await edit("❌ Could not download that audio.\n\n" + (e.message || "Unknown error") + "\n\n💡 Try again in a minute, or use .play <name> instead.");
    } finally {
      kit.rmDir(dir);
    }
  },
};
