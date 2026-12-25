"use strict";

const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const ffmpegPath = require("./ffmpegPath");
const { getTempDir } = require("./tempManager");

function run(command) {
    return new Promise((resolve, reject) => {
        exec(
            command,
            { maxBuffer: 100 * 1024 * 1024 },
            (error, stdout, stderr) => {
                if (error) {
                    error.ffmpegStderr = stderr || "";
                    return reject(error);
                }
                resolve(stdout);
            }
        );
    });
}

function tmp(suffix, timestamp) {
    return path.join(
        getTempDir(),
        `webp_${timestamp}${suffix}`
    );
}

async function loadWebP(webpBuffer) {
    const { Image } = require("node-webpmux");

    await Image.initLib();

    const img = new Image();
    await img.load(webpBuffer);

    const frameCount = Array.isArray(img.frames)
        ? img.frames.length
        : 0;

    return {
        img,
        isAnimated: frameCount > 0,
        frameCount
    };
}

async function webp2png(webpBuffer) {
    const timestamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const inputPath = tmp("_in.webp", timestamp);
    const outputPath = tmp("_out.png", timestamp);

    try {
        fs.writeFileSync(inputPath, webpBuffer);

        await run(
            `"${ffmpegPath}" -y -i "${inputPath}" -frames:v 1 "${outputPath}"`
        );

        if (!fs.existsSync(outputPath)) {
            throw new Error("PNG output not produced");
        }

        return fs.readFileSync(outputPath);
    } catch (error) {
        console.error("[webp2png]", error.message);
        throw error;
    } finally {
        for (const file of [inputPath, outputPath]) {
            try {
                fs.unlinkSync(file);
            } catch (_) {}
        }
    }
}

async function collectRawFrames(img, frameCount) {
    if (frameCount === 0) {
        return {
            rgba: await img.getImageData(),
            count: 1
        };
    }

    const buffers = [];

    for (let i = 0; i < frameCount; i++) {
        buffers.push(await img.getFrameData(i));
    }

    return {
        rgba: Buffer.concat(buffers),
        count: frameCount
    };
}

function getFrameRate(img, frameCount) {
    let fps = 15;

    if (frameCount > 0 && img.frames[0].delay) {
        fps = Math.round(1000 / img.frames[0].delay);
        fps = Math.max(10, Math.min(30, fps));
    }

    return fps;
}

async function webp2mp4(webpBuffer) {
    const timestamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const rawPath = tmp("_rgba.bin", timestamp);
    const outputPath = tmp("_out.mp4", timestamp);

    try {
        const { img, frameCount } = await loadWebP(webpBuffer);

        const width = img.width;
        const height = img.height;

        const { rgba } = await collectRawFrames(img, frameCount);

        fs.writeFileSync(rawPath, rgba);

        const fps = getFrameRate(img, frameCount);

        const command =
            `"${ffmpegPath}" -y ` +
            `-f rawvideo -pix_fmt rgba ` +
            `-video_size ${width}x${height} ` +
            `-framerate ${fps} -i "${rawPath}" ` +
            `-vf "scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,` +
            `pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black" ` +
            `-c:v libx264 -pix_fmt yuv420p ` +
            `-movflags +faststart "${outputPath}"`;

        await run(command);

        if (!fs.existsSync(outputPath)) {
            throw new Error("MP4 output not produced");
        }

        const buffer = fs.readFileSync(outputPath);

        if (!buffer.length) {
            throw new Error("MP4 buffer is empty");
        }

        return buffer;
    } catch (error) {
        console.error("[webp2mp4]", error.message);
        throw error;
    } finally {
        for (const file of [rawPath, outputPath]) {
            try {
                fs.unlinkSync(file);
            } catch (_) {}
        }
    }
}

async function webp2gif(webpBuffer) {
    const timestamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const rawPath = tmp("_rgba.bin", timestamp);
    const palettePath = tmp("_pal.png", timestamp);
    const outputPath = tmp("_out.gif", timestamp);

    try {
        const { img, frameCount } = await loadWebP(webpBuffer);

        const width = img.width;
        const height = img.height;

        const { rgba } = await collectRawFrames(img, frameCount);

        fs.writeFileSync(rawPath, rgba);

        const fps = getFrameRate(img, frameCount);

        const input =
            `"${ffmpegPath}" -y ` +
            `-f rawvideo -pix_fmt rgba ` +
            `-video_size ${width}x${height} ` +
            `-framerate ${fps} -i "${rawPath}" `;

        await run(
            input +
            `-vf "scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,` +
            `pad=512:512:(ow-iw)/2:(oh-ih)/2,palettegen" "${palettePath}"`
        );

        await run(
            input +
            `-i "${palettePath}" ` +
            `-filter_complex "scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,` +
            `pad=512:512:(ow-iw)/2:(oh-ih)/2[x];` +
            `[x][1:v]paletteuse=dither=bayer:bayer_scale=5" ` +
            `-loop 0 "${outputPath}"`
        );

        if (!fs.existsSync(outputPath)) {
            throw new Error("GIF output not produced");
        }

        const buffer = fs.readFileSync(outputPath);

        if (!buffer.length) {
            throw new Error("GIF buffer is empty");
        }

        return buffer;
    } catch (error) {
        console.error("[webp2gif]", error.message);
        throw error;
    } finally {
        for (const file of [rawPath, palettePath, outputPath]) {
            try {
                fs.unlinkSync(file);
            } catch (_) {}
        }
    }
}

module.exports = {
    webp2png,
    webp2gif,
    webp2mp4
};
