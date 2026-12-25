"use strict";
// .pair1 / .pair2: pairing hub + Server 2 child <-> main process IPC protocol
const test = require("node:test");
const assert = require("node:assert");
const os = require("os");
const fs = require("fs");
const path = require("path");
const { fork } = require("child_process");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "x3pair-"));
const ROOT = path.join(__dirname, "..");

test("pairHub routes server 1 and server 2 requests to their handlers", async () => {
    const hub = require(path.join(ROOT, "dual", "pairHub.js"));
    hub.set({ pair1: async n => "S1-" + n, pair2: async n => "S2-" + n });
    assert.strictEqual(await hub.request(1, "+92 300 1234567"), "S1-923001234567");
    assert.strictEqual(await hub.request(2, "923001234567"), "S2-923001234567");
    await assert.rejects(() => hub.request(1, "123"), /Invalid number/);
    hub.set({ pair2: async () => { throw new Error("This number is already linked to Server 2"); } });
    await assert.rejects(() => hub.request(2, "923001234567"), /already linked to Server 2/);
    assert.strictEqual(hub.allowed("923111111111"), true);
    assert.strictEqual(hub.allowed("923111111111"), true);
    assert.strictEqual(hub.allowed("923111111111"), true);
    assert.strictEqual(hub.allowed("923111111111"), false); // 4th within 5 minutes
});

test("Server 2 .pair1/.pair2 commands exist with aliases", () => {
    const m1 = require(path.join(ROOT, "server-two", "commands", "pair1.js"));
    const m2 = require(path.join(ROOT, "server-two", "commands", "pair2.js"));
    assert.strictEqual(m1.name, "pair1");
    assert.ok(m1.aliases.includes("pair"));
    assert.strictEqual(m2.name, "pair2");
    assert.strictEqual(typeof m1.execute, "function");
    assert.strictEqual(typeof m2.execute, "function");
});

test("Server 1 .pair1/.pair2 commands exist", () => {
    const a = require(path.join(ROOT, "extra-commands", "admin", "pair1.js"));
    const b = require(path.join(ROOT, "extra-commands", "admin", "pair2.js"));
    assert.strictEqual(a.name, "pair1");
    assert.strictEqual(b.name, "pair2");
    assert.strictEqual(typeof a.execute, "function");
    assert.strictEqual(typeof b.execute, "function");
});

test("Server 2 child gets pairing code over IPC (pair_other -> pair_other_done)", async () => {
    const pr = path.join(ROOT, "server-two", "utils", "pairRequest.js");
    const wrapper = path.join(process.env.DATA_DIR, "child-ask.js");
    fs.writeFileSync(wrapper, `const {ask}=require(${JSON.stringify(pr)});
ask(2,"923001234567").then(c=>{process.send({done:true,code:c});process.exit(0)}).catch(e=>{process.send({done:true,error:e.message});process.exit(1)});`);
    const child = fork(wrapper, [], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
    const seen = [];
    child.on("message", m => {
        if (m.type === "pair_other") {
            seen.push(m);
            child.send({ type: "pair_other_done", requestId: m.requestId, ok: true, code: "WXYZ-1234" });
        }
    });
    const res = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("timeout")), 8000);
        child.on("message", m => { if (m.done) { clearTimeout(t); resolve(m); } });
    });
    assert.strictEqual(seen[0].server, 2);
    assert.strictEqual(seen[0].number, "923001234567");
    assert.strictEqual(res.code, "WXYZ-1234");
});
