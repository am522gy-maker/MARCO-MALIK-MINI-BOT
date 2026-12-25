"use strict";

/*
 * Backup for the Spotify / SoundCloud commands (v3.3).
 *
 * Those commands rely on a free outside service that is often offline. When
 * it fails, the song is fetched with the bot's own downloader instead, so the
 * user still receives the audio.
 */

const fs = require("fs");
const axios = require("axios");
const big = require("./bigDownload");

async function byUrl(url) {
    const saved = await big.ytDlpToFile(url, "audio", { tag: "song" });
    return { localFile: saved.file, downloadUrl: "", title: "", artist: "", album: "", duration: "", thumbnail: "" };
}

async function byName(name) {
    const yts = require("yt-search");
    const found = await yts(`${name} audio`);
    const video = (found?.videos || []).find(v => v.seconds && v.seconds < 15 * 60) || found?.videos?.[0];
    if (!video) throw new Error("song not found");
    const saved = await require("./ytdl").downloadToFile(video.url, "audio", { seconds: video.seconds });
    return {
        localFile: saved.file,
        downloadUrl: "",
        title: video.title || name,
        artist: video.author?.name || "",
        album: "",
        duration: video.timestamp || "",
        thumbnail: video.thumbnail || ""
    };
}

// Runs the command's usual download; on failure uses the backup.
async function withFallback(primary, target, name) {
    try {
        return await primary();
    } catch (error) {
        console.error("[song] main source failed, using backup:", error.message);
        const isLink = /^https?:\/\//i.test(String(target));
        if (!isLink) return byName(String(target));
        if (!/spotify\.com/i.test(target)) {
            try {
                return await byUrl(target);
            } catch (second) {
                console.error("[song] direct download failed, searching by name:", second.message);
            }
        }
        // Protected tracks cannot be taken from the link itself: find the same song by name.
        let words = String(name || "").trim();
        if (!words) {
            try {
                words = new URL(target).pathname.split("/").filter(Boolean).slice(0, 2).join(" ").replace(/[-_]+/g, " ").replace(/\b\d+\b/g, "").trim();
            } catch { /* ignore */ }
        }
        if (!words || /spotify\.com/i.test(target) && !name) throw error;
        return byName(words);
    }
}

// Gives the command a readable stream, from the web link or the saved file.
async function openStream(apiData) {
    if (apiData?.localFile) {
        const stream = fs.createReadStream(apiData.localFile);
        stream.on("close", () => big.removeQuiet(apiData.localFile));
        return { data: stream };
    }
    return axios({ method: "get", url: apiData.downloadUrl, responseType: "stream", timeout: 600000 });
}

module.exports = { withFallback, openStream, byName, byUrl };
