"use strict";
/**
 * Server 2 child -> main process pairing requests (IPC).
 * The main process owns both pairing engines (Server 1 = index.js, Server 2 = dual/server2Manager.js).
 *
 *   ask(1, "923001234567") -> Server 1 pairing code
 *   ask(2, "923001234567") -> Server 2 pairing code
 */
const crypto = require("crypto");

const pending = new Map();

process.on("message", (m) => {
  if (!m || typeof m !== "object" || m.type !== "pair_other_done") return;
  const p = pending.get(m.requestId);
  if (!p) return;
  clearTimeout(p.timer);
  pending.delete(m.requestId);
  if (m.ok) p.resolve(m.code);
  else p.reject(new Error(String(m.error || "Pairing failed").replace(/✅/g, "").trim()));
});

function ask(server, number, timeout = 80000) {
  server = Number(server) === 2 ? 2 : 1;
  number = String(number || "").replace(/\D/g, "");
  return new Promise((resolve, reject) => {
    if (typeof process.send !== "function") return reject(new Error("Pairing from this bot is not available right now."));
    const requestId = "po_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex");
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error("Timed out waiting for the pairing code. Try again."));
    }, timeout);
    pending.set(requestId, { resolve, reject, timer });
    try {
      process.send({ type: "pair_other", server, number, requestId });
    } catch (e) {
      clearTimeout(timer);
      pending.delete(requestId);
      reject(e);
    }
  });
}

const hits = new Map();
function allowed(number, max = 3, windowMs = 5 * 60 * 1000) {
  const key = String(number || "").replace(/\D/g, "");
  const now = Date.now();
  const list = (hits.get(key) || []).filter(t => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.delete(hits.keys().next().value);
  return list.length <= max;
}

module.exports = { ask, allowed };
