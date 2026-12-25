"use strict";
"use strict";
/**
 * Robust YouTube audio for .play / .play2 / .song / .audio (Server 2)
 *
 * 1. Search with yt-search (local, no third-party API), Keith API as fallback.
 * 2. Get the audio from several download APIs at the same time (first valid one wins).
 * 3. If every API is down (503, 403, rate limit ...) fall back to a local yt-dlp + ffmpeg mp3.
 * 4. Everything streams to DISK (never held fully in RAM) and is sent from the
 *    file path, so long songs work too. There is NO duration limit and NO
 *    95 MB cap any more — the only ceiling is WhatsApp's own 2000 MB (2 GB).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const axios = require("axios");
const yts = require("yt-search");
const { KEITH_BASE } = require("../config/apis");

const UA = { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" };
const YT_ID = /(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/;
const MAX_AUDIO_BYTES = 2000 * 1024 * 1024; // WhatsApp hard ceiling (2 GB)
const MAX_SECONDS = 0; // 0 = no duration limit

const isHttp = (u) => typeof u === "string" && /^https?:\/\//i.test(u);
const isYouTube = (u) => /(?:youtube\.com|youtu\.be)/i.test(String(u || ""));
const clean = (s) => String(s || "audio").replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 90) || "audio";

// ---------------- search ----------------
async function search(query) {
  query = String(query || "").trim();
  if (isYouTube(query)) {
    const id = (query.match(YT_ID) || [])[1];
    if (id) {
      try {
        const v = await yts({ videoId: id });
        if (v) return meta(v, "https://www.youtube.com/watch?v=" + id);
      } catch (_) {}
      return { url: "https://www.youtube.com/watch?v=" + id, title: "YouTube Audio", videoId: id };
    }
  }
  try {
    const r = await yts(query);
    const v = r && r.videos && r.videos[0];
    if (v) return meta(v, v.url);
  } catch (e) { console.error("[AUDIO] yt-search failed:", e.message); }
  try {
    const r = await axios.get(KEITH_BASE + "/search/yts?query=" + encodeURIComponent(query), { timeout: 15000, headers: UA });
    const list = r.data && r.data.result;
    const v = Array.isArray(list) && list.find((x) => x && isYouTube(x.url));
    if (v) return { url: v.url, title: v.title || "YouTube Audio", thumbnail: v.thumbnail || v.image, duration: v.duration, author: v.channel || v.author };
  } catch (e) { console.error("[AUDIO] keith search failed:", e.message); }
  return null;
}
function meta(v, url) {
  return {
    url, title: v.title || "YouTube Audio", thumbnail: v.thumbnail || v.image || null,
    duration: v.timestamp || (v.duration && v.duration.timestamp) || null,
    seconds: v.seconds || (v.duration && v.duration.seconds) || 0,
    author: (v.author && v.author.name) || null, views: v.views || null, ago: v.ago || null, videoId: v.videoId || null,
  };
}

// ---------------- link finders ----------------
function collect(node, out, p = "") {
  if (!node) return;
  if (typeof node === "string") { if (isHttp(node)) out.push({ url: node, p }); return; }
  if (Array.isArray(node)) return node.forEach((n, i) => collect(n, out, p + "." + i));
  if (typeof node === "object") for (const k of Object.keys(node)) collect(node[k], out, p + "." + k);
}
function pickAudioLink(body) {
  const list = [];
  collect(body, list);
  const bad = /thumb|image|jpg|jpeg|png|webp|avatar|\.vtt|subtitle/i;
  const score = (c) => (/mp3|audio|download|direct|dl|url|link/i.test(c.p) ? 2 : 0) + (/\.mp3|\.m4a|audio|mime=audio|googlevideo/i.test(c.url) ? 3 : 0);
  const ok = list.filter((c) => !bad.test(c.url) && !/youtube\.com\/watch|youtu\.be\//i.test(c.url));
  ok.sort((a, b) => score(b) - score(a));
  return ok[0] ? ok[0].url : null;
}

const SOURCES = [
  { name: "Keith", get: (u) => KEITH_BASE + "/download/audio?url=" + encodeURIComponent(u) },
  { name: "Keith-mp3", get: (u) => KEITH_BASE + "/download/ytmp3?url=" + encodeURIComponent(u) },
  { name: "Siputzx", get: (u) => "https://api.siputzx.my.id/api/d/ytmp3?url=" + encodeURIComponent(u) },
  { name: "Vreden", get: (u) => "https://api.vreden.my.id/api/ytmp3?url=" + encodeURIComponent(u) },
  { name: "Ryzen", get: (u) => "https://api.ryzendesu.vip/api/downloader/ytmp3?url=" + encodeURIComponent(u) },
];

// Stream a direct audio link to a temp file (no RAM blow-up on long files).
async function fetchToFile(url, dir) {
  const { downloadToFile } = require("./videoSend");
  const file = path.join(dir, "audio-" + Date.now() + ".mp3");
  const size = await downloadToFile(url, file, { maxBytes: MAX_AUDIO_BYTES, timeout: 8 * 60 * 60 * 1000, headers: UA });
  if (size < 20 * 1024) throw new Error("source returned no audio");
  return file;
}

async function viaApis(videoUrl, dir) {
  return new Promise((resolve, reject) => {
    let pending = SOURCES.length, done = false;
    const errs = [];
    const fail = (name, e) => {
      const st = e && e.response && e.response.status;
      errs.push(name + ": " + (st ? "HTTP " + st : (e && e.message) || "failed"));
      if (--pending === 0 && !done) reject(new Error(errs.join(" | ")));
    };
    for (const s of SOURCES) {
      (async () => {
        const r = await axios.get(s.get(videoUrl), { timeout: 25000, headers: UA });
        const link = pickAudioLink(r.data);
        if (!link) throw new Error("no audio link");
        const file = await fetchToFile(link, dir);
        if (!done) { done = true; resolve({ file, via: s.name, ext: "mp3" }); }
      })().catch((e) => fail(s.name, e));
    }
  });
}

async function viaYtDlp(videoUrl, dir) {
  const ytdlp = require("./ytdlp");
  const file = await ytdlp.downloadAudio(videoUrl, { dir, maxBytes: MAX_AUDIO_BYTES });
  return { file, via: "yt-dlp", ext: path.extname(file).slice(1).toLowerCase() };
}

/**
 * Downloads the audio to a temp FILE inside `dir` (caller deletes the dir).
 * @returns {Promise<{file:string, via:string, ext:string, size:number}>}
 */
async function getAudioToFile(videoUrl, dir) {
  const errors = [];
  try { const r = await viaApis(videoUrl, dir); return { ...r, size: fs.statSync(r.file).size }; }
  catch (e) { errors.push(e.message); }
  try { const r = await viaYtDlp(videoUrl, dir); return { ...r, size: fs.statSync(r.file).size }; }
  catch (e) { errors.push("yt-dlp: " + e.message); }
  const joined = errors.join(" || ");
  const msg = /Sign in to confirm|not a bot/i.test(joined)
    ? "YouTube is blocking downloads from this server right now (bot check). Please try again in a few minutes — if it keeps happening, add a YouTube cookies.txt file in the bot folder (see README_DOWNLOADS.md)."
    : /larger than|2000 MB/i.test(joined)
      ? "This file is bigger than WhatsApp's 2000 MB limit, so it cannot be sent. Try a shorter video."
      : "Every download source is busy or blocked right now. Please try again in a minute, or send the YouTube link directly.";
  const err = new Error(msg);
  err.details = joined;
  throw err;
}

// Backwards-compatible helper: returns a Buffer (only used by old callers).
async function getAudio(videoUrl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aud-"));
  try {
    const r = await getAudioToFile(videoUrl, dir);
    return { buffer: fs.readFileSync(r.file), via: r.via, ext: r.ext };
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
}

// ---------------- chat command runner ----------------
const mimeFor = (ext) => (ext === "m4a" || ext === "aac" ? "audio/mp4" : ext === "webm" || ext === "opus" || ext === "ogg" ? "audio/ogg; codecs=opus" : "audio/mpeg");

/**
 * mode: "play"  -> info card + audio
 *       "song"  -> audio only
 *       "play2" -> audio + mp3 file (document)
 */
async function run(sock, msg, query, mode, usage) {
  const jid = msg.key.remoteJid;
  query = String(query || "").trim();
  if (!query) return sock.sendMessage(jid, { text: usage }, { quoted: msg });

  let status;
  const edit = async (text) => {
    try { if (status) await sock.sendMessage(jid, { text, edit: status.key }); else status = await sock.sendMessage(jid, { text }, { quoted: msg }); }
    catch (_) {}
  };
  try {
    await edit('🔍 *Searching* "' + query.slice(0, 80) + '" ...');
    const info = await search(query);
    if (!info) return edit("❌ No results found. Try another name or paste the YouTube link.");
    // No duration limit: any length is allowed up to WhatsApp's 2000 MB ceiling.

    if (mode === "play") {
      // Premium flow: show the result card with two buttons (Audio / Video) - the user picks.
      const ui = require("./ui");
      const brand = require("./brand");
      const p = ui.prefix();
      const lines = ["🎧 *" + info.title + "*", ""];
      if (info.author) lines.push("👤 *Channel:* " + info.author);
      if (info.duration) lines.push("⏱ *Duration:* " + info.duration);
      if (info.views) lines.push("👁 *Views:* " + Number(info.views).toLocaleString("en-US"));
      if (info.ago) lines.push("📅 *Uploaded:* " + info.ago);
      lines.push("", "👇 *Choose your format below*");
      let thumb = null;
      if (info.thumbnail) {
        try {
          const r = await axios.get(info.thumbnail, { responseType: "arraybuffer", timeout: 15000, headers: UA });
          thumb = Buffer.from(r.data);
        } catch (_) {}
      }
      await ui.sendButtons(sock, jid, {
        image: thumb, title: "💎 " + brand.BOT_NAME, body: lines.join("\n"),
        footer: brand.FOOTER,
        buttons: [
          { type: "reply", text: "🎵 Audio (MP3)", id: p + "song " + info.url },
          { type: "reply", text: "🎬 Video (MP4)", id: p + "video " + info.url },
        ],
        quoted: msg,
      });
      if (status) { try { await sock.sendMessage(jid, { delete: status.key }); } catch (_) {} }
      return;
    } else {
      await edit("🎧 *Downloading...*\n\n" + info.title);
    }

    const kit = require("./mediaKit");
    const dir = kit.makeDir("aud");
    try {
      const audio = await getAudioToFile(info.url, dir);
      const ext = audio.ext || "mp3";
      const fileName = clean(info.title) + "." + (ext === "mp3" ? "mp3" : ext);
      const caption = "🎵 *" + info.title + "*\n📦 " + (audio.size / 1048576).toFixed(1) + " MB";
      if (mode === "play2" || audio.size > 100 * 1024 * 1024) {
        await sock.sendMessage(jid, { document: { url: audio.file }, mimetype: mimeFor(ext), fileName, caption }, { quoted: msg });
      } else {
        await sock.sendMessage(jid, { audio: { url: audio.file }, mimetype: mimeFor(ext), fileName, ptt: false, caption }, { quoted: msg });
      }
      if (status) await edit("✅ *Done*\n\n🎵 " + info.title);
      console.log("[AUDIO] sent via " + audio.via + " : " + info.title);
    } finally {
      kit.rmDir(dir);
    }
  } catch (e) {
    console.error("[AUDIO ERROR]", e.message, e.details || "");
    await edit("❌ *Could not download this song.*\n\n" + (e.message || "Unknown error") + "\n\n💡 Try again in a minute, or use another name / link.");
  }
}

module.exports = { run, search, getAudio, getAudioToFile, clean, MAX_AUDIO_BYTES, MAX_SECONDS };
