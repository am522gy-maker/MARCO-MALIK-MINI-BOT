"use strict";

const fs = require("fs");
const { execSync } = require("child_process");

function findFFmpeg() {
    // 1. Check the system PATH.
    try {
        const result = execSync("which ffmpeg", {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"]
        }).trim();

        if (result && fs.existsSync(result)) {
            return result;
        }
    } catch (_) {}

    // 2. Check common system locations.
    const systemPaths = [
        "/usr/bin/ffmpeg",
        "/usr/local/bin/ffmpeg"
    ];

    for (const filePath of systemPaths) {
        if (fs.existsSync(filePath)) {
            return filePath;
        }
    }

    // 3. Check the ffmpeg-static dependency.
    try {
        const staticPath = require("ffmpeg-static");

        if (staticPath && fs.existsSync(staticPath)) {
            return staticPath;
        }
    } catch (_) {}

    // 4. Last resort: use the executable available on PATH.
    return "ffmpeg";
}

module.exports = findFFmpeg();
