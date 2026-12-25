"use strict";
/**
 * ONE shared variable set for the whole board (Server 1 + Server 2 + Bot 2).
 *
 * Set each variable ONCE in Railway and every server reads it:
 *   PREFIX            -> Server 1 `PREFIX`  =  Server 2 `BOT_PREFIX`
 *   GEMINI_API_KEY    -> Server 1 `GEMINI_API_KEY`  =  Server 2 `GEMINI_KEY`
 *   IMGBB_API_KEY     -> Server 1 `IMGBB_API_KEY`  =  Server 2 `IMGBB_KEY`
 *   SESSIONS_DIR      -> Server 1 `S2_SESSIONS_DIR`  =  Server 2 `SESSIONS_DIR`
 *   MAX_UPLOAD_MB     -> the one 2000 MB download/upload ceiling (both servers)
 *
 * The old Server 2 names still work as fallback aliases, so an existing
 * deployment keeps running until the old name is removed.
 *
 * applyAliases() must run before any config reads process.env, so both
 * entry points (root index.js and server-two/index.js) call it first,
 * right after dotenv. Child processes inherit the filled-in values.
 */

// Canonical (shared) name -> legacy aliases that are still honoured.
const ALIASES = {
    PREFIX: ["BOT_PREFIX"],
    GEMINI_API_KEY: ["GEMINI_KEY"],
    IMGBB_API_KEY: ["IMGBB_KEY"],
    SESSIONS_DIR: ["S2_SESSIONS_DIR"],
};

function applyAliases(env) {
    const target = env || process.env;
    for (const [canonical, legacyNames] of Object.entries(ALIASES)) {
        if (target[canonical]) continue;
        for (const legacy of legacyNames) {
            if (target[legacy]) { target[canonical] = target[legacy]; break; }
        }
    }
    // One download ceiling for both servers: 2000 MB by default.
    // MAX_UPLOAD_MB is canonical; MAX_VIDEO_MB stays as an alias.
    // BOT_MAX_MB is NOT used here: it is the old Server 2 RAM guard only.
    if (!target.MAX_UPLOAD_MB) {
        if (target.MAX_VIDEO_MB) target.MAX_UPLOAD_MB = target.MAX_VIDEO_MB;
    }
    return target;
}

// The single 2000 MB ceiling, read the same way by every server.
// Falls back to 2000 when nothing is set; never above 2000 (WhatsApp limit).
function maxMb(env) {
    const target = env || process.env;
    const raw = Number(target.MAX_UPLOAD_MB || target.MAX_VIDEO_MB);
    if (!(raw > 0)) return 2000;
    return Math.min(raw, 2000);
}

module.exports = { ALIASES, applyAliases, maxMb };
