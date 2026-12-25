"use strict";

/*
 * Reaction GIFs and anime pictures for .hug .kiss .cry .waifu and friends.
 * WhatsApp does not play raw .gif files, so each GIF is converted to a short
 * MP4 and sent with gifPlayback so it loops like a GIF in the chat.
 */

const axios = require("axios");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const ffmpeg = require("./ffmpegPath");

// nekos.best blocks requests that do not identify themselves.
const HEADERS = { "User-Agent": "3XLegendsBot/3.1 (WhatsApp bot; contact via GitHub marco-malik-tech-TEAM)" };

const GIFS = new Set(["lurk", "shoot", "sleep", "clap", "shrug", "stare", "wave", "poke", "confused", "smile", "peck", "wink", "sip", "blush", "smug", "tickle", "yeet", "think", "highfive", "feed", "wag", "bite", "teehee", "shocked", "bleh", "bored", "nom", "nya", "yawn", "facepalm", "cuddle", "kick", "happy", "carry", "hug", "kabedon", "baka", "bonk", "pat", "angry", "spin", "shake", "run", "nod", "nope", "kiss", "dance", "punch", "handshake", "slap", "cry", "lappillow", "pout", "blowkiss", "handhold", "salute", "thumbsup", "laugh", "tableflip"]);
const PICTURES = new Set(["neko", "waifu", "husbando", "kitsune"]);

// Commands that have no category of their own use the closest one.
const ALIAS = {
    thinking: "think", kill: "shoot", stab: "punch", spank: "slap", throw: "yeet", lick: "nom", bully: "baka",
    glomp: "hug", comfort: "pat", boop: "poke", nervous: "shake", scream: "shocked", shy: "blush",
    embarrassed: "blush", excited: "happy", fear: "shocked", surprised: "shocked", tired: "yawn", sad: "cry",
    love: "blowkiss", peace: "thumbsup", victory: "salute", point: "stare", cringe: "nope",
    shinobu: "waifu", megumin: "waifu", awoo: "kitsune", husby: "husbando"
};

function resolve(name) {
    const key = String(name || "").toLowerCase().replace(/[^a-z]/g, "");
    const mapped = ALIAS[key] || key;
    if (GIFS.has(mapped) || PICTURES.has(mapped)) return mapped;
    return null;
}

async function fetchUrl(name) {
    const category = resolve(name);
    if (!category) throw new Error(`No reaction is available for "${name}".`);

    const { data } = await axios.get(`https://nekos.best/api/v2/${category}`, { timeout: 15000, headers: HEADERS });
    const url = data?.results?.[0]?.url;
    if (!url) throw new Error("The reaction service returned nothing.");
    return { url, isGif: GIFS.has(category) };
}

function gifToMp4(gif) {
    const base = path.join(os.tmpdir(), `react-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const input = `${base}.gif`;
    const output = `${base}.mp4`;
    fs.writeFileSync(input, gif);

    return new Promise((resolve, reject) => {
        execFile(ffmpeg, [
            "-y", "-i", input, "-movflags", "faststart", "-pix_fmt", "yuv420p",
            "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-an", output
        ], { timeout: 60000 }, error => {
            try {
                if (error) return reject(new Error("could not convert the GIF"));
                resolve(fs.readFileSync(output));
            } catch (e) {
                reject(e);
            } finally {
                for (const file of [input, output]) {
                    try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
                }
            }
        });
    });
}

/**
 * Sends a reaction GIF (or anime picture) into a chat.
 * Throws when the service is down so the caller can fall back to plain text.
 */
async function sendReaction(sock, chatId, msg, name, caption, mentions = []) {
    const { url, isGif } = await fetchUrl(name);
    const res = await axios.get(url, { responseType: "arraybuffer", timeout: 30000, headers: HEADERS });
    const file = Buffer.from(res.data);
    const extra = { ...(caption ? { caption } : {}), ...(mentions.length ? { mentions } : {}) };

    if (!isGif) {
        return sock.sendMessage(chatId, { image: file, ...extra }, { quoted: msg });
    }

    const video = await gifToMp4(file);
    return sock.sendMessage(chatId, { video, gifPlayback: true, mimetype: "video/mp4", ...extra }, { quoted: msg });
}

module.exports = { sendReaction, fetchUrl, resolve };
