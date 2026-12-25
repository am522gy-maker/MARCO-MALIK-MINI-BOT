"use strict";
// 3X LEGENDS MINI BOT - main server (readable build)
const _panelLogger = require("./panel/logger");
_panelLogger.install();
const _panelOverrides = require("./panel/overrides");
_panelOverrides.apply();
if (!globalThis.crypto) {
    Object.defineProperty(globalThis, "crypto", {
        value: require("node:crypto").webcrypto,
        configurable: true,
        writable: true
    });
}
try {
    require("node:dns").setDefaultResultOrder("ipv4first");
}
catch (_0xwdrqp) {
}
const _0xrnhia = /^(Closing session|Closing open session|Closing stale open session|Removing old closed session|Opening session|Migrating session|Session already|Decrypted message with closed session|Session error:.*Bad MAC|Failed to decrypt message with any known session)/;
for (const _0xo198z of ["log", "info", "warn", "debug", "error"]) {
    const _0xjaz0k = console[_0xo198z].bind(console);
    console[_0xo198z] = (..._0xekos5) => {
        if (typeof _0xekos5[0] === "string" &&
            _0xrnhia.test(_0xekos5[0])) {
            return;
        }
        _0xjaz0k(..._0xekos5);
    };
}
require("dotenv").config();
// ONE shared variable set for Server 1 + Server 2 (see utils/sharedEnv.js).
// Fills the canonical names from legacy aliases before any config is read.
try { require("./utils/sharedEnv").applyAliases(); } catch (_se) { }
const _0xaygiu = require("path");
const _0x686af = require("fs");
const _0x2ly14 = require("crypto");
const _0xxvnsp = require("express");
const _0xt5dka = require("figlet");
const _0xpj5az = require("chalk");
const _0xksv2k = require("pino");
const _0xg2ku5 = require("@whiskeysockets/baileys");
const { default: _0xcgcku, useMultiFileAuthState: _0x7q2cf, DisconnectReason: _0x43u34 } = _0xg2ku5;
const _0xzdjup = require("./config/config");
const { loadCommands: _0xun9ma } = require("./utils/commandLoader");
const { attachVendorEvents: _0xr11cz } = require("./utils/vendorEvents");
const { enforceProtection: _0xmar4k } = require("./utils/protection");
const { autoJoinGroups: _0xioiv9, autoFollowChannels: _0xdy8mu } = require("./utils/autoFeatures");
const { sendWelcome: _0x97yef } = require("./utils/welcome");
const { unwrap: _0x0vfwp } = require("./utils/media");
const { isDev: _0xw55oa } = require("./utils/auth");
const _0xsixez = require("./utils/settingsStore");
const _0xnsn6k = require("./utils/groupSettingsStore");
const { saveMessage: _0xk6ex9 } = require("./utils/messageStore");
const _0xfg4ou = require("./autobioQuotes.json");
const _0xapugf = _0xksv2k({ level: "silent" });
const _0x73m74 = _0xun9ma(_0xaygiu.join(__dirname, "commands"));
const _0x2dbyp = _0xxvnsp();
const _0xxn1qa = process.env.PORT || 3000;
_0x2dbyp.use(_0xxvnsp.json({ limit: "25mb" }));
_0x2dbyp.use(_0xxvnsp.static(_0xaygiu.join(__dirname, "public")));
_0x2dbyp.use("/assets", _0xxvnsp.static(_0xaygiu.join(__dirname, "assets")));
const _0xu0tgz = new Map();
const _0xpaj8k = new Map();
const _0xloaz9 = new Map();
const _0xreconnectAttempts = new Map();
const _0xgy0qu = new Set();
const _0xc7qif = new Map();
const _0x8li94 = "qr_";
const _0x3v80p = 3 * 60 * 1000;
const _0x08zre = 30 * 1000;
const _0xvipiz = 2 * 60 * 1000;
const _0xqsfak = 10;
const _0xn6719 = 45 * 1000;
const _0xifwsu = 4;
const _0xdpmkf = process.env.SESSION_DIR ||
    _0xaygiu.join(require("./panel/paths").DATA_DIR, "session");
const _0xa3eb4 = _0xzdjup.DEV_REACT_EMOJI || "🐞";
function _0x5d42p(_0x1qvte) {
    return String(_0x1qvte || "")
        .split("@")[0]
        .split(":")[0]
        .replace(/\D/g, "");
}
function _0xx0lkz(_0xsabck, _0xoo339) {
    const _0xjxsuu = _0xsabck?.key;
    if (!_0xjxsuu)
        return false;
    if (_0xjxsuu.fromMe) {
        return _0xw55oa(_0x5d42p(_0xoo339));
    }
    return [
        _0xjxsuu.participant,
        _0xjxsuu.participantPn,
        _0xjxsuu.participantAlt,
        _0xjxsuu.remoteJidAlt,
        _0xjxsuu.remoteJid
    ].some(_0xgbklj => {
        const _0xblad4 = _0x5d42p(_0xgbklj);
        return Boolean(_0xblad4) && _0xw55oa(_0xblad4);
    });
}
function _0x6v04p(_0x38rve) {
    try {
        _0x686af.rmSync(_0xaygiu.join(_0xdpmkf, _0x38rve), {
            recursive: true,
            force: true
        });
    }
    catch (_0xyihmz) {
        console.error("Session cleanup failed:", _0xyihmz.message);
    }
}
function _0xscheduleReconnect(_0xsessionId, _0xphone, _0xdelay = 3000) {
    if (_0xloaz9.has(_0xsessionId)) return;
    const _0xtimer = setTimeout(async () => {
        _0xloaz9.delete(_0xsessionId);
        if (_0xu0tgz.has(_0xsessionId)) return;
        try {
            await _0xkkmp4(_0xsessionId, _0xphone);
            _0xreconnectAttempts.delete(_0xsessionId);
        }
        catch (_0xerror) {
            const _0xattempt = (_0xreconnectAttempts.get(_0xsessionId) || 0) + 1;
            _0xreconnectAttempts.set(_0xsessionId, _0xattempt);
            const _0xnextDelay = Math.min(5000 * (2 ** Math.min(_0xattempt - 1, 4)), 60000);
            console.error(`Reconnect startup failed for ${_0xsessionId}; retrying in ${Math.round(_0xnextDelay / 1000)}s:`, _0xerror.message);
            _0xscheduleReconnect(_0xsessionId, _0xphone, _0xnextDelay);
        }
    }, _0xdelay);
    _0xloaz9.set(_0xsessionId, _0xtimer);
}
function _0xts7ek(_0xq5z59) {
    return new Promise(_0xlfowu => setTimeout(_0xlfowu, _0xq5z59));
}
function _0xhtgnj(_0xd36f4) {
    return String(_0xd36f4 || "")
        .split("@")[0]
        .split(":")[0]
        .replace(/\D/g, "");
}
function _0x8cw6p() {
    try {
        _0x686af.mkdirSync(_0xdpmkf, { recursive: true });
        const _0x4qnxe = _0xaygiu.join(_0xdpmkf, `.write-test-${process.pid}`);
        _0x686af.writeFileSync(_0x4qnxe, "ok");
        _0x686af.rmSync(_0x4qnxe, { force: true });
        for (const _0x00doz of _0x686af.readdirSync(_0xdpmkf)) {
            if (_0x00doz.startsWith(_0x8li94)) {
                _0x6v04p(_0x00doz);
            }
        }
        console.log(`📁 Session folder ready: ${_0xdpmkf}`);
    }
    catch (_0xva3gk) {
        console.error(`❌ Session folder is NOT writable (${_0xdpmkf}): ${_0xva3gk.message}`);
        console.error("   Pairing will fail until SESSION_DIR points to a writable folder.");
    }
}
function _0xrnv79(_0xmxkyu) {
    for (const _0xjbcpj of _0xmxkyu?.__timers || []) {
        clearInterval(_0xjbcpj);
    }
    if (_0xmxkyu) {
        _0xmxkyu.__timers = [];
    }
}
function _0xel2h4(_0x9us8p) {
    if (_0xloaz9.has(_0x9us8p)) {
        clearTimeout(_0xloaz9.get(_0x9us8p));
        _0xloaz9.delete(_0x9us8p);
    }
    const _0x68jze = _0xu0tgz.get(_0x9us8p);
    if (_0x68jze) {
        _0xrnv79(_0x68jze);
        try {
            _0x68jze.ev.removeAllListeners();
            _0x68jze.end(undefined);
        }
        catch (_0x1i9qz) {
            console.error("Socket shutdown failed:", _0x1i9qz.message);
        }
        _0xu0tgz.delete(_0x9us8p);
    }
}
function _0xxw1ho() {
    if (!process.env.WA_VERSION) {
        return undefined;
    }
    const _0xt5r99 = process.env.WA_VERSION
        .split(/[.,]/)
        .map(_0xofh0u => parseInt(_0xofh0u, 10))
        .filter(_0xkt8rj => !isNaN(_0xkt8rj));
    if (_0xt5r99.length === 3) {
        console.log(`🌐 Using WA_VERSION override ${_0xt5r99.join(".")}`);
        return _0xt5r99;
    }
    console.log("⚠️ Invalid WA_VERSION format. Ignoring override.");
    return undefined;
}
let _0xg2yj4 = null;
let _0xbcoap = 0;
const _0x7qg1e = 6 * 60 * 60 * 1000;
async function _0x305sz() {
    const _0xzdxjo = _0xxw1ho();
    if (_0xzdxjo) {
        return _0xzdxjo;
    }
    if (_0xg2yj4 &&
        Date.now() - _0xbcoap < _0x7qg1e) {
        return _0xg2yj4;
    }
    const _0xunnb9 = [
        _0xg2ku5.fetchLatestWaWebVersion,
        _0xg2ku5.fetchLatestBaileysVersion
    ];
    for (const _0xpxd2u of _0xunnb9) {
        if (typeof _0xpxd2u !== "function")
            continue;
        try {
            const _0xmb4tj = await Promise.race([
                _0xpxd2u(),
                _0xts7ek(8000).then(() => {
                    throw new Error("version lookup timed out");
                })
            ]);
            if (Array.isArray(_0xmb4tj?.version) &&
                _0xmb4tj.version.length === 3 &&
                _0xmb4tj.isLatest !== false) {
                _0xg2yj4 = _0xmb4tj.version;
                _0xbcoap = Date.now();
                console.log(`🌐 WhatsApp Web version: ${_0xmb4tj.version.join(".")}`);
                return _0xg2yj4;
            }
        }
        catch (_0xhkul4) {
            console.log(`⚠️ WhatsApp version lookup failed: ${_0xhkul4.message}`);
        }
    }
    console.log("⚠️ Could not look up the latest WhatsApp version; using Baileys default. " + "If pairing closes with code 405, set WA_VERSION (example 2.3000.1035194821).");
    return undefined;
}
const _0xcukcp = new Map();
function _0x98c3e(_0x4i1uz, _0x0vtlo) {
    const _0xw5jd9 = _0xc7qif.get(_0x4i1uz);
    if (!_0xw5jd9 || _0xw5jd9.state !== "waiting") {
        return;
    }
    _0xw5jd9.qr = _0x0vtlo;
    if (_0xw5jd9.waiter) {
        clearTimeout(_0xw5jd9.waiter.timer);
        _0xw5jd9.waiter.resolve(_0x0vtlo);
        _0xw5jd9.waiter = null;
    }
}
function _0xrf94u(_0xnt0vj, _0xj2qn4, _0xfgidt) {
    const _0xaq85e = _0xc7qif.get(_0xnt0vj);
    _0xel2h4(_0xnt0vj);
    if (_0xfgidt) {
        _0x6v04p(_0xnt0vj);
    }
    if (!_0xaq85e)
        return;
    clearTimeout(_0xaq85e.lifeTimer);
    if (_0xaq85e.waiter) {
        clearTimeout(_0xaq85e.waiter.timer);
        _0xaq85e.waiter.reject(new Error("QR session ended before a code was ready."));
        _0xaq85e.waiter = null;
    }
    _0xaq85e.state = _0xj2qn4;
    _0xaq85e.qr = null;
    clearTimeout(_0xaq85e.removeTimer);
    _0xaq85e.removeTimer = setTimeout(() => {
        _0xc7qif.delete(_0xnt0vj);
    }, _0xvipiz);
}
async function _0x5zxwz(_0x2dpno, _0xxnff9) {
    const _0xsx56u = _0xhtgnj(_0xxnff9.user?.id);
    if (!_0xsx56u) {
        console.error(`❌ [${_0x2dpno}] Could not read the linked number.`);
        _0xrf94u(_0x2dpno, "failed", true);
        return;
    }
    const _0xpawxj = `user_${_0xsx56u}`;
    try {
        _0xel2h4(_0x2dpno);
        await _0xts7ek(1500);
        _0xel2h4(_0xpawxj);
        await _0xts7ek(500);
        _0x6v04p(_0xpawxj);
        _0x686af.renameSync(_0xaygiu.join(_0xdpmkf, _0x2dpno), _0xaygiu.join(_0xdpmkf, _0xpawxj));
        _0xgy0qu.add(_0xpawxj);
        await _0xkkmp4(_0xpawxj, _0xsx56u);
        const _0xgyeft = _0xc7qif.get(_0x2dpno);
        if (_0xgyeft) {
            clearTimeout(_0xgyeft.lifeTimer);
            _0xgyeft.state = "connected";
            _0xgyeft.phone = _0xsx56u;
            _0xgyeft.qr = null;
            clearTimeout(_0xgyeft.removeTimer);
            _0xgyeft.removeTimer = setTimeout(() => {
                _0xc7qif.delete(_0x2dpno);
            }, _0xvipiz);
        }
        console.log(`✅ QR link finished for ${_0xsx56u}`);
    }
    catch (_0xc847e) {
        console.error(`❌ [${_0x2dpno}] QR session setup failed:`, _0xc847e.message);
        _0xgy0qu.delete(_0xpawxj);
        _0xel2h4(_0xpawxj);
        _0xrf94u(_0x2dpno, "failed", true);
    }
}
async function _0xkkmp4(_0x7htyz, _0x3vlpo) {
    const _0xz5bh9 = _0x7htyz.startsWith(_0x8li94);
    const _0xvj37y = _0xaygiu.join(_0xdpmkf, _0x7htyz);
    const { state: _0xqsszj, saveCreds: _0xm2ir4 } = await _0x7q2cf(_0xvj37y);
    const _0xigaht = await _0x305sz();
    const _0xdq09e = new Map();
    const _0x8zq0z = new Set();
    const _0xcmdseen = new Set();
    const _0xstatusSeen = new Set();
    const _0x5dhro = new Map();
    const _0x0n7j9 = _0xx0z9y => {
        if (!_0xx0z9y?.key?.id ||
            !_0xx0z9y.message) {
            return;
        }
        _0xk6ex9(_0xx0z9y);
        _0xdq09e.set(_0xx0z9y.key.id, _0xx0z9y.message);
        if (_0xdq09e.size > 500) {
            _0xdq09e.delete(_0xdq09e.keys().next().value);
        }
        if (!_0xx0z9y.key.fromMe) {
            const _0xsap1j = _0xx0z9y.key.remoteJid;
            const _0xnket4 = Boolean(_0xsap1j) &&
                _0xsap1j.endsWith("@g.us");
            _0x5dhro.set(_0xx0z9y.key.id, {
                sender: _0xnket4 ? (_0xx0z9y.key.participant || _0xsap1j)
                    : _0xsap1j,
                from: _0xsap1j,
                isGroup: _0xnket4
            });
            if (_0x5dhro.size > 500) {
                _0x5dhro.delete(_0x5dhro.keys().next().value);
            }
        }
    };
    // Group details are cached for a few minutes. Asking WhatsApp for them on every
    // single group message gets the number rate-limited and pushed offline.
    const _0xgroupCache = new Map();
    const _0xGROUP_TTL = 5 * 60 * 1000;
    const _0xretryCache = {
        _m: new Map(),
        get(k) { return this._m.get(k); },
        set(k, v) { this._m.set(k, v); if (this._m.size > 2000) this._m.delete(this._m.keys().next().value); },
        del(k) { this._m.delete(k); },
        flushAll() { this._m.clear(); }
    };
    const _0xjy6jt = _0xcgcku({
        ...(_0xigaht ? { version: _0xigaht } : {}),
        auth: _0xqsszj,
        logger: _0xapugf,
        browser: [
            "Ubuntu",
            "Chrome",
            "20.0.04"
        ],
        connectTimeoutMs: 60000,
        keepAliveIntervalMs: 25000,
        defaultQueryTimeoutMs: 60000,
        markOnlineOnConnect: true,
        syncFullHistory: false,
        generateHighQualityLinkPreview: false,
        msgRetryCounterCache: _0xretryCache,
        cachedGroupMetadata: async (_jid) => _0xgroupCache.get(_jid)?.data,
        getMessage: async (_0xf7wbe) => {
            return _0xdq09e.get(_0xf7wbe.id);
        }
    });
    _0xjy6jt.__timers = [];
    try { require("./dual/chatTheme").attachChatTheme(_0xjy6jt); } catch (_ct) { console.error("Chat theme attach failed:", _ct.message); }
    {
        const _rawGroupMetadata = _0xjy6jt.groupMetadata.bind(_0xjy6jt);
        _0xjy6jt.groupMetadata = async (_jid) => {
            const _hit = _0xgroupCache.get(_jid);
            if (_hit && Date.now() - _hit.at < _0xGROUP_TTL) return _hit.data;
            const _data = await _rawGroupMetadata(_jid);
            _0xgroupCache.set(_jid, { data: _data, at: Date.now() });
            if (_0xgroupCache.size > 300) _0xgroupCache.delete(_0xgroupCache.keys().next().value);
            return _data;
        };
        _0xjy6jt.ev.on("groups.update", (_ups) => { for (const _u of _ups || []) _0xgroupCache.delete(_u.id); });
        _0xjy6jt.ev.on("group-participants.update", (_u) => { if (_u?.id) _0xgroupCache.delete(_u.id); });
    }
    _0xu0tgz.set(_0x7htyz, _0xjy6jt);
    _0xjy6jt.ev.on("creds.update", _0xm2ir4);
    try { require("./utils/messageStore").setSocket(_0xjy6jt); } catch (_e) { }
    if (_0xz5bh9) {
        _0xjy6jt.ev.on("creds.update", () => {
            const _0xahm2z = _0xc7qif.get(_0x7htyz);
            if (_0xahm2z &&
                _0xahm2z.state === "waiting" &&
                _0xqsszj.creds.me?.id) {
                _0xahm2z.state = "scanned";
                console.log(`📲 [${_0x7htyz}] QR scanned, linking...`);
            }
        });
    }
    else {
        _0xr11cz(_0xjy6jt);
    }
    let _0x6vdto = false;
    let _0x253l9 = false;
    let _0xyivby = false;
    let _0xtsl3j = 0;
    const _0xp2av4 = _0xlg2lt => /connection (closed|failure|lost)|timed out|not open|stream errored|socket/i
        .test(String(_0xlg2lt?.message || ""));
    const _0xgpsde = async (_0xd3k43 = false) => {
        if (_0xd3k43 === true) {
            _0xyivby = false;
        }
        if (_0x6vdto || _0x253l9 || _0xyivby ||
            _0xqsszj.creds.registered ||
            !_0xpaj8k.has(_0x7htyz) ||
            _0xu0tgz.get(_0x7htyz) !== _0xjy6jt) {
            return;
        }
        _0x253l9 = true;
        _0xtsl3j++;
        const _0x8d9vo = _0xpaj8k.get(_0x7htyz);
        try {
            const _0x3mzn9 = await _0xjy6jt.requestPairingCode(_0x8d9vo.phone);
            _0x6vdto = true;
            console.log(`🔑 Pairing code generated for ${_0x8d9vo.phone}`);
            _0xgy0qu.add(_0x7htyz);
            clearTimeout(_0x8d9vo.timeout);
            _0xpaj8k.delete(_0x7htyz);
            _0x8d9vo.resolve(_0x3mzn9);
        }
        catch (_0x00rdy) {
            _0x253l9 = false;
            console.error(`❌ Failed to generate code (attempt ${_0xtsl3j}/${_0xifwsu}):`, _0x00rdy.message);
            const _0xvah5j = _0xpaj8k.get(_0x7htyz) === _0x8d9vo &&
                _0xu0tgz.get(_0x7htyz) === _0xjy6jt;
            if (_0xvah5j &&
                _0xp2av4(_0x00rdy) &&
                _0xtsl3j < _0xifwsu) {
                _0xyivby = true;
                setTimeout(() => _0xgpsde(true), 2500);
                return;
            }
            if (_0xpaj8k.get(_0x7htyz) === _0x8d9vo) {
                clearTimeout(_0x8d9vo.timeout);
                _0xpaj8k.delete(_0x7htyz);
                _0x8d9vo.reject(_0x00rdy);
            }
        }
    };
    _0xjy6jt.ev.on("connection.update", async (_0xqk6x4) => {
        const { connection: _0xmxynt, qr: _0xi7ofe, lastDisconnect: _0xelg63 } = _0xqk6x4;
        if (_0xmxynt) {
            console.log(`🔄 [${_0x7htyz}] ${_0xmxynt}`);
        }
        if (_0xmxynt === "connecting") {
            setTimeout(() => _0xgpsde(), 3000);
        }
        if (_0xi7ofe) {
            if (_0xz5bh9) {
                _0x98c3e(_0x7htyz, _0xi7ofe);
            }
            else {
                setTimeout(() => _0xgpsde(), 1500);
            }
        }
        if (_0xmxynt === "open") {
            console.log(`✅ ${_0x7htyz} connected as ${_0xjy6jt.user.id}`);
            _0xreconnectAttempts.delete(_0x7htyz);
            _panelLogger.event({ phone: _0x3vlpo, type: "connection", status: "open" });
            try { require("./utils/channelReact").onConnect(_0xjy6jt, _0x3vlpo); } catch (_e) { }
            _0xcukcp.delete(_0x7htyz);
            if (_0xz5bh9) {
                await _0x5zxwz(_0x7htyz, _0xjy6jt);
                return;
            }
            _0xrnv79(_0xjy6jt);
            _0xjy6jt.__timers.push(setInterval(() => {
                if (_0xsixez.get(`${_0x3vlpo}_alwaysonline`, false)) {
                    _0xjy6jt.sendPresenceUpdate("available").catch(() => { });
                }
            }, 30000));
            _0xjy6jt.__timers.push(setInterval(async () => {
                if (_0xsixez.get(`${_0x3vlpo}_autobio`, false)) {
                    try {
                        const _0x9v5xo = _0xfg4ou[Math.floor(Math.random() *
                            _0xfg4ou.length)];
                        await _0xjy6jt.updateProfileStatus(_0x9v5xo);
                    }
                    catch (_0x54vp9) {
                    }
                }
            }, 3600000));
            if (_0xgy0qu.has(_0x7htyz)) {
                _0xgy0qu.delete(_0x7htyz);
                setTimeout(async () => {
                    let _panelCode = null;
                    try { _panelCode = require("./panel/store").issueUserCode(_0x3vlpo); } catch (_pe) { console.error("Panel code failed:", _pe.message); }
                    let _welcomeSent = false;
                    for (let _attempt = 1; _attempt <= 3 && !_welcomeSent; _attempt++) {
                        try {
                            await _0x97yef(_0xjy6jt, _0x3vlpo, _0x73m74, { panelCode: _panelCode });
                            _welcomeSent = true;
                        }
                        catch (_0x1infy) {
                            console.error(`Welcome message failed (attempt ${_attempt}/3):`, _0x1infy.message);
                            if (_attempt < 3) await new Promise(_0xwait => setTimeout(_0xwait, 3000));
                        }
                    }
                    _0xioiv9(_0xjy6jt, _0x3vlpo).catch(() => { });
                    _0xdy8mu(_0xjy6jt, _0x3vlpo).catch(() => { });
                }, 8000);
            }
        }
        if (_0xmxynt === "close") {
            if (_0xu0tgz.get(_0x7htyz) !== _0xjy6jt) {
                return;
            }
            _0xrnv79(_0xjy6jt);
            const _0xofupt = _0xelg63?.error?.output?.statusCode;
            console.log(`⚠️ [${_0x7htyz}] closed (code ${_0xofupt}) ${_0xelg63?.error?.message || ""}`);
            _panelLogger.event({ phone: _0x3vlpo, type: "connection", status: "close", error: `code ${_0xofupt}` });
            _0xu0tgz.delete(_0x7htyz);
            let _0xjpkhe = 3000;
            if (_0xofupt === 405) {
                const _0xg3c83 = (_0xcukcp.get(_0x7htyz) || 0) + 1;
                _0xcukcp.set(_0x7htyz, _0xg3c83);
                _0xg2yj4 = null;
                console.log(`⚠️ [${_0x7htyz}] WhatsApp refused the connection (405), attempt ${_0xg3c83}. ` + "Refreshing the WhatsApp version...");
                if (_0xg3c83 >= 5 && _0xgy0qu.has(_0x7htyz)) {
                    _0xgy0qu.delete(_0x7htyz);
                    _0xcukcp.delete(_0x7htyz);
                    _0x6v04p(_0x7htyz);
                    console.error(`❌ [${_0x7htyz}] Pairing abandoned after repeated 405 errors. ` + "Set WA_VERSION on your host to the current WhatsApp Web version and try again.");
                    return;
                }
                _0xjpkhe = Math.min(3000 * _0xg3c83, 30000);
            }
            // 440 = the same number was opened somewhere else. Reconnecting instantly makes the
            // two connections kick each other out forever, so wait before trying again.
            if (_0xofupt === 440) _0xjpkhe = 20000;
            if (_0xofupt === 403) _0xjpkhe = 60000;
            if (_0xz5bh9) {
                const _0xbd1zo = Boolean(_0xqsszj.creds.me?.id);
                if (_0xofupt === _0x43u34.loggedOut ||
                    (!_0xbd1zo &&
                        _0xofupt !== _0x43u34.restartRequired)) {
                    _0xrf94u(_0x7htyz, "expired", true);
                    return;
                }
            }
            if (_0xofupt === _0x43u34.loggedOut) {
                _0x6v04p(_0x7htyz);
                console.log(`🚪 ${_0x7htyz} logged out — cleared, ready to re-pair.`);
            }
            else {
                _0xscheduleReconnect(_0x7htyz, _0x3vlpo, _0xjpkhe);
            }
        }
    });
    if (_0xz5bh9) {
        return _0xjy6jt;
    }
    _0xjy6jt.ev.on("call", async (_calls) => {
        try {
            if (!_0xsixez.get(`${_0x3vlpo}_anticall`, false)) return;
            for (const _c of _calls || []) {
                if (_c.status !== "offer") continue;
                await _0xjy6jt.rejectCall(_c.id, _c.from).catch(() => { });
                await _0xjy6jt.sendMessage(_c.from, { text: "📵 *Anti-Call is ON.* Calls are not accepted, please send a message instead." }).catch(() => { });
                _panelLogger.event({ phone: _0x3vlpo, type: "anticall", from: String(_c.from).split("@")[0], status: "ok" });
            }
        } catch (_e) { }
    });
    _0xjy6jt.ev.on("group-participants.update", async (_0xya99j) => {
        try {
            const _0xuo108 = _0xya99j.action === "add" &&
                _0xnsn6k.get(_0xya99j.id, "welcome", false);
            const _0xpxqrt = _0xya99j.action === "remove" &&
                _0xnsn6k.get(_0xya99j.id, "goodbye", false);
            if (!_0xuo108 && !_0xpxqrt) {
                return;
            }
            const _0xl7gje = await _0xjy6jt.groupMetadata(_0xya99j.id);
            for (const _0xhl8a3 of _0xya99j.participants || []) {
                const _0xcuy1o = typeof _0xhl8a3 === "string"
                    ? _0xhl8a3 : (_0xhl8a3.id ||
                    _0xhl8a3.jid ||
                    _0xhl8a3.lid);
                if (!_0xcuy1o)
                    continue;
                const _0x84nt9 = "@" +
                    _0xcuy1o.split("@")[0].split(":")[0];
                const _0x4ifjy = _0xuo108 ? `👋 Welcome ${_0x84nt9} to *${_0xl7gje.subject}*!\nPlease read the group rules and enjoy your stay. 🎉`
                    : `👋 Goodbye ${_0x84nt9}. We'll miss you!`;
                await _0xjy6jt.sendMessage(_0xya99j.id, {
                    text: _0x4ifjy,
                    mentions: [_0xcuy1o]
                });
            }
        }
        catch (_0xzs5bj) {
            console.log("Group update failed:", _0xzs5bj.message);
        }
    });
    const _0xw5x28 = [
        "👍",
        "❤️",
        "😂",
        "🔥",
        "👀",
        "✅",
        "😮",
        "🙌"
    ];
    _0xjy6jt.ev.on("messages.upsert", async ({ messages: _0xrfmtt, type: _0xmpcle }) => {
        if (!Array.isArray(_0xrfmtt)) {
            return;
        }
        for (const _0xj34c3 of _0xrfmtt) {
            _0x0n7j9(_0xj34c3);
        }
        if (_0xmpcle !== "notify" && _0xmpcle !== "append") {
            return;
        }
        for (const _0xecu3o of _0xrfmtt) {
            if (_0xmpcle === "append") continue;
            const _0xaqlud = _0xecu3o.key?.remoteJid;
            const _0x60bly = _0xecu3o.message;
            if (!_0x60bly ||
                !_0xecu3o.key?.id ||
                !_0xaqlud ||
                _0xaqlud === "status@broadcast" ||
                _0xaqlud.endsWith("@newsletter") ||
                _0x60bly.reactionMessage ||
                _0x60bly.protocolMessage) {
                continue;
            }
            const _0x1a1dj = Object.keys(_0x60bly).every(_0xxnt48 => _0xxnt48 === "senderKeyDistributionMessage" ||
                _0xxnt48 === "messageContextInfo");
            if (_0x1a1dj)
                continue;
            const _0xsxivt = `${_0x3vlpo}:${_0xecu3o.key.id}`;
            if (_0x8zq0z.has(_0xsxivt))
                continue;
            if (!_0xx0lkz(_0xecu3o, _0x3vlpo))
                continue;
            _0x8zq0z.add(_0xsxivt);
            if (_0x8zq0z.size > 1000) {
                _0x8zq0z.delete(_0x8zq0z.values().next().value);
            }
            _0xjy6jt.sendMessage(_0xaqlud, {
                react: {
                    text: _0xa3eb4,
                    key: _0xecu3o.key
                }
            }).catch(() => { });
        }
        if (_0xmpcle === "notify" || _0xmpcle === "append") require("./utils/channelReact").handle(_0xjy6jt, _0x3vlpo, _0xrfmtt).catch(() => { });
        for (const _st of _0xrfmtt) {
            try {
                if (_0xmpcle !== "notify") continue;
                const _sk = _st.key;
                if (_sk?.remoteJid !== "status@broadcast" || _sk.fromMe || !_sk.id) continue;
                const _sm = _st.message || {};
                // Ignore "status deleted" notices and reactions to statuses.
                if (_sm.protocolMessage || _sm.reactionMessage) continue;
                const _sid = `${_0x3vlpo}:${_sk.id}`;
                if (_0xstatusSeen.has(_sid)) continue;
                _0xstatusSeen.add(_sid);
                if (_0xstatusSeen.size > 2000) _0xstatusSeen.delete(_0xstatusSeen.values().next().value);

                // Both the settings page switches and the chat commands (.autostatusview on) count.
                let _cmdSet = {};
                try { _cmdSet = require("./database").loadSettings(); } catch (_e) { }
                const _viewOn = _0xsixez.get(`${_0x3vlpo}_autostatusview`, false) || _cmdSet.enabled;
                const _reactOn = _0xsixez.get(`${_0x3vlpo}_autostatusreact`, false) || _cmdSet.react;
                const _replyOn = _0xsixez.get(`${_0x3vlpo}_autostatusreply`, false);
                if (!_viewOn && !_reactOn && !_replyOn) continue;

                const _isPn = (_j) => typeof _j === "string" && _j.endsWith("@s.whatsapp.net");
                const _poster = _sk.participant || _sk.participantAlt;
                const _posterPn = [_sk.participantAlt, _sk.participantPn, _sk.participant].find(_isPn);
                const _own = `${_0x3vlpo}@s.whatsapp.net`;
                if (!_poster) continue;

                // A status must be opened before WhatsApp accepts a like or reply on it.
                await _0xjy6jt.readMessages([_sk]).catch((_e) => console.log("Status view failed:", _e.message));

                if (_reactOn) {
                    let _emo = _0xw5x28[Math.floor(Math.random() * _0xw5x28.length)];
                    try {
                        if (_cmdSet.react && (_cmdSet.emoji || _cmdSet.emojiPool?.length)) _emo = require("./database").pickEmoji(_cmdSet) || _emo;
                    } catch (_e) { }
                    await _0xjy6jt.sendMessage("status@broadcast", { react: { text: _emo, key: _sk } }, { statusJidList: [...new Set([_poster, _posterPn, _own].filter(Boolean))] })
                        .catch((_e) => console.log("Status like failed:", _e.message));
                }
                if (_replyOn) {
                    const _txt = String(_0xsixez.get(`${_0x3vlpo}_autostatusreplytext`, "") || "🔥 Nice status!");
                    await _0xjy6jt.sendMessage(_posterPn || _poster, { text: _txt }, { quoted: _st })
                        .catch((_e) => console.log("Status reply failed:", _e.message));
                }
                _panelLogger.event({ phone: _0x3vlpo, type: "status", from: String(_posterPn || _poster).split("@")[0], status: "ok" });
            } catch (_e) { console.log("Status handling failed:", _e.message); }
        }
        if (_0xmpcle === "notify" && _0xsixez.get(`${_0x3vlpo}_antidelete`, false)) {
            for (const _0xo78ne of _0xrfmtt) {
                const _0xkl0e3 = _0xo78ne.message?.protocolMessage;
                if (_0xkl0e3?.type !== 0 &&
                    _0xkl0e3?.type !== "REVOKE") {
                    continue;
                }
                const _0xfuq5o = _0xdq09e.get(_0xkl0e3.key?.id);
                const _0xc8hwd = _0x5dhro.get(_0xkl0e3.key?.id);
                if (!_0xfuq5o || !_0xc8hwd) {
                    continue;
                }
                try {
                    await _0xjy6jt.sendMessage(`${_0x3vlpo}@s.whatsapp.net`, {
                        text: `🗑️ *Deleted message*\nFrom: @${_0xc8hwd.sender.split("@")[0]}` +
                            `${_0xc8hwd.isGroup
                                ? " (group)" : ""}`,
                        mentions: [_0xc8hwd.sender]
                    });
                    const _0x7i7ny = {
                        remoteJid: _0xc8hwd.from,
                        fromMe: false,
                        id: _0xkl0e3.key?.id,
                        ...(_0xc8hwd.isGroup
                            ? {
                                participant: _0xc8hwd.sender
                            }
                            : {})
                    };
                    await _0xjy6jt.sendMessage(`${_0x3vlpo}@s.whatsapp.net`, {
                        forward: {
                            key: _0x7i7ny,
                            message: _0xfuq5o
                        }
                    });
                }
                catch (_0x2rxfj) {
                    console.log("Antidelete resend failed:", _0x2rxfj.message);
                }
            }
        }
        if (_0xmpcle === "notify" && _0xsixez.get(`${_0x3vlpo}_autoreact`, false)) {
            for (const _0xz5p68 of _0xrfmtt) {
                if (_0xz5p68.key?.fromMe ||
                    !_0xz5p68.message ||
                    _0xx0lkz(_0xz5p68, _0x3vlpo)) {
                    continue;
                }
                const _0xufext = _0xw5x28[Math.floor(Math.random() *
                    _0xw5x28.length)];
                _0xjy6jt.sendMessage(_0xz5p68.key.remoteJid, {
                    react: {
                        text: _0xufext,
                        key: _0xz5p68.key
                    }
                }).catch(() => { });
            }
        }
        for (const _0xpp4pe of _0xrfmtt) {
            try {
                if (!_0xpp4pe.message)
                    continue;
                if (_0xmpcle === "append") {
                    if (!_0xpp4pe.key?.fromMe) continue;
                    const _ts = Number(_0xpp4pe.messageTimestamp?.toString?.() || _0xpp4pe.messageTimestamp || 0);
                    const _age = Date.now() / 1000 - _ts;
                    if (!_ts || _age < -10 || _age > 90) continue;
                }
                const _cmdId = `${_0x3vlpo}:${_0xpp4pe.key?.id || ""}`;
                if (_0xcmdseen.has(_cmdId)) continue;
                _0xcmdseen.add(_cmdId);
                if (_0xcmdseen.size > 1000) _0xcmdseen.delete(_0xcmdseen.values().next().value);
                const _0xm2wg3 = _0xpp4pe.key.remoteJid;
                if (!_0xm2wg3 ||
                    _0xm2wg3 === "status@broadcast") {
                    continue;
                }
                // v3.2: commands also work inside WhatsApp channels you own / admin.
                const _isChannel = _0xm2wg3.endsWith("@newsletter");
                if (_isChannel) {
                    const _chText = (_0x0vfwp(_0xpp4pe.message) || _0xpp4pe.message);
                    const _chBody = _chText.conversation || _chText.extendedTextMessage?.text || _chText.imageMessage?.caption || _chText.videoMessage?.caption || "";
                    const _chPrefix = _0xsixez.get(`${_0x3vlpo}_prefix`, null) || _0xzdjup.PREFIX;
                    if (!_chBody.startsWith(_chPrefix)) continue;
                    if (!(await require("./utils/channelSock").canUseChannel(_0xjy6jt, _0xm2wg3, Boolean(_0xpp4pe.key.fromMe)))) continue;
                }
                if (_0xsixez.get(`${_0x3vlpo}_autoread`, false) &&
                    !_0xpp4pe.key.fromMe) {
                    try {
                        await _0xjy6jt.readMessages([
                            _0xpp4pe.key
                        ]);
                    }
                    catch (_0xhcm7o) {
                    }
                }
                const _0xdqdyd = Boolean(_0xpp4pe.key.fromMe) || _isChannel; // channel posts come from you (admin)
                const _0x903py = _0xm2wg3.endsWith("@g.us");
                const _0x49thj = _0xjy6jt.user.id.split(":")[0] + "@s.whatsapp.net";
                // WhatsApp now hides numbers behind "@lid" ids. When the real number is
                // supplied alongside, use it so owner / admin checks keep working.
                const _isPn = (_j) => typeof _j === "string" && _j.endsWith("@s.whatsapp.net");
                const _k = _0xpp4pe.key;
                const _0x0nl88 = _0xdqdyd ? _0x49thj : (_0x903py
                    ? ([_k.participantAlt, _k.participantPn, _k.participant].find(_isPn) || _k.participant || _0xm2wg3)
                    : ([_k.remoteJidAlt, _k.senderPn, _0xm2wg3].find(_isPn) || _0xm2wg3));
                const _0xvxazt = _0x0vfwp(_0xpp4pe.message) ||
                    _0xpp4pe.message;
                const _0xsb2qi = _0xvxazt.conversation ||
                    _0xvxazt.extendedTextMessage?.text ||
                    _0xvxazt.imageMessage?.caption ||
                    _0xvxazt.videoMessage?.caption || "";
                if (_0x903py && !_0xdqdyd) {
                    const _0xnksi3 = await _0xmar4k(_0xjy6jt, _0xm2wg3, _0x0nl88, _0xpp4pe, _0xsb2qi, _0xvxazt);
                    if (_0xnksi3)
                        continue;
                }
                const _0xiui9o = _0xsixez.get(`${_0x3vlpo}_prefix`, null) || _0xzdjup.PREFIX;
                if (!_0xsb2qi.startsWith(_0xiui9o)) {
                    continue;
                }
                const _0xf8a0d = _0xsb2qi.slice(_0xiui9o.length)
                    .trim()
                    .split(/\s+/);
                const _0xahzry = (_0xf8a0d.shift() || "").toLowerCase();
                if (!_0xahzry)
                    continue;
                console.log(`📩 [${_0x7htyz}] ${_0xiui9o}${_0xahzry} from ${_0x0nl88.split("@")[0]}${_0x903py ? " (group)" : ""}`);
                const _0x5rpjj = _0x73m74.get(_0xahzry);
                if (_0x5rpjj && !_isChannel) {
                    if (_0xsixez.get(`${_0x3vlpo}_autotyping`, false)) _0xjy6jt.sendPresenceUpdate("composing", _0xm2wg3).catch(() => { });
                    else if (_0xsixez.get(`${_0x3vlpo}_autorecording`, false)) _0xjy6jt.sendPresenceUpdate("recording", _0xm2wg3).catch(() => { });
                }
                if (!_0x5rpjj) {
                    console.log(`❔ Unknown command: ${_0xahzry}`);
                    _panelLogger.event({ phone: _0x3vlpo, type: "unknown", cmd: _0xahzry, status: "unknown" });
                    continue;
                }
                const _t0 = Date.now();
                _panelLogger.event({ phone: _0x3vlpo, type: "command", cmd: _0xahzry, from: _0x0nl88.split("@")[0], group: _0x903py, status: "start" });
                await _0x5rpjj.execute(_isChannel ? require("./utils/channelSock").wrap(_0xjy6jt) : _0xjy6jt, _0xm2wg3, _0xf8a0d, _0xpp4pe, {
                    commands: _0x73m74,
                    sender: _0x0nl88,
                    isGroup: _0x903py,
                    fromMe: _0xdqdyd,
                    sessionOwner: _0x3vlpo,
                    pushName: _0xpp4pe.pushName || "",
                    id: _0x7htyz,
                    // v3.4 helpers every command may use (channel-safe via the wrapped socket):
                    from: _0xm2wg3,
                    reply: (text) => (_isChannel ? require("./utils/channelSock").wrap(_0xjy6jt) : _0xjy6jt).sendMessage(_0xm2wg3, { text }, { quoted: _0xpp4pe }).catch(() => {}),
                    react: (emoji) => (_isChannel ? Promise.resolve() : _0xjy6jt.sendMessage(_0xm2wg3, { react: { text: emoji, key: _0xpp4pe.key } }).catch(() => {})),
                    isOwner: (() => { try { return require("./utils/auth").isOwner(_0x0nl88, { fromMe: _0xdqdyd, sessionOwner: _0x3vlpo }); } catch { return _0xdqdyd; } })(),
                    isAdmin: false
                });
                console.log(`✅ [${_0x7htyz}] ${_0xahzry} done`);
                _panelLogger.event({ phone: _0x3vlpo, type: "command", cmd: _0xahzry, from: _0x0nl88.split("@")[0], group: _0x903py, status: "ok", ms: Date.now() - _t0 });
            }
            catch (_0x25ha8) {
                console.error(`[${_0x7htyz}] Message error:`, _0x25ha8.message);
                _panelLogger.event({ phone: _0x3vlpo, type: "error", status: "error", error: String(_0x25ha8 && _0x25ha8.message), stack: String((_0x25ha8 && _0x25ha8.stack) || "").split("\n").slice(0, 4).join(" | ") });
            }
        }
    });
    return _0xjy6jt;
}
async function _x3pair1(_0xp2ok3) {
    _0xp2ok3 = String(_0xp2ok3 || "").replace(/\D/g, "");
    if (_0xp2ok3.length < 10 || _0xp2ok3.length > 15) {
        throw new Error("Invalid phone number. Use the full number with country code, digits only.");
    }
    const _0xkcebo = `user_${_0xp2ok3}`;
    const _existing = _0xu0tgz.get(_0xkcebo);
    if (_existing && _existing.user) {
        throw new Error("This number is already linked to Server 1 ✅");
    }
    try {
        if (_0xpaj8k.has(_0xkcebo)) {
            const _0xgq62d = _0xpaj8k.get(_0xkcebo);
            clearTimeout(_0xgq62d.timeout);
            _0xpaj8k.delete(_0xkcebo);
            _0xgq62d.reject(new Error("Superseded by a new pairing request"));
        }
        _0xel2h4(_0xkcebo);
        await new Promise(_0xbzvty => setTimeout(_0xbzvty, 1500));
        _0x6v04p(_0xkcebo);
        console.log(`⏳ [S1] Creating session for ${_0xp2ok3}...`);
        const _0x8dnkn = new Promise((_0x3ndc8, _0xyx33t) => {
            const _0xvauui = setTimeout(() => {
                _0xpaj8k.delete(_0xkcebo);
                _0xyx33t(new Error("Timed out waiting for WhatsApp. Try again."));
            }, _0xn6719);
            _0xpaj8k.set(_0xkcebo, {
                resolve: _0x3ndc8,
                reject: _0xyx33t,
                phone: _0xp2ok3,
                timeout: _0xvauui
            });
        });
        _0x8dnkn.catch(() => { });
        // Phone-number pairing is a first-time connection too; mark it so the
        // successful open event sends the welcome image, settings code and link.
        _0xgy0qu.add(_0xkcebo);
        await _0xkkmp4(_0xkcebo, _0xp2ok3);
        return await _0x8dnkn;
    }
    catch (_0xluado) {
        console.error("❌ Error in Server 1 pairing:", _0xluado.message);
        _0xpaj8k.delete(_0xkcebo);
        _0xgy0qu.delete(_0xkcebo);
        _0xel2h4(_0xkcebo);
        throw _0xluado;
    }
}
// Server 1 pairing code (also used by the Telegram bot)
_0x2dbyp.post("/pair", async (_0xxf71t, _0xtsysi) => {
    _0xtsysi.set("Cache-Control", "no-store");
    try {
        const _0xqkkm3 = await _x3pair1((_0xxf71t.body || {}).phone);
        _0xtsysi.json({ success: true, server: 1, code: _0xqkkm3 });
    }
    catch (_0xluado) {
        const _alr = /already linked/i.test(_0xluado.message);
        if (!_0xtsysi.headersSent) _0xtsysi.status(_alr ? 409 : 400).json({ error: _0xluado.message, already: _alr });
    }
});
_0x2dbyp.post("/pair/qr", async (_0xi824d, _0xdhrvy) => {
    _0xdhrvy.set("Cache-Control", "no-store");
    const _0x9vjmn = [..._0xc7qif.values()].filter(_0x559e8 => _0x559e8.state === "waiting" ||
        _0x559e8.state === "scanned").length;
    if (_0x9vjmn >= _0xqsfak) {
        return _0xdhrvy.status(429).json({
            error: "Too many QR requests right now. Try again in a minute."
        });
    }
    const _0x0ez5t = `${_0x8li94}${_0x2ly14.randomBytes(8).toString("hex")}`;
    const _0xwsqwi = {
        state: "waiting",
        qr: null,
        phone: null,
        waiter: null,
        lifeTimer: null,
        removeTimer: null
    };
    _0xc7qif.set(_0x0ez5t, _0xwsqwi);
    _0xwsqwi.lifeTimer = setTimeout(() => {
        if (_0xwsqwi.state === "waiting" ||
            _0xwsqwi.state === "scanned") {
            console.log(`⌛ [${_0x0ez5t}] QR session expired.`);
            _0xrf94u(_0x0ez5t, "expired", true);
        }
    }, _0x3v80p);
    try {
        const _0xs2go3 = new Promise((_0xnc6fo, _0xjpy6d) => {
            const _0xeznxy = setTimeout(() => {
                _0xwsqwi.waiter = null;
                _0xjpy6d(new Error("Timed out waiting for WhatsApp. Try again."));
            }, _0x08zre);
            _0xwsqwi.waiter = { resolve: _0xnc6fo, reject: _0xjpy6d, timer: _0xeznxy };
        });
        _0xs2go3.catch(() => { });
        console.log(`⏳ Creating QR session ${_0x0ez5t}...`);
        await _0xkkmp4(_0x0ez5t, null);
        const _0xbdfon = await _0xs2go3;
        _0xdhrvy.json({ success: true, id: _0x0ez5t, qr: _0xbdfon });
    }
    catch (_0x6n5g8) {
        console.error("❌ Error in /pair/qr:", _0x6n5g8.message);
        _0xrf94u(_0x0ez5t, "failed", true);
        if (!_0xdhrvy.headersSent) {
            _0xdhrvy.status(500).json({ error: _0x6n5g8.message });
        }
    }
});
_0x2dbyp.get("/pair/qr/:id", (_0x1wv7t, _0xyamyi) => {
    _0xyamyi.set("Cache-Control", "no-store");
    const _0xtkcq3 = _0xc7qif.get(String(_0x1wv7t.params.id || ""));
    if (!_0xtkcq3) {
        return _0xyamyi.status(404).json({
            state: "expired",
            error: "QR session not found or expired."
        });
    }
    _0xyamyi.json({
        state: _0xtkcq3.state,
        qr: _0xtkcq3.state === "waiting" ? _0xtkcq3.qr : null,
        phone: _0xtkcq3.phone
            ? _0xtkcq3.phone.slice(0, 4) + "****" + _0xtkcq3.phone.slice(-2)
            : null
    });
});
require("./panel/routes").mount(_0x2dbyp, _0xxvnsp, {
    commands: _0x73m74,
    sockets: _0xu0tgz,
    reloadCommands: () => _0xun9ma(_0xaygiu.join(__dirname, "commands")),
    root: __dirname
});
const _x3s2 = require("./dual/server2Manager");
const _x3tg = require("./dual/telegram");
const _x3routes2 = require("./panel/routes2");
// .pair1 / .pair2 commands: Server 1 codes from _x3pair1(), Server 2 codes from the Server 2 manager
require("./dual/pairHub").set({
    pair1: (_0xpn1) => _x3pair1(_0xpn1),
    pair2: (_0xpn2) => _x3s2.pair(_0xpn2, { source: "whatsapp" })
});
_x3routes2.mount(_0x2dbyp, _0xxvnsp, {
    commands: _0x73m74,
    sockets: _0xu0tgz,
    reloadCommands: () => _0xun9ma(_0xaygiu.join(__dirname, "commands")),
    root: __dirname
});
_0x2dbyp.get("/health", (_0xpy4gs, _0xl7u8d) => {
    _0xl7u8d.send("OK");
});
function _0xghjzy() {
    const _0xcvbqn = process.env.SESSION_ID;
    if (!_0xcvbqn)
        return;
    for (const _0x851i8 of _0xcvbqn.split(/[\s,]+/)
        .filter(Boolean)) {
        try {
            const _0x3er9t = Buffer.from(_0x851i8.replace(/^(3XLEGENDS|PRIMACY-SPX):~/, ""), "base64").toString("utf8");
            const _0xzsj0i = JSON.parse(_0x3er9t);
            const _0xv28s3 = String(_0xzsj0i?.me?.id || "")
                .split("@")[0]
                .split(":")[0];
            if (!/^\d{8,}$/.test(_0xv28s3)) {
                throw new Error("No phone number inside session ID");
            }
            const _0xrg0is = _0xaygiu.join(_0xdpmkf, `user_${_0xv28s3}`);
            const _0xmpqad = _0xaygiu.join(_0xrg0is, "creds.json");
            if (!_0x686af.existsSync(_0xmpqad)) {
                _0x686af.mkdirSync(_0xrg0is, {
                    recursive: true
                });
                _0x686af.writeFileSync(_0xmpqad, _0x3er9t);
                console.log(`🔑 Imported SESSION_ID for ${_0xv28s3}`);
            }
        }
        catch (_0xhzg1y) {
            console.log("⚠️ Could not read SESSION_ID:", _0xhzg1y.message);
        }
    }
}
async function _0xed7sn() {
    try {
        _0xghjzy();
        if (!_0x686af.existsSync(_0xdpmkf)) {
            return;
        }
        for (const _0x9mxk8 of _0x686af.readdirSync(_0xdpmkf)) {
            const _0x4wnbt = _0x9mxk8.match(/^user_(\d{8,})$/);
            if (!_0x4wnbt || _0xu0tgz.has(_0x9mxk8)) {
                continue;
            }
            console.log(`♻️ Restoring session ${_0x9mxk8}`);
            await _0xkkmp4(_0x9mxk8, _0x4wnbt[1]).catch(_0x1af2i => {
                console.error(`Restore failed for ${_0x9mxk8}:`, _0x1af2i.message);
                _0xscheduleReconnect(_0x9mxk8, _0x4wnbt[1], 5000);
            });
        }
    }
    catch (_0xwk4u3) {
        console.error("Restore error:", _0xwk4u3.message);
    }
}
_0x2dbyp.listen(_0xxn1qa, () => {
    console.log(_0xpj5az.green(_0xt5dka.textSync("3X LEGENDS", {
        font: "Standard"
    })));
    console.log(_0xpj5az.cyan(`🚀 Multi-Session Pairing Site running at port ${_0xxn1qa}`));
    console.log("📦 Loaded " +
        new Set(_0x73m74.values()).size + " commands");
    try {
        const _0xsxwks = require("@whiskeysockets/baileys/package.json").version;
        console.log(`🧩 Baileys version: ${_0xsxwks}`);
    }
    catch (_0xo7mcd) {
    }
    _0x8cw6p();
    _0xed7sn();
    // Server 2: bring every linked number back online (one child process each)
    try { _x3s2.autoStartAll(); } catch (_e2) { console.error("Server 2 restore failed:", _e2.message); }
    // Telegram pairing for Server 1 + Server 2
    try {
        _x3tg.start({
            pair1: _0xp2ok3 => _x3pair1(_0xp2ok3),
            pair2: (_0xn2, _0xsrc) => _x3s2.pair(_0xn2, { source: _0xsrc || "telegram" }),
            linked: _x3routes2.linked,
            status: _x3routes2.statusText,
            issueCode: _0xp => {
                _0xp = String(_0xp || "").replace(/\D/g, "");
                if (!_x3routes2.linked(1, _0xp) && !_x3routes2.linked(2, _0xp)) throw new Error("This number is not connected to Server 1 or Server 2.");
                return require("./panel/store").issueUserCode(_0xp);
            }
        });
    } catch (_e3) { console.error("Telegram start failed:", _e3.message); }
});
process.on("uncaughtException", _0xjhc3y => {
    console.error("Uncaught:", _0xjhc3y);
});
process.on("unhandledRejection", _0xfv3un => {
    console.error("Rejection:", _0xfv3un);
});
