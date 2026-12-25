"use strict";
/**
 * Shared pairing hub (main process).
 * Server 1 commands call request() directly; Server 2 child bots ask the main
 * process over IPC (server2Manager -> pair_other) so `.pair1` / `.pair2` work
 * from every bot in both servers.
 *
 *   Server 1 pairing code -> request(1, number) -> index.js _x3pair1()
 *   Server 2 pairing code -> request(2, number) -> server2Manager.pair()
 */
let handlers = { 1: null, 2: null };

function set(h = {}) {
    if (typeof h.pair1 === "function") handlers[1] = h.pair1;
    if (typeof h.pair2 === "function") handlers[2] = h.pair2;
}

const clean = n => String(n || "").replace(/\D/g, "");

async function request(server, number) {
    const s = Number(server) === 2 ? 2 : 1;
    number = clean(number);
    if (number.length < 10 || number.length > 15) {
        throw new Error("Invalid number. Use the country code, digits only. Example: 923001234567");
    }
    const h = handlers[s];
    if (typeof h !== "function") throw new Error("Pairing is not ready yet. Try again in a few seconds.");
    return h(number);
}

// max 3 pairing codes per number in 5 minutes (per process)
const hits = new Map();
function allowed(number, max = 3, windowMs = 5 * 60 * 1000) {
    const key = clean(number);
    const now = Date.now();
    const list = (hits.get(key) || []).filter(t => now - t < windowMs);
    list.push(now);
    hits.set(key, list);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return list.length <= max;
}

module.exports = { set, request, allowed, clean };
