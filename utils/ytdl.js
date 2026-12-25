"use strict";

"use strict";

/*
 * One shared YouTube downloader for every play / song / video command.
 *
 * Attempts run in PARALLEL where it helps (the fastest working source wins,
 * so one dead/sleeping API can no longer make the user wait a minute):
 *   1. Your own service (YT_API_AUDIO / YT_API_VIDEO, use {url} for the link)
 *   2. yt-dlp installed on the server (the Dockerfile installs it). When a
 *      cookies.txt sits in the data folder it is used automatically — that is
 *      what stops YouTube's "Sign in to confirm you're not a bot" block on
 *      datacenter servers (Railway etc.).
 *   3. Public download services (dead ones are skipped quickly)
 *   4. YouTube directly (often blocked on free servers)
 *
 * Size limit: WhatsApp's own 2 GB ceiling (2000 MB) unless the caller passes
 * a smaller maxBytes. Nothing is held with a 90 MB cap any more.
 */

const axios = require("axios");
const yts = require("yt-search");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const { getDownloadLimits } = require("./downloadLimits");
const DEFAULT_MAX_BYTES = getDownloadLimits().whatsappBytes; // 2000 MB

const AUDIO_PROVIDERS = [
    u => `https://apissupreme.vercel.app/media/ytmp3?apikey=supreme&url=${u}`,
    u => `https://api.siputzx.my.id/api/d/ytmp3?url=${u}`,
    u => `https://api.giftedtech.co.ke/api/download/ytmp3?apikey=gifted&url=${u}`,
    u => `https://apis.davidcyriltech.my.id/youtube/mp3?url=${u}`,
    u => `https://api.vreden.my.id/api/ytmp3?url=${u}`,
    u => `https://api.ryzendesu.vip/api/downloader/ytmp3?url=${u}`
];

const VIDEO_PROVIDERS = [
    u => `https://apissupreme.vercel.app/media/ytmp4?apikey=supreme&url=${u}`,
    u => `https://api.siputzx.my.id/api/d/ytmp4?url=${u}`,
    u => `https://api.giftedtech.co.ke/api/download/ytmp4?apikey=gifted&url=${u}`,
    u => `https://apis.davidcyriltech.my.id/youtube/mp4?url=${u}`,
    u => `https://api.vreden.my.id/api/ytmp4?url=${u}`,
    u => `https://api.ryzendesu.vip/api/downloader/ytmp4?url=${u}`
];

function youtubeId(text) {
    const m = String(text || "").match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{11})/i);
    return m ? m[1] : null;
}

async function findVideo(query) {
    const id = youtubeId(query);

    if (id) {
        const url = `https://www.youtube.com/watch?v=${id}`;
        try {
            const info = await yts({ videoId: id });
            if (info?.title) return { ...info, url };
        } catch { /* fall through */ }
        return { url, videoId: id, title: "YouTube", seconds: 0 };
    }

    const result = await yts(String(query));
    const video = result?.videos?.find(v => v?.url && v?.title);
    if (!video) throw new Error("No result was found on YouTube.");
    return video;
}

function providerList(kind) {
    const custom = kind === "audio" ? process.env.YT_API_AUDIO : process.env.YT_API_VIDEO;
    const list = kind === "audio" ? [...AUDIO_PROVIDERS] : [...VIDEO_PROVIDERS];
    if (custom && custom.includes("{url}")) list.unshift(u => custom.replace("{url}", u));
    return list;
}

// Finds the download link inside whatever JSON a provider sends back.
function pickMediaUrl(data) {
    const found = [];
    const walk = (node, key) => {
        if (typeof node === "string") {
            if (/^https?:\/\//i.test(node.trim())) found.push({ key: String(key || "").toLowerCase(), url: node.trim() });
        } else if (Array.isArray(node)) {
            node.forEach(item => walk(item, key));
        } else if (node && typeof node === "object") {
            for (const [k, v] of Object.entries(node)) walk(v, k);
        }
    };
    walk(data, "");

    const bad = /\.(jpe?g|png|webp|gif)(\?|$)|ytimg\.com|thumb|cover|poster|image|youtube\.com\/watch|youtu\.be\//i;
    const good = found.filter(f => !bad.test(f.url) && !bad.test(f.key));
    const rank = f =>
        /download|^dl$|dlink/.test(f.key) ? 0 :
        /mp3|mp4|audio|video|media|file/.test(f.key) ? 1 :
        /url|link/.test(f.key) ? 2 : 3;
    good.sort((a, b) => rank(a) - rank(b));
    return good[0]?.url || null;
}

async function fetchFile(link, maxBytes) {
    const res = await axios.get(link, {
        responseType: "stream",
        timeout: 180000,
        maxRedirects: 5,
        headers: { "User-Agent": UA }
    });

    const type = String(res.headers["content-type"] || "").toLowerCase();
    if (/text\/html|application\/json/.test(type)) {
        res.data.destroy();
        throw new Error("the link was a web page, not a file");
    }

    const chunks = [];
    let size = 0;
    for await (const chunk of res.data) {
        size += chunk.length;
        if (size > maxBytes) {
            res.data.destroy();
            throw new Error(`the file is larger than ${Math.round(maxBytes / 1048576)} MB`);
        }
        chunks.push(chunk);
    }
    if (size < 20000) throw new Error("the file was empty or too small");
    return Buffer.concat(chunks, size);
}

function run(bin, args, timeout) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) return reject(new Error(String(stderr || error.message).split("\n").filter(Boolean).pop() || error.message));
            resolve(stdout);
        });
    });
}

async function viaYtDlp(videoUrl, kind, maxBytes) {
    const base = path.join(os.tmpdir(), `ytdl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const out = `${base}.${kind === "audio" ? "mp3" : "mp4"}`;
    const args = ["--no-playlist", "--no-warnings", "--quiet", "--max-filesize", String(maxBytes), "-o", `${base}.%(ext)s`, ...cookieArgs()];

    if (kind === "audio") args.push("-x", "--audio-format", "mp3", "--audio-quality", "128K");
    else args.push("-f", "best[ext=mp4][height<=480]/best[height<=480]/best", "--merge-output-format", "mp4");

    try {
        await run("yt-dlp", [...args, videoUrl], 240000);
        if (!fs.existsSync(out)) throw new Error("yt-dlp produced no file");
        const buffer = fs.readFileSync(out);
        if (buffer.length < 20000) throw new Error("yt-dlp produced an empty file");
        return buffer;
    } finally {
        for (const ext of ["mp3", "mp4", "webm", "m4a", "part"]) {
            try { fs.rmSync(`${base}.${ext}`, { force: true }); } catch { /* ignore */ }
        }
    }
}

// Optional YouTube cookies: DATA_DIR/cookies.txt (Netscape format). This is
// the reliable fix for YouTube's bot check on cloud servers.
function cookieArgs() {
    const files = [];
    if (process.env.YT_COOKIES_FILE) files.push(process.env.YT_COOKIES_FILE);
    try {
        const { DATA_DIR } = require("../panel/paths");
        files.push(path.join(DATA_DIR, "cookies.txt"));
    } catch { /* ignore */ }
    files.push(path.join(__dirname, "..", "cookies.txt"));
    for (const f of files) {
        try { if (fs.existsSync(f) && fs.statSync(f).size > 20) return ["--cookies", f]; } catch { /* ignore */ }
    }
    return [];
}

// Turn raw engine errors into one clear, professional message for the user.
function friendlyError(errors) {
    const joined = (errors || []).join(" | ");
    if (/Sign in to confirm|not a bot/i.test(joined)) {
        return "YouTube is blocking downloads from this server right now (bot check). Please try again in a few minutes — if it keeps happening, add a YouTube cookies.txt file in the bot's data folder (see README_DOWNLOADS.md).";
    }
    if (/larger than|WhatsApp allows|2000 MB/i.test(joined)) {
        return "This file is bigger than WhatsApp's 2000 MB limit, so it cannot be sent. Try a shorter video or the audio version.";
    }
    if (/yt-dlp: .*(ENOENT|not found)/i.test(joined)) {
        return "The downloader (yt-dlp) is not installed on this server and the backup services did not answer. Deploy the bot with its Dockerfile so yt-dlp is installed, then try again.";
    }
    return "Every download source is busy or blocked right now. Please try again in a minute, or send the YouTube link directly.";
}

// Run async attempts in parallel; the first success wins, the rest are ignored.
// Rejects with every error message when all attempts fail.
function raceAttempts(tasks) {
    return new Promise((resolve, reject) => {
        let pending = tasks.length;
        const errs = [];
        if (!pending) return reject(new Error("no sources configured"));
        for (const t of tasks) {
            Promise.resolve()
                .then(t.run)
                .then(resolve)
                .catch(e => {
                    errs.push(`${t.name}: ${e?.message || e}`);
                    if (--pending === 0) reject(Object.assign(new Error(errs.join(" | ")), { details: errs }));
                });
        }
    });
}

async function providerLink(build, encoded) {
    const requestUrl = build(encoded);
    const host = new URL(requestUrl).hostname;
    const res = await axios.get(requestUrl, {
        timeout: 25000,
        headers: { "User-Agent": UA, Accept: "application/json, */*" }
    });
    const link = pickMediaUrl(res.data);
    if (!link) throw new Error("no download link in the reply");
    return { link, host };
}

async function viaYtdlCore(videoUrl, kind, maxBytes) {
    const ytdl = require("@distube/ytdl-core");
    const stream = kind === "audio"
        ? ytdl(videoUrl, { filter: "audioonly", quality: "highestaudio" })
        : ytdl(videoUrl, { filter: "audioandvideo", quality: "lowest" });

    const chunks = [];
    let size = 0;
    for await (const chunk of stream) {
        size += chunk.length;
        if (size > maxBytes) { stream.destroy(); throw new Error("the file is too large"); }
        chunks.push(chunk);
    }
    if (size < 20000) throw new Error("YouTube returned an empty file");
    return Buffer.concat(chunks, size);
}

/**
 * Downloads a YouTube link as a Buffer.
 * kind: "audio" (mp3) or "video" (mp4)
 */
async function download(videoUrl, kind = "audio", options = {}) {
    const maxBytes = options.maxBytes || DEFAULT_MAX_BYTES;
    const encoded = encodeURIComponent(videoUrl);
    const tasks = providerList(kind).map(build => ({
        name: "provider",
        run: async () => {
            const { link, host } = await providerLink(build, encoded).catch(e => { e.host = "provider"; throw e; });
            let lastError;
            for (let attempt = 0; attempt < 3; attempt++) {
                try { return await fetchFile(link, maxBytes); }
                catch (error) {
                    lastError = error;
                    if (!/web page/.test(error.message)) break;
                    await new Promise(resolve => setTimeout(resolve, 4000));
                }
            }
            throw lastError;
        }
    }));
    tasks.push({ name: "yt-dlp", run: () => viaYtDlp(videoUrl, kind, maxBytes) });
    tasks.push({ name: "youtube", run: () => viaYtdlCore(videoUrl, kind, maxBytes) });

    try {
        return await raceAttempts(tasks);
    } catch (error) {
        console.log(`[YT ${kind}] every source failed -> ${error.message}`);
        throw new Error(friendlyError(error.details || [error.message]));
    }
}


/**
 * v3.2: downloads a YouTube link straight to a file on disk (no size held in
 * memory, no duration limit). Returns { file, size }. Delete the file after use.
 * Limit: WhatsApp's own 2 GB ceiling.
 */
async function downloadToFile(videoUrl, kind = "audio", options = {}) {
    const big = require("./bigDownload");
    const ext = kind === "audio" ? "mp3" : "mp4";
    const maxBytes = kind === "video" ? big.VIDEO_MAX_BYTES : big.MAX_BYTES;

    const encoded = encodeURIComponent(videoUrl);
    const viaProvider = build => async () => {
        const { link } = await providerLink(build, encoded);
        let lastError;
        for (let attempt = 0; attempt < 3; attempt++) {
            try { return await big.streamToFile(link, { ext, tag: "yt", maxBytes }); }
            catch (error) {
                lastError = error;
                if (!/web page/.test(error.message)) break;
                await new Promise(r => setTimeout(r, 4000));
            }
        }
        throw lastError;
    };

    const tasks = [];
    // 1. Your own service first, when set.
    const custom = kind === "audio" ? process.env.YT_API_AUDIO : process.env.YT_API_VIDEO;
    if (custom && custom.includes("{url}")) tasks.push({ name: "custom", run: viaProvider(u => custom.replace("{url}", u)) });
    // 2. yt-dlp handles long videos (2-4 hours) best.
    tasks.push({ name: "yt-dlp", run: () => big.ytDlpToFile(videoUrl, kind, { seconds: options.seconds, tag: "yt", maxBytes }) });
    // 3. Public services (in parallel — the fastest working one wins).
    for (const build of (kind === "audio" ? AUDIO_PROVIDERS : VIDEO_PROVIDERS)) tasks.push({ name: "provider", run: viaProvider(build) });
    // 4. YouTube directly, streamed to disk.
    tasks.push({
        name: "youtube",
        run: async () => {
            const ytdlCore = require("@distube/ytdl-core");
            const out = `${big.tempBase("ytc")}.${kind === "audio" ? "m4a" : "mp4"}`;
            const stream = kind === "audio"
                ? ytdlCore(videoUrl, { filter: "audioonly", quality: "highestaudio" })
                : ytdlCore(videoUrl, { filter: "audioandvideo", quality: "highest" });
            try {
                await new Promise((resolve, reject) => {
                    const file = fs.createWriteStream(out);
                    let size = 0;
                    stream.on("data", c => { size += c.length; if (size > maxBytes) stream.destroy(new Error(`the file is larger than ${big.mb(maxBytes)} MB`)); });
                    stream.on("error", reject);
                    file.on("error", reject);
                    file.on("finish", resolve);
                    stream.pipe(file);
                });
                const size = fs.statSync(out).size;
                if (size < 20000) throw new Error("YouTube returned an empty file");
                return { file: out, size };
            } catch (e) {
                big.removeQuiet(out);
                throw e;
            }
        }
    });

    try {
        return await raceAttempts(tasks);
    } catch (error) {
        console.log(`[YT ${kind} file] every source failed -> ${error.message}`);
        throw new Error(friendlyError(error.details || [error.message]));
    }
}

function safeName(title, fallback = "file") {
    return String(title || fallback).replace(/[<>:"/\\|?*\x00-\x1F]/g, "").trim().slice(0, 80) || fallback;
}

module.exports = { findVideo, download, downloadToFile, youtubeId, safeName, pickMediaUrl, friendlyError, raceAttempts, DEFAULT_MAX_BYTES };
