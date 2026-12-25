"use strict";

const { isOwner } = require("../utils/auth");
const config = require("../config/config");

const API_BASE = "https://baron0.com";
const API_TIMEOUT_MS = 20000;

function normalizeNumber(value) {
    const number = String(value || "").replace(/\D/g, "");

    if (number.length < 8 || number.length > 15) {
        return null;
    }

    return `+${number}`;
}

async function requestAPI(endpoint, apiKey, payload) {
    const response = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(API_TIMEOUT_MS)
    });

    let body;

    try {
        body = await response.json();
    } catch {
        throw new Error(
            `The ban-check service returned an invalid response (HTTP ${response.status}).`
        );
    }

    if (!response.ok) {
        const detail = body.detail || body.title || "Request failed";
        const requestId = body.requestId
            ? ` Request ID: ${body.requestId}`
            : "";

        throw new Error(
            `${detail} (HTTP ${response.status}).${requestId}`
        );
    }

    return body;
}

function resultText(result) {
    const number = result.number || "Unknown number";

    if (result.status && result.status !== "ok") {
        return [
            `📱 *${number}*`,
            "⚠️ Check could not be completed.",
            result.reason ? `Reason: ${result.reason}` : ""
        ].filter(Boolean).join("\n");
    }

    if (result.banned === true) {
        return [
            `📱 *${number}*`,
            "🔴 *BAN STATUS: BANNED*",
            result.reason ? `Reason: ${result.reason}` : ""
        ].filter(Boolean).join("\n");
    }

    if (result.banned === false) {
        return [
            `📱 *${number}*`,
            "🟢 *BAN STATUS: NOT BANNED*"
        ].join("\n");
    }

    return [
        `📱 *${number}*`,
        "⚠️ The API returned an unknown ban status."
    ].join("\n");
}

module.exports = {
    name: "bancheck",
    aliases: ["checkban", "whatsappban"],
    description: "Check whether a WhatsApp number is reported as banned",
    category: "tools",

    async execute(sock, from, args, msg, extra = {}) {
        const sender =
            extra.sender ||
            msg?.key?.participant ||
            msg?.key?.remoteJid;

        if (!isOwner(sender, extra)) {
            return sock.sendMessage(from, {
                text: "❌ This command is restricted to the session owner."
            }, { quoted: msg });
        }

        const prefix = extra.prefix || config.PREFIX || ".";
        const input = args.filter(Boolean);

        if (
            !input.length ||
            input[0].toLowerCase() === "help"
        ) {
            return sock.sendMessage(from, {
                text: [
                    "╭━━〔 🔎 *WHATSAPP BAN CHECK* 〕━━⬣",
                    `┃ ${prefix}bancheck 923377857866`,
                    "┃ Check one number",
                    "┃",
                    `┃ ${prefix}bancheck 923377857866 923136302967`,
                    "┃ Check multiple numbers",
                    "┃",
                    "┃ Use international numbers",
                    "┃ Include the country code",
                    "╰━━━━━━━━━━━━━━━━━━⬣"
                ].join("\n")
            }, { quoted: msg });
        }

        const apiKey =
            process.env.BANCHECK_API_KEY ||
            config.BANCHECK_API_KEY;

        if (
            !apiKey ||
            apiKey === "PASTE_YOUR_BARON0_API_KEY_HERE"
        ) {
            return sock.sendMessage(from, {
                text: "❌ *BAN CHECK API KEY MISSING*\n\nGet a Baron0 API key and add it as BANCHECK_API_KEY in your hosting provider’s Variables, then restart the bot."
            }, { quoted: msg });
        }

        const numbers = input.map(normalizeNumber);

        const invalid = input.filter((value, index) =>
            !numbers[index]
        );

        if (invalid.length) {
            return sock.sendMessage(from, {
                text: [
                    "❌ Invalid phone number(s):",
                    ...invalid.map(number => `• ${number}`),
                    "",
                    "Use international format with country code."
                ].join("\n")
            }, { quoted: msg });
        }

        const uniqueNumbers = [...new Set(numbers)];

        await sock.sendMessage(from, {
            text: `🔎 Checking ${uniqueNumbers.length} number(s). Please wait...`
        }, { quoted: msg });

        try {
            let results;

            if (uniqueNumbers.length === 1) {
                const body = await requestAPI(
                    "/api/v2/check",
                    apiKey,
                    { number: uniqueNumbers[0] }
                );

                results = [{
                    number: uniqueNumbers[0],
                    ...body
                }];
            } else {
                const body = await requestAPI(
                    "/api/v2/bulk-check",
                    apiKey,
                    { numbers: uniqueNumbers }
                );

                if (!Array.isArray(body.results)) {
                    throw new Error(
                        "The bulk-check API did not return a results array."
                    );
                }

                results = body.results;
            }

            const output = [
                "╭━━〔 🔎 *BAN CHECK RESULTS* 〕━━⬣",
                "",
                ...results.map(resultText),
                "",
                "╰━━━━━━━━━━━━━━━━━━⬣",
                "_Results are supplied by the ban-check API._"
            ].join("\n");

            return sock.sendMessage(from, {
                text: output
            }, { quoted: msg });

        } catch (error) {
            console.error("[3X BAN CHECK]", error);

            return sock.sendMessage(from, {
                text: [
                    "❌ *BAN CHECK FAILED*",
                    "",
                    error.message || "The API request could not be completed.",
                    "",
                    "Check your API key, internet connection and API account limits."
                ].join("\n")
            }, { quoted: msg });
        }
    }
};
