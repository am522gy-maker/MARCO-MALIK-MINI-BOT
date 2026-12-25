"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

const ffmpegPath = require("./ffmpegPath");
const { getTempDir } = require("./tempManager");

function ffmpeg(buffer, args = [], inputExt = "tmp", outputExt = "mp3") {
    return new Promise((resolve, reject) => {
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
            return reject(new Error("Invalid or empty media buffer."));
        }

        const id = crypto.randomBytes(8).toString("hex");
        const tempDir = getTempDir();

        const inputPath = path.join(
            tempDir,
            `convert_${id}.${String(inputExt).replace(/[^a-zA-Z0-9]/g, "") || "tmp"}`
        );

        const outputPath = path.join(
            tempDir,
            `convert_${id}.${String(outputExt).replace(/[^a-zA-Z0-9]/g, "") || "mp3"}`
        );

        let processHandle;
        let settled = false;

        const cleanup = async () => {
            await Promise.all(
                [inputPath, outputPath].map(async file => {
                    try {
                        await fs.promises.unlink(file);
                    } catch (_) {}
                })
            );
        };

        const fail = async error => {
            if (settled) return;
            settled = true;
            await cleanup();
            reject(error instanceof Error ? error : new Error(String(error)));
        };

        const succeed = async () => {
            if (settled) return;

            try {
                const result = await fs.promises.readFile(outputPath);

                if (!result.length) {
                    throw new Error("FFmpeg produced an empty output.");
                }

                settled = true;
                await cleanup();
                resolve(result);
            } catch (error) {
                await fail(error);
            }
        };

        (async () => {
            try {
                await fs.promises.mkdir(tempDir, { recursive: true });
                await fs.promises.writeFile(inputPath, buffer);

                processHandle = spawn(
                    ffmpegPath,
                    [
                        "-y",
                        "-i",
                        inputPath,
                        ...args,
                        outputPath
                    ],
                    { stdio: ["ignore", "ignore", "pipe"] }
                );

                let stderr = "";

                processHandle.stderr.on("data", chunk => {
                    stderr += chunk.toString();

                    if (stderr.length > 12000) {
                        stderr = stderr.slice(-12000);
                    }
                });

                processHandle.on("error", fail);

                processHandle.on("close", async code => {
                    if (code !== 0) {
                        return fail(
                            new Error(
                                `FFmpeg conversion failed (exit ${code}): ${stderr.slice(-2000)}`
                            )
                        );
                    }

                    await succeed();
                });
            } catch (error) {
                await fail(error);
            }
        })();
    });
}

function toAudio(buffer, ext = "mp4") {
    return ffmpeg(
        buffer,
        [
            "-vn",
            "-ac",
            "2",
            "-b:a",
            "128k",
            "-ar",
            "44100",
            "-f",
            "mp3"
        ],
        ext,
        "mp3"
    );
}

function toPTT(buffer, ext = "mp3") {
    return ffmpeg(
        buffer,
        [
            "-vn",
            "-c:a",
            "libopus",
            "-b:a",
            "128k",
            "-vbr",
            "on",
            "-compression_level",
            "10"
        ],
        ext,
        "opus"
    );
}

function toVideo(buffer, ext = "mp4") {
    return ffmpeg(
        buffer,
        [
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            "-ab",
            "128k",
            "-ar",
            "44100",
            "-crf",
            "32",
            "-preset",
            "slow"
        ],
        ext,
        "mp4"
    );
}

module.exports = {
    ffmpeg,
    toAudio,
    toPTT,
    toVideo
};
