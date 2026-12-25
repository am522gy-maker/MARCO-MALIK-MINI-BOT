"use strict";

const WHATSAPP_HARD_MAX_MB = 2000;
const DEFAULT_VIDEO_MAX_MB = 2000;
const YTDLP_TIMEOUT_MS = 8 * 60 * 60 * 1000;

function readPositiveMB(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function getDownloadLimits(env = process.env) {
    const whatsappMb = Math.min(WHATSAPP_HARD_MAX_MB, readPositiveMB(env.MAX_UPLOAD_MB, WHATSAPP_HARD_MAX_MB));
    const videoMb = Math.min(whatsappMb, readPositiveMB(env.MAX_VIDEO_MB, DEFAULT_VIDEO_MAX_MB));
    return {
        whatsappMb,
        whatsappBytes: whatsappMb * 1024 * 1024,
        videoMb,
        videoBytes: videoMb * 1024 * 1024
    };
}

// Size limits for posts inside a WhatsApp CHANNEL, one per kind of content.
// A channel has no "send as file": a film or clip is a normal WhatsApp video,
// and WhatsApp's own limit for a video is 64 MB. A bigger video is accepted by
// the server without any error but shows as "You sent a channel update but
// your version of WhatsApp doesn't support it", so nothing above 64 MB is
// posted. Each kind has its own variable for anyone who wants another value.
const CHANNEL_DEFAULTS_MB = { video: 64, audio: 64, movie: 64, apk: 2000, image: 64, file: 2000 };
const CHANNEL_ENV = {
    video: "CHANNEL_VIDEO_MB",
    audio: "CHANNEL_AUDIO_MB",
    movie: "CHANNEL_MOVIE_MB",
    apk: "CHANNEL_APK_MB",
    image: "CHANNEL_IMAGE_MB",
    file: "CHANNEL_FILE_MB"
};

function getChannelLimits(env = process.env) {
    const top = getDownloadLimits(env).whatsappMb;
    const out = {};
    for (const kind of Object.keys(CHANNEL_DEFAULTS_MB)) {
        const mb = Math.min(top, readPositiveMB(env[CHANNEL_ENV[kind]], CHANNEL_DEFAULTS_MB[kind]));
        out[kind] = { mb, bytes: mb * 1024 * 1024 };
    }
    return out;
}

// A command marks what it is sending (for example "movie" or "apk") so the
// channel picks the right limit. The mark is a symbol, so WhatsApp never sees it.
const CHANNEL_KIND = Symbol.for("3x.channelKind");

module.exports = {
    CHANNEL_DEFAULTS_MB,
    CHANNEL_KIND,
    getChannelLimits,
    WHATSAPP_HARD_MAX_MB,
    DEFAULT_VIDEO_MAX_MB,
    YTDLP_TIMEOUT_MS,
    getDownloadLimits
};
