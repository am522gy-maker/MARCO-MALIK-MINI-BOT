"use strict";

/** Instagram public-post/reel downloader. */
const { igdl } = require("ruhend-scraper");
const config = require("../../config");
const axios = require("axios");
const big = require("../../utils/bigDownload");

const IG_APIS = [
  u => `https://api.siputzx.my.id/api/d/igdl?url=${u}`,
  u => `https://api.giftedtech.co.ke/api/download/instadl?apikey=gifted&url=${u}`,
  u => `https://apis.davidcyriltech.my.id/instagram?url=${u}`
];

// Protect against duplicate WhatsApp upserts without blocking a retry after failure.
const processedMessages = new Set();

function textOf(value) {
  if (typeof value === "string") return value;
  return value?.conversation ||
    value?.extendedTextMessage?.text ||
    value?.imageMessage?.caption ||
    value?.videoMessage?.caption ||
    value?.documentMessage?.caption || "";
}

function extractInstagramUrl(...sources) {
  const pattern = /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am|threads\.net|threads\.com)\/[^\s<>"']+/i;
  for (const source of sources) {
    const match = String(source || "").match(pattern);
    if (!match) continue;
    const cleaned = match[0].replace(/[),.!?]+$/, "");
    try {
      const parsed = new URL(cleaned);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (!["instagram.com", "instagr.am", "threads.net", "threads.com"].includes(host)) continue;
      // Threads posts live at /t/<id> or /post/<id>; Instagram at /p|reel|reels|tv|stories|share.
      if (!/(?:^|\/)(?:p|reel|reels|tv|stories|share|t|post)(?:\/|$)/i.test(parsed.pathname)) continue;
      return parsed.toString();
    } catch { /* try the next possible source */ }
  }
  return null;
}

function extractUniqueMedia(value) {
  const entries = Array.isArray(value) ? value : value ? [value] : [];
  const result = [];
  const seen = new Set();
  for (const entry of entries) {
    const url = typeof entry === "string"
      ? entry
      : entry?.url || entry?.download_url || entry?.src || entry?.video_url;
    if (typeof url !== "string" || !/^https:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    result.push({ url, type: String(entry?.type || entry?.media_type || "").toLowerCase() });
  }
  return result;
}

module.exports = {
  name: "instagram",
  aliases: ["ig", "insta", "igdl", "reels"],
  category: "media",
  description: "Download public Instagram posts, videos, and reels",
  usage: "<Instagram URL>",
  async execute(sock, msg, args, extra) {
    const messageId = msg?.key?.id;
    if (messageId && processedMessages.has(messageId)) return;
    if (messageId) processedMessages.add(messageId);

    try {
      const quoted = extra.quoted || msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
      const url = extractInstagramUrl(
        (args || []).join(" "),
        textOf(quoted),
        textOf(msg?.message)
      );
      if (!url) {
        return extra.reply("Send a public Instagram post or reel URL.\nExample: .instagram https://www.instagram.com/reel/...\nThreads links (threads.net) are also supported.");
      }

      await extra.react("📥");
      let media = [];
      // All link sources in parallel — the fastest working one wins, so a
      // dead API can no longer make the user wait a full minute.
      const isThreads = /threads\.(net|com)/i.test(url);
      const tasks = [];
      if (!isThreads) {
        tasks.push((async () => {
          const response = await igdl(url);
          const data = response?.data ?? response?.result ?? response?.media ?? response;
          return extractUniqueMedia(data);
        })());
      }
      for (const api of IG_APIS) {
        tasks.push((async () => {
          const { data } = await axios.get(api(encodeURIComponent(url)), { timeout: 25000, headers: { "User-Agent": "Mozilla/5.0" } });
          return extractUniqueMedia(data?.data ?? data?.result ?? data?.media ?? data?.url ?? data);
        })());
      }
      try {
        const { raceAttempts } = require("../../utils/ytdl");
        const found = await raceAttempts(tasks.map((p, i) => ({ name: `ig-source-${i}`, run: () => p })));
        if (found?.length) media = found.slice(0, 10);
      } catch (e) {
        console.log("[instagram] all link sources failed:", e?.message || e);
      }

      let sent = 0;
      const caption = `*DOWNLOADED BY ${String(config.botName || "3X LEGENDS").toUpperCase()}*`;

      for (const item of media) {
        const video = item.type.includes("video") || /\.(?:mp4|mov|webm)(?:[?#]|$)/i.test(item.url) || /\/(?:reel|reels|tv)\//i.test(url);
        let saved;
        try {
          saved = await big.streamToFile(item.url, { ext: video ? "mp4" : "jpg", tag: "ig", minBytes: 2000 });
          await big.sendFile(sock, extra.from, saved.file, { kind: video ? "video" : "image", caption, title: "instagram", quoted: msg });
          sent++;
        } catch (e) {
          console.log("[instagram] send failed:", e?.message || e);
        } finally {
          if (saved?.file) big.removeQuiet(saved.file);
        }
      }

      // Last source: yt-dlp on the server (works for most public reels).
      if (!sent) {
        let saved;
        try {
          saved = await big.ytDlpToFile(url, "any", { tag: "ig" });
          const isVideo = /\.(mp4|mov|webm|mkv)$/i.test(saved.file);
          await big.sendFile(sock, extra.from, saved.file, { kind: isVideo ? "video" : "image", caption, title: "instagram", quoted: msg });
          sent++;
        } catch (e) {
          console.log("[instagram] yt-dlp failed:", e?.message || e);
        } finally {
          if (saved?.file) big.removeQuiet(saved.file);
        }
      }

      if (!sent) {
        if (messageId) processedMessages.delete(messageId);
        await extra.react("❌");
        return extra.reply("❌ Instagram did not return this post. It may be private, age-restricted, or Instagram is temporarily blocking downloads.\n\nTry a public reel/post link, or try again in a few minutes.\n_Tip: put an Instagram cookies.txt file in the bot data folder for reliable downloads (see README_DOWNLOADS.md)._");
      }
      await extra.react("✅");
      return sent;
    } catch (error) {
      console.error("Instagram downloader failed:", error?.message || error);
      if (messageId) processedMessages.delete(messageId);
      await extra.react("❌");
      return extra.reply("❌ Instagram could not return or send this media. Check that the post is public and try again later.");
    } finally {
      if (messageId) setTimeout(() => processedMessages.delete(messageId), 5 * 60 * 1000).unref?.();
    }
  }
};

// Exported for tests / reuse.
module.exports.extractInstagramUrl = extractInstagramUrl;
