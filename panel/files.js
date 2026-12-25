"use strict";
// Admin file editor — Server 1 (project root). Server 2 uses files2.js.
const path = require("path");
const { ROOT } = require("./paths");
const { makeEditor } = require("./filesFor");

const BLOCKED = /^(node_modules|\.git|data|session|server-two|\.env)(\/|$)|(^|\/)\.env$|(^|\/)\.git(\/|$)/;
// Core files that cannot be hot-reloaded (they hold live state) -> need Restart
const NEEDS_RESTART = /^(index\.js|dual\/|panel\/|utils\/(vendorEvents|commandLoader|settingsStore|messageStore)\.js|config\/|package\.json)/;

const ed = makeEditor({
    bases: [{ prefix: "", dir: ROOT }],
    blocked: BLOCKED.source,
    needsRestart: NEEDS_RESTART,
    label: "s1",
    overrideDir: "overrides"
});

// Clear require cache for project files so edits go live without disconnecting sessions.
const KEEP = /(^|\/)(node_modules|panel|config|dual)(\/|$)|^index\.js$|utils\/(vendorEvents|commandLoader|settingsStore|groupSettingsStore|messageStore|viewOnceCache|groupstats|botMode|presenceSettings|tempManager)\.js$|^database(\.js|\/)/;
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
