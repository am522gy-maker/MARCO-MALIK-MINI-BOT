"use strict";
// Admin file editor — Server 2 (server-two/) + the shared engine (dual/)
const path = require("path");
const { ROOT } = require("./paths");
const { makeEditor } = require("./filesFor");

const S2 = path.join(ROOT, "server-two");
const DUAL = path.join(ROOT, "dual");

const BLOCKED = /(^|\/)(node_modules|data|sessions|session|auth_info_baileys|telegram_token\.txt|\.git|\.env)(\/|$)|(^|\/)\.env$/;
// Changing these needs a full restart of every Server 2 session.
const NEEDS_RESTART = /^(server-two\/)?(bot-core\.js|index\.js|telegram-pairing\.js|web-pairing\.js|config\/|package\.json|utils\/(paths|settingsStore|instanceLock|coreSupervisor|sessionManager)\.js)$/;

const ed = makeEditor({
    bases: [
        { prefix: "server-two/", dir: S2 },
        { prefix: "dual/", dir: DUAL }
    ],
    blocked: BLOCKED.source,
    needsRestart: NEEDS_RESTART,
    label: "s2",
    overrideDir: "overrides-s2"
});

// Live-reloadable: everything except live-state core files.
const KEEP = /(^|\/)(node_modules|config)(\/|$)|^(server-two\/)?(bot-core\.js|index\.js|package\.json)$|^(server-two\/)?utils\/(paths|settingsStore|instanceLock|coreSupervisor|sessionManager)\.js$|^dual\//;
function clearCache() {
    return ed.clearCache(KEEP);
}

module.exports = {
    tree: ed.tree,
    read: ed.read,
    write: ed.write,
    remove: ed.remove,
    clearCache,
    checkSyntax: ed.checkSyntax,
    resolve: rel => ed.locate(rel)
};
