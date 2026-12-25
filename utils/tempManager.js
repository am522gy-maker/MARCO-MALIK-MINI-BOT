"use strict";

const fs = require("fs");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const TEMP_DIR = path.join(PROJECT_ROOT, "temp");

function initializeTempSystem() {
    const tempDirAbsolute = path.resolve(TEMP_DIR);

    process.env.TMPDIR = tempDirAbsolute;
    process.env.TMP = tempDirAbsolute;
    process.env.TEMP = tempDirAbsolute;

    if (!fs.existsSync(TEMP_DIR)) {
        fs.mkdirSync(TEMP_DIR, { recursive: true });
    }

    return TEMP_DIR;
}

function getTempDir() {
    if (!fs.existsSync(TEMP_DIR)) {
        fs.mkdirSync(TEMP_DIR, { recursive: true });
    }

    return TEMP_DIR;
}

function createTempFilePath(prefix = "temp", extension = "tmp") {
    const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, "_");
    const safeExtension = String(extension).replace(/[^a-zA-Z0-9]/g, "");

    const filename = `${safePrefix}_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2)}.${safeExtension || "tmp"}`;

    return path.join(getTempDir(), filename);
}

function deleteTempFile(filePath) {
    try {
        if (!filePath || !fs.existsSync(filePath)) {
            return false;
        }

        const resolvedPath = path.resolve(filePath);
        const tempRoot = path.resolve(TEMP_DIR) + path.sep;

        if (!resolvedPath.startsWith(tempRoot)) {
            console.warn("[TempManager] Refused to delete file outside temp directory.");
            return false;
        }

        fs.unlinkSync(resolvedPath);
        return true;
    } catch (error) {
        console.error("[TempManager] Delete error:", error.message);
        return false;
    }
}

function deleteTempFiles(filePaths) {
    if (!Array.isArray(filePaths)) return;

    for (const filePath of filePaths) {
        deleteTempFile(filePath);
    }
}

module.exports = {
    initializeTempSystem,
    getTempDir,
    createTempFilePath,
    deleteTempFile,
    deleteTempFiles,
    TEMP_DIR
};
