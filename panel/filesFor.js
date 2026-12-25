"use strict";
// Generic file editor used by the Admin panel for Server 1 AND Server 2.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { DATA_DIR } = require("./paths");
const overrides = require("./overrides");

const MAX_BYTES = 12 * 1024 * 1024;

function makeEditor({ bases, blocked, needsRestart, label, overrideDir }) {
    const overRoot = path.join(DATA_DIR, overrideDir || "overrides");
    const BLOCKED = new RegExp(blocked);

    function locate(rel) {
        rel = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "");
        if (!rel || rel.includes("\0")) throw new Error("Path not allowed");
        for (const b of bases) {
            if (b.prefix && !(rel === b.prefix.slice(0, -1) || rel.startsWith(b.prefix))) continue;
            const sub = b.prefix ? rel.slice(b.prefix.length) : rel;
            const check = b.prefix ? sub : rel;
            if (BLOCKED.test(check) || BLOCKED.test(rel)) continue;
            const full = path.resolve(b.dir, sub);
            if (full !== b.dir && !full.startsWith(b.dir + path.sep)) continue;
            return { rel, full, base: b.dir };
        }
        throw new Error("Path not allowed");
    }

    function tree(depth = 0, out = []) {
        for (const b of bases) {
            if (!fs.existsSync(b.dir)) continue;
            if (b.prefix) out.push({ path: b.prefix.slice(0, -1), dir: true });
            walkDir(b.dir, b.prefix, depth, out);
        }
        return out;
    }
    function walkDir(dir, prefix, depth, out) {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); } catch { return; }
        for (const e of entries) {
            const full = path.join(dir, e.name);
            const rel = prefix + e.name;
            if (BLOCKED.test(rel) || e.name.startsWith(".git")) continue;
            if (e.isDirectory()) { out.push({ path: rel, dir: true }); if (depth < 7) walkDir(full, rel + "/", depth + 1, out); }
            else { let size = 0; try { size = fs.statSync(full).size; } catch { /* ignore */ } out.push({ path: rel, dir: false, size }); }
        }
    }

    function checkSyntax(rel, text) {
        if (!/\.(js|cjs)$/.test(rel)) {
            if (/\.json$/.test(rel)) { try { JSON.parse(text); } catch (e) { return "JSON error: " + e.message; } }
            return null;
        }
        try { new vm.Script(`(function(exports,require,module,__filename,__dirname){${text}\n})`, { filename: rel }); return null; }
        catch (e) { return `${e.name}: ${e.message}`; }
    }

    function backup(rel, full) {
        try {
            if (!fs.existsSync(full)) return;
            const dest = path.join(DATA_DIR, "backups", `${Date.now()}__${label || "s1"}__${rel.replace(/\//g, "__")}`);
            fs.copyFileSync(full, dest);
        } catch { /* ignore */ }
    }

    function read(rel) {
        const { full } = locate(rel);
        const st = fs.statSync(full);
        if (st.isDirectory()) throw new Error("That is a folder");
        if (st.size > 2 * 1024 * 1024) throw new Error("File too large to edit here");
        return fs.readFileSync(full, "utf8");
    }

    function write(rel, buffer, { force = false } = {}) {
        const { rel: r, full } = locate(rel);
        if (buffer.length > MAX_BYTES) throw new Error("File too large");
        const err = checkSyntax(r, buffer.toString("utf8"));
        if (err && !force) { const e = new Error(err); e.syntax = true; throw e; }
        backup(r, full);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, buffer);
        overrides.remember(r, buffer, overRoot);
        return { path: r, needsRestart: needsRestart ? needsRestart.test(r) : false, syntaxWarning: err };
    }

    function remove(rel) {
        const { rel: r, full } = locate(rel);
        if (full === (bases[0] && bases[0].dir) && r === "") throw new Error("Path not allowed");
        backup(r, full);
        fs.rmSync(full, { recursive: true, force: true });
        overrides.forget(r, overRoot);
    }

    function clearCache(skip) {
        let n = 0;
        for (const key of Object.keys(require.cache)) {
            const hit = bases.find(b => key.startsWith(b.dir + path.sep));
            if (!hit) continue;
            const rel = (hit.prefix || "") + path.relative(hit.dir, key).replace(/\\/g, "/");
            if (skip && skip.test(rel)) continue;
            delete require.cache[key]; n++;
        }
        return n;
    }

    return { tree, read, write, remove, clearCache, checkSyntax, locate };
}

module.exports = { makeEditor };
