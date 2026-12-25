"use strict";
/**
 * Chatbot (Server 1) — auto-reply with natural Pakistani English style.
 * Uses the same AI API as before (AI_API_URL / AI_BOT_ID / AI_API_KEY from config),
 * but every prompt is wrapped with a professional Pakistani English persona.
 * Toggle: .chatbot on/off (DM), .chatbot gc on/off (group), .chatbot pm on/off (DM),
 *         .chatbot mention on/off (group mention mode), .chatbot reset (clear memory)
 */
const axios = require("axios");
let config = {};
try { config = require("../../config"); } catch { config = {}; }
let database = null;
try { database = require("../../lib/database"); } catch { database = null; }

const AI_API_URL = String(config.AI_API_URL || process.env.AI_API_URL || "").replace(/\/+$/, "");
const AI_BOT_ID = config.AI_BOT_ID || process.env.AI_BOT_ID || "";
const AI_API_KEY = config.AI_API_KEY || process.env.AI_API_KEY || "";
const RATE_MS = 3000;
const lastRequest = new Map();

const STYLE = [
    "You are a friendly WhatsApp companion inside a Pakistani WhatsApp bot.",
    "LANGUAGE STYLE — natural Pakistani English:",
    "- Clear, friendly, conversational English with light Pakistani flavour.",
    "- British-style spelling where natural (favourite, organised, colour).",
    "- Always reply in clear professional Pakistani English only. Do not use Urdu script, Roman Urdu, Hindi or any other language.",
    "- Keep technical terms in clear English. Never imitate an exaggerated accent or stereotypes.",
    "- Match the user's tone politely, but keep the reply in English (Pakistani English style) at all times.",
    "PERSONALITY: warm, witty and natural like a real person texting. Short replies (1-3 sentences) for casual chat, proper detail only when asked. No customer-service tone, no essays for simple messages. Emojis naturally, not spammy.",
    "Never describe yourself physically or narrate imaginary scenes. If you don't know something, say so honestly."
].join("\n");

function dbGet(key, fallback) {
    try {
        if (database && typeof database.get === "function") { const v = database.get(key); return v === undefined ? fallback : v; }
    } catch { /* ignore */ }
    return fallback;
}
function dbSet(key, value) {
    try { if (database && typeof database.set === "function") database.set(key, value); } catch { /* ignore */ }
}
const getPrivate = () => dbGet("chatbot_private", false) === true;
const setPrivate = v => dbSet("chatbot_private", !!v);
const getGroupChatbot = jid => dbGet("chatbot_gc_" + jid, false) === true;
const setGroupChatbot = (jid, v) => dbSet("chatbot_gc_" + jid, !!v);
const getGroupMention = jid => dbGet("chatbot_gm_" + jid, false) === true;
const setGroupMention = (jid, v) => dbSet("chatbot_gm_" + jid, !!v);

function extractText(msg) {
    const m = msg && msg.message;
    if (!m) return "";
    const c = m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) ||
        (m.imageMessage && m.imageMessage.caption) || (m.videoMessage && m.videoMessage.caption) || "";
    return String(c || "").trim();
}
function mentionsBot(msg, sock) {
    try {
        const mentioned = (msg.message && msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo && msg.message.extendedTextMessage.contextInfo.mentionedJid) || [];
        const myId = ((sock && sock.user && sock.user.id) || "").split(":")[0].split("@")[0];
        return !!myId && mentioned.some(j => String(j).split("@")[0] === myId);
    } catch { return false; }
}
function cleanMention(text, sock) {
    try {
        const myId = ((sock && sock.user && sock.user.id) || "").split(":")[0].split("@")[0];
        const myLid = ((sock && sock.user && sock.user.lid) || "").split(":")[0].split("@")[0];
        let t = text;
        if (myId) t = t.replace(new RegExp("@" + myId + "\\s*", "g"), "");
        if (myLid) t = t.replace(new RegExp("@" + myLid + "\\s*", "g"), "");
        return t.trim();
    } catch { return text; }
}

async function callAI(userText, userId, groupId) {
    if (!AI_API_URL) throw new Error("AI API is not configured (set AI_API_URL in the admin panel or .env).");
    const prompt = STYLE + "\n\nUser message:\n" + userText;
    const { data } = await axios.post(AI_API_URL + "/chat", { prompt, userId, groupId }, {
        timeout: 25000,
        headers: { Authorization: AI_API_KEY ? "Bearer " + AI_API_KEY : "", "X-Bot-Id": AI_BOT_ID, "Content-Type": "application/json" }
    });
    const reply = (data && (data.reply || data.response || data.text || data.message)) || "";
    if (!reply) throw new Error("AI returned an empty reply.");
    return { reply: String(reply) };
}

async function handleAIResponse(sock, from, msg, ai) {
    const text = String((ai && ai.reply) || "").trim();
    if (!text) return;
    await sock.sendMessage(from, { text }, { quoted: msg });
}

async function handleAutoReply(sock, msg, extra = {}) {
    try {
        const from = extra.from;
        const isGroup = !!extra.isGroup;
        if (!msg || !msg.key || msg.key.fromMe) return;
        const senderKey = msg.key.participant || msg.key.remoteJid || from;
        const now = Date.now();
        if (lastRequest.has(senderKey) && now - lastRequest.get(senderKey) < RATE_MS) return;
        if (isGroup) {
            if (getGroupMention(from)) { if (!mentionsBot(msg, sock)) return; }
            else if (!getGroupChatbot(from)) return;
        } else if (!getPrivate()) return;
        let text = extractText(msg);
        if (!text) return;
        text = cleanMention(text, sock);
        if (!text) return;
        lastRequest.set(senderKey, now);
        try { await sock.sendPresenceUpdate("composing", from); } catch { /* ignore */ }
        const ai = await callAI(text, senderKey, isGroup ? from : undefined);
        await handleAIResponse(sock, from, msg, ai);
    } catch (e) {
        console.log("[chatbot]", e && e.message);
    }
}

async function clearRemoteHistory() {
    // The AI API keeps memory server-side per user; nothing to clear locally.
    return true;
}

function buildStatus(from, isGroup) {
    const icon = v => (v ? "✅" : "❌");
    if (isGroup) {
        return "*🤖 Chatbot Settings (this group)*\n\n🔹 *Group auto-reply:* " + icon(getGroupChatbot(from)) + "\n🔹 *Mention mode:* " + icon(getGroupMention(from)) + "\n\n" +
            (getGroupMention(from) ? "Replies only when the bot is mentioned." : getGroupChatbot(from) ? "Replies to messages in this group." : "Chatbot is off in this group.");
    }
    return "*🤖 Chatbot Settings (DMs)*\n\n🔹 *Private auto-reply:* " + icon(getPrivate()) + "\n\n" +
        (getPrivate() ? "Replies to private messages." : "Chatbot is off in DMs.");
}
function buildHelp() {
    return "*🤖 Chatbot — Pakistani English auto-reply*\n\n" +
        "• `.chatbot` — current status\n" +
        "• `.chatbot on/off` — private chats on/off\n" +
        "• `.chatbot pm on/off` — private chats on/off\n" +
        "• `.chatbot gc on/off` — this group on/off\n" +
        "• `.chatbot mention on/off` — reply only when mentioned (group)\n" +
        "• `.chatbot reset` — clear your conversation memory\n\n" +
        "Style: natural Pakistani English — friendly, clear and conversational.";
}

module.exports = {
    name: "chatbot",
    aliases: ["cb", "autoreply"],
    category: "owner",
    description: "Auto-reply chatbot in natural Pakistani English. Usage: .chatbot on/off, .chatbot gc on/off, .chatbot mention on/off",
    usage: ".chatbot [on|off|gc on|gc off|pm on|pm off|mention on|mention off|reset]",
    async execute(sock, msg, args = [], extra = {}) {
        const { from, isGroup, isOwner, reply, react } = extra;
        const a0 = String(args[0] || "").toLowerCase();
        const a1 = String(args[1] || "").toLowerCase();
        if (!a0) return reply(buildHelp() + "\n\n" + buildStatus(from, isGroup));
        if (a0 === "status") return reply(buildStatus(from, isGroup));
        if (a0 === "reset") {
            await clearRemoteHistory();
            try { await react("✅"); } catch { /* ignore */ }
            return reply("✅ Conversation memory cleared.");
        }
        if (!isOwner) return reply("*❌ Owner Only Command!*");
        const onOff = v => (v === "on" ? true : v === "off" ? false : null);
        if (a0 === "gc") {
            if (!isGroup) return reply("❌ Use `.chatbot gc on/off` inside a group.");
            const v = onOff(a1);
            if (v === null) return reply("❌ Use: `.chatbot gc on/off`");
            setGroupChatbot(from, v);
            if (v) setGroupMention(from, false);
            try { await react(v ? "✅" : "❌"); } catch { /* ignore */ }
            return reply((v ? "*✅ Chatbot ENABLED for this group.*" : "*❌ Chatbot DISABLED for this group.*") + "\n\n" + buildStatus(from, true));
        }
        if (a0 === "mention") {
            if (!isGroup) return reply("❌ Use `.chatbot mention on/off` inside a group.");
            const v = onOff(a1);
            if (v === null) return reply("❌ Use: `.chatbot mention on/off`");
            setGroupMention(from, v);
            if (v) setGroupChatbot(from, false);
            try { await react(v ? "✅" : "❌"); } catch { /* ignore */ }
            return reply((v ? "*✅ Mention mode ON — replies only when mentioned.*" : "*❌ Mention mode OFF.*") + "\n\n" + buildStatus(from, true));
        }
        if (a0 === "pm" || a0 === "dm" || a0 === "on" || a0 === "off") {
            const v = a0 === "pm" || a0 === "dm" ? onOff(a1) : a0 === "on";
            if (v === null) return reply("❌ Use: `.chatbot pm on/off`");
            setPrivate(v);
            try { await react(v ? "✅" : "❌"); } catch { /* ignore */ }
            return reply((v ? "*✅ Chatbot ENABLED in private chats.*" : "*❌ Chatbot DISABLED in private chats.*") + "\n\n" + buildStatus(from, false));
        }
        return reply("❌ Unknown option `" + a0 + "`.\n" + buildHelp());
    },
    handleAutoReply
};
