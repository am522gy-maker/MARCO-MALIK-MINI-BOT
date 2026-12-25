"use strict";
// Live recording: captures console output + structured events (commands, errors,
// connections) for the Admin panel (all users) and for each user's own panel.
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");
const { DATA_DIR } = require("./paths");

const bus = new EventEmitter();
bus.setMaxListeners(100);

const MAX = 3000;
const lines = [];   // raw console lines
const events = [];  // structured events
let seq = 0;
let installed = false;

const LOG_FILE = path.join(DATA_DIR, "logs", "events.jsonl");
const MAX_FILE = 5 * 1024 * 1024;

function persist(obj) {
    try {
        try {
            if (fs.statSync(LOG_FILE).size > MAX_FILE) fs.renameSync(LOG_FILE, LOG_FILE + ".old");
        } catch { /* first write */ }
        fs.appendFileSync(LOG_FILE, JSON.stringify(obj) + "\n");
    } catch { /* never break the bot because of logging */ }
}

function fmt(args) {
    return args.map(a => {
        if (typeof a === "string") return a;
        if (a instanceof Error) return a.stack || a.message;
        try { return JSON.stringify(a); } catch { return String(a); }
    }).join(" ");
}

function pushLine(level, text) {
    const item = { id: ++seq, t: Date.now(), level, text: text.slice(0, 2000) };
    lines.push(item);
    if (lines.length > MAX) lines.shift();
    bus.emit("line", item);
}

function install() {
    if (installed) return;
    installed = true;
    for (const level of ["log", "info", "warn", "error"]) {
        const orig = console[level].bind(console);
        console[level] = (...args) => {
            try { pushLine(level, fmt(args)); } catch { /* ignore */ }
            orig(...args);
        };
    }
}

// event: { phone, type: command|error|connection|unknown|anticall, cmd, from, group, status, ms, error }
function event(e) {
    const item = { id: ++seq, t: Date.now(), ...e };
    events.push(item);
    if (events.length > MAX) events.shift();
    if (e.status !== "start") persist(item);
    bus.emit("event", item);
    return item;
}

function recentLines(n = 300) { return lines.slice(-n); }
function recentEvents({ phone, n = 200, onlyIssues = false } = {}) {
    let list = events;
    if (phone) list = list.filter(e => String(e.phone) === String(phone));
    if (onlyIssues) list = list.filter(e => e.status === "error" || e.type === "error" || e.status === "unknown");
    return list.slice(-n);
}

function stats(phone) {
    const list = phone ? events.filter(e => String(e.phone) === String(phone)) : events;
    const out = { commands: 0, errors: 0, unknown: 0, byCommand: {} };
    for (const e of list) {
        if (e.type === "command" && e.status === "ok") { out.commands++; out.byCommand[e.cmd] = (out.byCommand[e.cmd] || 0) + 1; }
        if (e.status === "error") out.errors++;
        if (e.status === "unknown") out.unknown++;
    }
    return out;
}

module.exports = { install, event, bus, recentLines, recentEvents, stats };
