"use strict";

/*
 * Big file downloader (v3.2).
 *
 * Everything is written to a temporary FILE on disk instead of being held in
 * memory, so long songs, 2-4 hour videos, full-length public-domain films and
 * large APKs can be sent without crashing a small server.
 *
 * WhatsApp itself refuses any file bigger than 2 GB (2000 MB). That is the hard
 * ceiling here; nothing above it can be delivered through WhatsApp.
 *
 * Railway Variables (optional):
 *   MAX_UPLOAD_MB   default 2000 (cannot go higher than 2000)
 *   MAX_VIDEO_MB    default 2000 (cannot exceed the WhatsApp file ceiling)
 *   VIDEO_MAX_HEIGHT default 720 (lower = smaller files, e.g. 480)
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const axios = require("axios");
const { spawn } = require("child_process");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const { getDownloadLimits, YTDLP_TIMEOUT_MS, CHANNEL_KIND } = require("./downloadLimits");
const DOWNLOAD_LIMITS = getDownloadLimits();
const WHATSAPP_LIMIT_MB = DOWNLOAD_LIMITS.whatsappMb;
const MAX_MB = DOWNLOAD_LIMITS.whatsappMb;
const MAX_BYTES = DOWNLOAD_LIMITS.whatsappBytes;
const VIDEO_MAX_MB = DOWNLOAD_LIMITS.videoMb;
const VIDEO_MAX_BYTES = DOWNLOAD_LIMITS.videoBytes;
// A video can be sent as a playable video bubble up to this size; above it, as a file.
const INLINE_VIDEO_BYTES = 100 * 1024 * 1024;
const INLINE_AUDIO_BYTES = 100 * 1024 * 1024;

// Railway/Nixpacks deployments do not always expose a system `yt-dlp` binary.
// Prefer an explicitly configured binary, then the bundled youtube-dl-exec
// binary, and finally Python's module entry point.
function ytDlpCommand() {
    const candidates = [];
    if (process.env.YT_DLP_PATH) candidates.push([process.env.YT_DLP_PATH, []]);
    try {
        const p = require("youtube-dl-exec").constants.YOUTUBE_DL_PATH;
        if (p) candidates.push([p, []]);
    } catch { /* optional dependency resolution */ }
    candidates.push(["yt-dlp", []], ["python3", ["-m", "yt_dlp"]], ["python", ["-m", "yt_dlp"]]);
    return candidates;
}

function tempDir() {
    const dir = path.join(os.tmpdir(), "3x-big");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function tempBase(tag = "dl") {
    return path.join(tempDir(), `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
}

function removeQuiet(file) {
    if (!file) return;
    try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
}

// Removes every file that starts with the given base path (yt-dlp leftovers).
function removeBase(base) {
    try {
        const dir = path.dirname(base);
        const name = path.basename(base);
        for (const f of fs.readdirSync(dir)) if (f.startsWith(name)) removeQuiet(path.join(dir, f));
    } catch { /* ignore */ }
}

// Clear files older than 6 hours left behind by a crash.
function sweep() {
    try {
        const dir = tempDir();
        const now = Date.now();
        for (const f of fs.readdirSync(dir)) {
            const full = path.join(dir, f);
            try { if (now - fs.statSync(full).mtimeMs > 6 * 3600 * 1000) removeQuiet(full); } catch { /* ignore */ }
        }
    } catch { /* ignore */ }
}
setInterval(sweep, 3600 * 1000).unref?.();

const mb = bytes => (Number(bytes || 0) / 1048576).toFixed(1);

function formatDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

function safeName(title, fallback = "file") {
    return String(title || fallback).replace(/[<>:"/\\|?*\x00-\x1F]/g, "").trim().slice(0, 90) || fallback;
}

/* Streaming a direct link to disk */

async function streamToFile(link, options = {}) {
    const maxBytes = Math.min(options.maxBytes || MAX_BYTES, MAX_BYTES);
    const out = options.out || `${tempBase(options.tag || "file")}.${options.ext || "bin"}`;

    const res = await axios.get(link, {
        responseType: "stream",
        // Long media must not be killed by a whole-request timeout; the idle watchdog below
        // still aborts if the server stops sending data for two minutes.
        timeout: options.timeout ?? 0,
        maxRedirects: 8,
        headers: { "User-Agent": UA, ...(options.headers || {}) },
        validateStatus: s => s >= 200 && s < 400
    });

    const type = String(res.headers["content-type"] || "").toLowerCase();
    if (!options.allowHtml && /text\/html|application\/json/.test(type)) {
        res.data.destroy();
        throw new Error("the link was a web page, not a file");
    }

    const declared = Number(res.headers["content-length"] || 0);
    if (declared && declared > maxBytes) {
        res.data.destroy();
        throw new Error(`the file is ${mb(declared)} MB; this download allows up to ${mb(maxBytes)} MB`);
    }

    await new Promise((resolve, reject) => {
        const file = fs.createWriteStream(out);
        let size = 0;
        let idle;
        const resetIdle = () => {
            clearTimeout(idle);
            // Abort only if the server sends nothing for 2 minutes (no total time limit).
            idle = setTimeout(() => res.data.destroy(new Error("download stalled")), 120000);
        };
        resetIdle();
        res.data.on("data", chunk => {
            size += chunk.length;
            resetIdle();
            if (size > maxBytes) res.data.destroy(new Error(`the file is larger than ${mb(maxBytes)} MB (download limit)`));
        });
        res.data.on("error", err => { clearTimeout(idle); file.destroy(); reject(err); });
        file.on("error", err => { clearTimeout(idle); reject(err); });
        file.on("finish", () => { clearTimeout(idle); resolve(); });
        res.data.pipe(file);
    }).catch(err => { removeQuiet(out); throw err; });

    const size = fs.statSync(out).size;
    if (size < (options.minBytes ?? 20000)) {
        removeQuiet(out);
        throw new Error("the file was empty or too small");
    }

    return {
        file: out,
        size,
        contentType: type,
        finalUrl: String(res.request?.res?.responseUrl || link),
        disposition: String(res.headers["content-disposition"] || "")
    };
}

/* yt-dlp (installed by the Dockerfile) */

function runYtDlp(args, timeoutMs = YTDLP_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        const candidates = ytDlpCommand();
        let index = 0;
        let child;
        let stdout = "";
        let stderr = "";
        const start = () => {
            const [bin, prefix] = candidates[index++];
            stdout = ""; stderr = "";
            try { child = spawn(bin, [...prefix, ...args], { stdio: ["ignore", "pipe", "pipe"] }); }
            catch (e) { if (index < candidates.length) return start(); return reject(e); }
            const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
            child.stdout.on("data", d => { stdout += d; if (stdout.length > 4e6) stdout = stdout.slice(-2e6); });
            child.stderr.on("data", d => { stderr += d; if (stderr.length > 2e5) stderr = stderr.slice(-1e5); });
            child.on("error", err => {
                clearTimeout(timer);
                if ((err.code === "ENOENT" || /not found/i.test(err.message)) && index < candidates.length) return start();
                reject(err);
            });
            child.on("close", code => {
                clearTimeout(timer);
                if (code === 0) return resolve(stdout);
                const last = String(stderr).split("\n").map(s => s.trim()).filter(Boolean).pop();
                reject(new Error(friendlyYtDlpError(last || `yt-dlp exited with code ${code}`)));
            });
        };
        start();
    });
}

function cookieArgs() {
    // Optional: put a Netscape cookies.txt for YouTube/Instagram at
    // DATA_DIR/cookies.txt (or set YT_COOKIES_FILE). This is the reliable fix
    // for YouTube's "Sign in to confirm you're not a bot" block on servers.
    const files = [];
    if (process.env.YT_COOKIES_FILE) files.push(process.env.YT_COOKIES_FILE);
    try {
        const { DATA_DIR } = require("../panel/paths");
        files.push(path.join(DATA_DIR, "cookies.txt"));
    } catch { /* ignore */ }
    files.push(path.join(__dirname, "..", "cookies.txt"));
    for (const file of files) {
        try { if (fs.existsSync(file) && fs.statSync(file).size > 20) return ["--cookies", file]; } catch { /* ignore */ }
    }
    return [];
}

// Turn raw yt-dlp stderr into a clear message the user can act on.
function friendlyYtDlpError(text) {
    const s = String(text || "");
    if (/Sign in to confirm|not a bot/i.test(s)) {
        return "YouTube is blocking downloads from this server right now (bot check). Please try again in a few minutes — if it keeps happening, add a YouTube cookies.txt file in the bot's data folder (see README_DOWNLOADS.md).";
    }
    if (/Private video|video is private/i.test(s)) return "This video is private.";
    if (/Video unavailable|has been removed|not available/i.test(s)) return "This video is unavailable.";
    if (/larger than max-filesize|File is larger/i.test(s)) return `the file is larger than ${MAX_MB} MB (WhatsApp limit)`;
    if (/login required|rate-limit reached|Requested content is not available|empty media response/i.test(s)) {
        return "This post needs login. Add an Instagram cookies.txt file in the bot data folder (see README_DOWNLOADS.md), or make sure the post is public.";
    }
    const last = s.trim().split("\n").filter(Boolean).pop() || "download failed";
    return last.replace(/^ERROR:\s*/i, "").slice(0, 300);
}

function pickHeight(seconds) {
    const preferred = Number(process.env.VIDEO_MAX_HEIGHT) || 720;
    const s = Number(seconds) || 0;
    // Longer videos get a lower resolution so they stay under WhatsApp's 2 GB limit.
    if (s > 3 * 3600) return Math.min(preferred, 360);
    if (s > 90 * 60) return Math.min(preferred, 480);
    return preferred;
}

/**
 * Downloads any link yt-dlp understands (YouTube, Instagram, TikTok, Facebook,
 * X, archive.org ...) into one file.
 * kind: "audio" | "video" | "any"
 */
async function ytDlpToFile(url, kind = "video", options = {}) {
    const maxBytes = Math.min(options.maxBytes || MAX_BYTES, MAX_BYTES);
    const base = tempBase(options.tag || "yt");
    const args = [
        "--no-playlist", "--no-warnings", "--quiet", "--no-progress",
        "--max-filesize", String(maxBytes),
        "--retries", "5", "--fragment-retries", "10",
        "--concurrent-fragments", "4",
        "-o", `${base}.%(ext)s`,
        "--print", "after_move:filepath",
        ...cookieArgs()
    ];

    if (kind === "audio") {
        args.push("-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", options.audioQuality || "128K");
    } else if (kind === "video") {
        const h = options.height || pickHeight(options.seconds);
        args.push(
            "-f", `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/b[height<=${h}][ext=mp4]/bv*[height<=${h}]+ba/b[height<=${h}]/b`,
            "--merge-output-format", "mp4",
            "--remux-video", "mp4"
        );
    }

    try {
        const out = await runYtDlp([...args, url], options.timeoutMs);
        const printed = String(out).split("\n").map(s => s.trim()).filter(Boolean).pop();
        let file = printed && fs.existsSync(printed) ? printed : null;
        if (!file) {
            const dir = path.dirname(base);
            const name = path.basename(base);
            const hit = fs.readdirSync(dir).find(f => f.startsWith(name) && !/\.(part|ytdl|temp)$/i.test(f));
            if (hit) file = path.join(dir, hit);
        }
        if (!file) throw new Error("yt-dlp produced no file (the file may be bigger than the WhatsApp limit)");
        const size = fs.statSync(file).size;
        if (size < 10000) throw new Error("yt-dlp produced an empty file");
        if (size > maxBytes) throw new Error(`the file is ${mb(size)} MB; this download allows up to ${mb(maxBytes)} MB`);
        return { file, size };
    } catch (error) {
        removeBase(base);
        throw error;
    }
}

/* Sending a file from disk */

async function sendFile(sock, chatId, file, options = {}) {
    const size = fs.statSync(file).size;
    if (size > MAX_BYTES) throw new Error(`WhatsApp can send files up to ${MAX_MB} MB; this file is ${mb(size)} MB`);
    const title = safeName(options.title, options.kind || "file");
    const caption = options.caption;
    const quoted = options.quoted ? { quoted: options.quoted } : undefined;
    const ext = path.extname(file).slice(1).toLowerCase();
    const source = { url: file }; // Baileys streams local files from disk

    let content;
    if (options.kind === "audio") {
        content = options.asDocument || size > INLINE_AUDIO_BYTES
            ? { document: source, mimetype: "audio/mpeg", fileName: `${title}.mp3`, caption }
            : { audio: source, mimetype: "audio/mpeg", fileName: `${title}.mp3`, ptt: false };
    } else if (options.kind === "video") {
        content = options.asDocument || size > INLINE_VIDEO_BYTES
            ? { document: source, mimetype: "video/mp4", fileName: `${title}.mp4`, caption }
            : { video: source, mimetype: "video/mp4", caption };
    } else if (options.kind === "image") {
        content = { image: source, caption };
    } else {
        content = {
            document: source,
            mimetype: options.mimetype || "application/octet-stream",
            fileName: options.fileName || `${title}${ext ? `.${ext}` : ""}`,
            caption
        };
    }

    // Tells a channel which size limit applies (film, APK ...). Never sent to WhatsApp.
    if (options.channelKind) content[CHANNEL_KIND] = options.channelKind;
    return sock.sendMessage(chatId, content, quoted);
}

module.exports = {
    MAX_MB,
    MAX_BYTES,
    VIDEO_MAX_MB,
    VIDEO_MAX_BYTES,
    streamToFile,
    ytDlpToFile,
    sendFile,
    removeQuiet,
    removeBase,
    tempBase,
    formatDuration,
    safeName,
    mb,
    pickHeight
};
