"use strict";

const fs = require("fs");
const path = require("path");

const DATABASE_DIR = path.resolve(__dirname, "../database");
const DB_PATH = path.join(DATABASE_DIR, "groupStats.json");

let cache = null;
let dirty = false;
let flushTimer = null;

function loadDatabase() {
    if (cache !== null) return;

    try {
        if (!fs.existsSync(DATABASE_DIR)) {
            fs.mkdirSync(DATABASE_DIR, { recursive: true });
        }

        if (!fs.existsSync(DB_PATH)) {
            cache = {};
            return;
        }

        const raw = fs.readFileSync(DB_PATH, "utf8").trim();
        cache = raw ? JSON.parse(raw) : {};

        if (!cache || typeof cache !== "object" || Array.isArray(cache)) {
            cache = {};
        }
    } catch (error) {
        console.error("[GroupStats] Database loading failed:", error.message);
        cache = {};
    }
}

function flushDatabase() {
    if (!dirty || !cache) return true;

    try {
        if (!fs.existsSync(DATABASE_DIR)) {
            fs.mkdirSync(DATABASE_DIR, { recursive: true });
        }

        const temporary = `${DB_PATH}.tmp`;

        fs.writeFileSync(
            temporary,
            JSON.stringify(cache, null, 2),
            "utf8"
        );

        fs.renameSync(temporary, DB_PATH);

        dirty = false;
        return true;
    } catch (error) {
        console.error("[GroupStats] Database save failed:", error.message);
        return false;
    }
}

function scheduleFlush() {
    if (flushTimer) return;

    flushTimer = setTimeout(() => {
        flushTimer = null;
        flushDatabase();
    }, 5000);

    if (typeof flushTimer.unref === "function") {
        flushTimer.unref();
    }
}

function addMessage(groupId, senderId) {
    if (!groupId || !senderId) return;

    loadDatabase();

    const today = new Date().toISOString().slice(0, 10);
    const hour = String(new Date().getHours());

    if (!cache[groupId]) {
        cache[groupId] = {};
    }

    if (!cache[groupId][today]) {
        cache[groupId][today] = {
            total: 0,
            users: {},
            hours: {}
        };
    }

    const stats = cache[groupId][today];

    stats.total = Number(stats.total || 0) + 1;
    stats.users[senderId] = Number(stats.users[senderId] || 0) + 1;
    stats.hours[hour] = Number(stats.hours[hour] || 0) + 1;

    dirty = true;
    scheduleFlush();
}

function getStats(groupId) {
    loadDatabase();

    const today = new Date().toISOString().slice(0, 10);

    if (!cache[groupId] || !cache[groupId][today]) {
        return null;
    }

    return cache[groupId][today];
}

function getActiveUsers(groupId, limit = 15) {
    loadDatabase();

    if (!cache[groupId]) return [];

    const totals = {};

    for (const day of Object.values(cache[groupId])) {
        for (const [jid, count] of Object.entries(day.users || {})) {
            totals[jid] = (totals[jid] || 0) + Number(count || 0);
        }
    }

    return Object.entries(totals)
        .map(([jid, count]) => ({ jid, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, Math.max(0, Number(limit) || 15));
}

function getInactiveUsers(groupId, allParticipants = []) {
    loadDatabase();

    const active = new Set();

    if (cache[groupId]) {
        for (const day of Object.values(cache[groupId])) {
            for (const jid of Object.keys(day.users || {})) {
                active.add(jid);
            }
        }
    }

    return allParticipants.filter(jid => !active.has(jid));
}

function flush() {
    return flushDatabase();
}

process.on("exit", flushDatabase);

module.exports = {
    addMessage,
    getStats,
    getActiveUsers,
    getInactiveUsers,
    flush
};
