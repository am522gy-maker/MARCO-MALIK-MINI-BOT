"use strict";

const axios = require("axios");
const FormData = require("form-data");
const config = require("../config/config");
const { getMediaTarget, download } = require("../utils/media");

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 90000;

const say = (sock, from, msg, text) =>
    sock.sendMessage(from, { text }, { quoted: msg });

async function grab(sock, from, msg, kinds, label, cmd) {
    const target = getMediaTarget(msg);

    if (!target || !kinds.includes(target.kind)) {
        await say(
            sock,
            from,
            msg,
            `❌ Reply to ${label} with *${config.PREFIX}${cmd}*.`
        );
        return null;
    }

    const buffer = await download(sock, target);

    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error("WhatsApp media download returned an empty file.");
    }

    return { target, buffer };
}

function safeExtension(mimetype) {
    const raw = String(mimetype || "application/octet-stream")
        .split(";")[0]
        .split("/")[1] || "bin";

    return raw.replace(/[^a-zA-Z0-9.+-]/g, "") || "bin";
}

function makeFilename(node, mimetype) {
    const supplied = String(node?.fileName || "").trim();

    if (supplied) {
        return supplied.replace(/[\\/\0]/g, "_");
    }

    return `legends_${Date.now()}.${safeExtension(mimetype)}`;
}

async function uploadToCatbox(buffer, filename, mimetype) {
    const form = new FormData();

    form.append("reqtype", "fileupload");
    form.append("fileToUpload", buffer, {
        filename,
        contentType: mimetype
    });

    const response = await axios.post(
        "https://catbox.moe/user/api.php",
        form,
        {
            headers: {
                ...form.getHeaders(),
                "User-Agent": "Mozilla/5.0 3X-LEGENDS-MINI-BOT"
            },
            timeout: UPLOAD_TIMEOUT_MS,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            responseType: "text",
            transformResponse: [data => data]
        }
    );

    const url = String(response.data || "").trim();

    if (!/^https?:\/\//i.test(url)) {
        throw new Error(
            `Catbox rejected the upload: ${url.slice(0, 250) || `HTTP ${response.status}`}`
        );
    }

    return { url, host: "Catbox" };
}

async function uploadToUguu(buffer, filename, mimetype) {
    const form = new FormData();

    form.append("files[]", buffer, {
        filename,
        contentType: mimetype
    });

    const response = await axios.post(
        "https://uguu.se/upload.php",
        form,
        {
            headers: {
                ...form.getHeaders(),
                "User-Agent": "Mozilla/5.0 3X-LEGENDS-MINI-BOT"
            },
            timeout: UPLOAD_TIMEOUT_MS,
            maxBodyLength: Infinity,
            maxContentLength: Infinity
        }
    );

    const url = response.data?.files?.[0]?.url;

    if (
        response.data?.success !== true ||
        !/^https?:\/\//i.test(String(url || ""))
    ) {
        throw new Error("Uguu did not return a valid hosted file URL.");
    }

    return { url, host: "Uguu" };
}

async function uploadToTmpfiles(buffer, filename, mimetype) {
    // tmpfiles.org accepts files up to 100 MB and keeps them for about an hour.
    if (buffer.length > 100 * 1024 * 1024) {
        throw new Error("tmpfiles.org only accepts files up to 100 MB.");
    }

    const form = new FormData();

    form.append("file", buffer, {
        filename,
        contentType: mimetype
    });

    const response = await axios.post(
        "https://tmpfiles.org/api/v1/upload",
        form,
        {
            headers: {
                ...form.getHeaders(),
                "User-Agent": "Mozilla/5.0 3X-LEGENDS-MINI-BOT"
            },
            timeout: UPLOAD_TIMEOUT_MS,
            maxBodyLength: Infinity,
            maxContentLength: Infinity
        }
    );

    const page = String(response.data?.data?.url || "");

    if (
        response.data?.status !== "success" ||
        !/^https?:\/\//i.test(page)
    ) {
        throw new Error("tmpfiles.org did not return a valid file URL.");
    }

    // The API returns a preview page. Adding /dl/ gives the direct file link.
    const direct = page
        .replace(/^http:\/\//i, "https://")
        .replace(
            /tmpfiles\.org\/(?!dl\/)/i,
            "tmpfiles.org/dl/"
        );

    return {
        url: direct,
        host: "tmpfiles.org",
        note: "This link expires after about 1 hour."
    };
}

const NETWORK_ERROR_CODES = new Set([
    "ECONNRESET",
    "ETIMEDOUT",
    "ECONNABORTED",
    "EAI_AGAIN",
    "ENOTFOUND",
    "ECONNREFUSED",
    "EPIPE"
]);

// A single dropped connection or DNS hiccup should not fail the upload,
// so network-level errors (no reply from the server at all) get one retry.
async function withRetry(task) {
    try {
        return await task();
    } catch (error) {
        if (
            error.response ||
            !NETWORK_ERROR_CODES.has(error.code)
        ) {
            throw error;
        }

        await new Promise(resolve => setTimeout(resolve, 1500));

        return task();
    }
}

function shortError(error) {
    const detail =
        error.response?.data?.message ||
        (typeof error.response?.data === "string"
            ? error.response.data
            : "") ||
        error.message ||
        "Unknown error";

    const status = error.response?.status
        ? ` (HTTP ${error.response.status})`
        : "";

    return `${String(detail).replace(/\s+/g, " ").slice(0, 120)}${status}`;
}

async function uploadFile(buffer, filename, mimetype) {
    const hosts = [
        ["Catbox", uploadToCatbox],
        ["Uguu", uploadToUguu],
        ["tmpfiles.org", uploadToTmpfiles]
    ];

    const errors = [];

    for (const [label, upload] of hosts) {
        try {
            return await withRetry(() =>
                upload(buffer, filename, mimetype)
            );
        } catch (error) {
            errors.push(`${label}: ${shortError(error)}`);
        }
    }

    throw new Error(errors.join(" | "));
}

module.exports = [
    {
        name: "sticker",
        aliases: ["s", "stiker"],

        async execute(sock, from, args, msg) {
            try {
                const g = await grab(
                    sock,
                    from,
                    msg,
                    ["image", "video"],
                    "a photo (or short video)",
                    "sticker"
                );

                if (!g) return;

                if (g.target.kind === "video") {
                    return say(
                        sock,
                        from,
                        msg,
                        "❌ Video stickers need extra software that this free server does not have. Please use a photo."
                    );
                }

                const {
                    Sticker,
                    StickerTypes
                } = require("wa-sticker-formatter");

                const sticker = new Sticker(g.buffer, {
                    pack: args.join(" ") || config.BOT_NAME,
                    author: config.OWNER_NAME,
                    type: StickerTypes.FULL,
                    quality: 70
                });

                await sock.sendMessage(
                    from,
                    await sticker.toMessage(),
                    { quoted: msg }
                );
            } catch (error) {
                console.error("[3X] sticker failed:", error);

                await say(
                    sock,
                    from,
                    msg,
                    `❌ Could not make the sticker: ${error.message}`
                );
            }
        }
    },

    {
        name: "toimg",
        aliases: ["toimage", "photo"],

        async execute(sock, from, args, msg) {
            try {
                const g = await grab(
                    sock,
                    from,
                    msg,
                    ["sticker"],
                    "a sticker",
                    "toimg"
                );

                if (!g) return;

                if (g.target.node.isAnimated) {
                    return say(
                        sock,
                        from,
                        msg,
                        "❌ Animated stickers can't be converted to a photo."
                    );
                }

                const png = await require("sharp")(
                    g.buffer
                ).png().toBuffer();

                await sock.sendMessage(
                    from,
                    { image: png, caption: "✅ Done" },
                    { quoted: msg }
                );
            } catch (error) {
                console.error("[3X] toimg failed:", error);

                await say(
                    sock,
                    from,
                    msg,
                    `❌ Could not convert that sticker: ${error.message}`
                );
            }
        }
    },

    {
        name: "blur",

        async execute(sock, from, args, msg) {
            try {
                const g = await grab(
                    sock,
                    from,
                    msg,
                    ["image"],
                    "a photo",
                    "blur"
                );

                if (!g) return;

                const level = Math.min(
                    Math.max(parseInt(args[0], 10) || 12, 1),
                    60
                );

                const output = await require("sharp")(
                    g.buffer
                ).blur(level).jpeg().toBuffer();

                await sock.sendMessage(
                    from,
                    {
                        image: output,
                        caption: `🌫️ Blur ${level}`
                    },
                    { quoted: msg }
                );
            } catch (error) {
                console.error("[3X] blur failed:", error);

                await say(
                    sock,
                    from,
                    msg,
                    `❌ Could not blur that photo: ${error.message}`
                );
            }
        }
    },

    {
        name: "grayscale",
        aliases: ["bw", "greyscale"],

        async execute(sock, from, args, msg) {
            try {
                const g = await grab(
                    sock,
                    from,
                    msg,
                    ["image"],
                    "a photo",
                    "grayscale"
                );

                if (!g) return;

                const output = await require("sharp")(
                    g.buffer
                ).grayscale().jpeg().toBuffer();

                await sock.sendMessage(
                    from,
                    {
                        image: output,
                        caption: "⚫⚪ Black & white"
                    },
                    { quoted: msg }
                );
            } catch (error) {
                console.error("[3X] grayscale failed:", error);

                await say(
                    sock,
                    from,
                    msg,
                    `❌ Could not edit that photo: ${error.message}`
                );
            }
        }
    },

    {
        name: "invert",
        aliases: ["negative"],

        async execute(sock, from, args, msg) {
            try {
                const g = await grab(
                    sock,
                    from,
                    msg,
                    ["image"],
                    "a photo",
                    "invert"
                );

                if (!g) return;

                const output = await require("sharp")(
                    g.buffer
                ).negate().jpeg().toBuffer();

                await sock.sendMessage(
                    from,
                    {
                        image: output,
                        caption: "🎞️ Negative"
                    },
                    { quoted: msg }
                );
            } catch (error) {
                console.error("[3X] invert failed:", error);

                await say(
                    sock,
                    from,
                    msg,
                    `❌ Could not edit that photo: ${error.message}`
                );
            }
        }
    },

    {
        name: "tourl",
        aliases: ["upload", "url"],

        async execute(sock, from, args, msg) {
            try {
                const g = await grab(
                    sock,
                    from,
                    msg,
                    [
                        "image",
                        "video",
                        "audio",
                        "sticker",
                        "document"
                    ],
                    "a file",
                    "tourl"
                );

                if (!g) return;

                if (g.buffer.length > MAX_UPLOAD_BYTES) {
                    throw new Error(
                        "The file is larger than the 200 MB upload limit."
                    );
                }

                const mimetype =
                    g.target.node.mimetype ||
                    "application/octet-stream";

                const filename = makeFilename(
                    g.target.node,
                    mimetype
                );

                const hosted = await uploadFile(
                    g.buffer,
                    filename,
                    mimetype
                );

                return say(
                    sock,
                    from,
                    msg,
                    `🔗 *Your link (${hosted.host}):*\n${hosted.url}` +
                    (hosted.note ? `\n\n_${hosted.note}_` : "")
                );
            } catch (error) {
                console.error(
                    "[3X] tourl upload failed:",
                    error
                );

                return say(
                    sock,
                    from,
                    msg,
                    `❌ *Upload failed*\n${error.message || "Unknown error"}`
                );
            }
        }
    }
];
