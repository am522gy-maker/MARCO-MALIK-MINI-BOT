"use strict";

/*
 * Own backups for link downloaders (v3.3): Facebook, X / Twitter, Pinterest
 * and lyrics. The free outside services those commands use go offline often;
 * these fetch the media directly so the command still answers.
 */

const axios = require("axios");
const big = require("./bigDownload");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Downloads the video behind any public link and sends it. Returns true when sent.
async function sendVideoLink(sock, chatId, url, msg, caption) {
    let saved;
    try {
        saved = await big.ytDlpToFile(url, "video", { tag: "link" });
        await big.sendFile(sock, chatId, saved.file, { kind: "video", caption: caption || `📥 ${big.mb(saved.size)} MB`, quoted: msg });
        return true;
    } catch (error) {
        console.error("[link] direct download failed:", error.message);
        return false;
    } finally {
        if (saved?.file) big.removeQuiet(saved.file);
    }
}

function meta(html, name) {
    const tag = new RegExp(`<meta[^>]*(?:property|name)=["']${name}["'][^>]*>`, "i").exec(html)?.[0]
        || new RegExp(`<meta[^>]*content=["'][^"']*["'][^>]*(?:property|name)=["']${name}["'][^>]*>`, "i").exec(html)?.[0];
    const value = tag && /content=["']([^"']*)["']/i.exec(tag)?.[1];
    return value ? value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'") : "";
}

// Reads a public Pinterest pin page: { image | video, title, author }.
async function pinterestDirect(url) {
    const { data } = await axios.get(url, { timeout: 30000, maxRedirects: 8, headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" } });
    const html = String(data);
    const video = (html.match(/https:\/\/v1?\.pinimg\.com\/videos\/[^"\\]+?\.mp4/) || [])[0] || meta(html, "og:video");
    let image = meta(html, "og:image");
    if (image) {
        const original = image.replace(/\/\d+x\//, "/originals/");
        try {
            await axios.head(original, { timeout: 10000, headers: { "User-Agent": UA } });
            image = original;
        } catch { /* keep the standard size */ }
    }
    if (!video && !image) throw new Error("no media on this pin");
    return { video: video || undefined, image: image || undefined, title: meta(html, "og:title") || "Pinterest Pin", author: "" };
}

// Lyrics from lrclib.net (free, no key): [{ song, artist, lyrics }]
async function lyrics(query) {
    const { data } = await axios.get("https://lrclib.net/api/search", { params: { q: query }, timeout: 20000, headers: { "User-Agent": "3X-Legends-Bot/3.3" } });
    return (Array.isArray(data) ? data : [])
        .filter(r => r.plainLyrics)
        .map(r => ({ song: r.trackName || r.name, artist: r.artistName, lyrics: r.plainLyrics }));
}

module.exports = { sendVideoLink, pinterestDirect, lyrics };
