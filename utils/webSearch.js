"use strict";

/*
 * Own web / picture / news search (v3.3).
 *
 * The free third-party search APIs the bot used before keep going offline, so
 * these read Bing's public result feeds directly. No key is needed.
 */

const axios = require("axios");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const http = axios.create({
    timeout: 25000,
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" }
});

function decode(text) {
    return String(text || "")
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/<[^>]+>/g, "")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
}

function rssItems(xml) {
    const items = [];
    for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const tag = name => decode((new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(m[1]) || [])[1]);
        items.push({ title: tag("title"), url: tag("link"), description: tag("description"), date: tag("pubDate"), source: tag("News:Source") || tag("source") });
    }
    return items.filter(i => i.title && i.url);
}

// Real destination of a Bing news link (they wrap it in a redirect).
function unwrap(link) {
    try {
        const u = new URL(link);
        return u.searchParams.get("url") || link;
    } catch { return link; }
}

// DuckDuckGo's light page: plain results, no key.
async function duckWeb(query, limit) {
    const { data } = await http.post("https://lite.duckduckgo.com/lite/", new URLSearchParams({ q: query, kl: "us-en" }).toString(), {
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Referer: "https://lite.duckduckgo.com/",
            Origin: "https://lite.duckduckgo.com"
        }
    });
    const html = String(data);
    const out = [];
    const linkRe = /<a[^>]*?href="([^"]+)"[^>]*?class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/g;
    for (const m of html.matchAll(linkRe)) {
        let url = decode(m[1]);
        if (url.startsWith("//")) url = `https:${url}`;
        try {
            const real = new URL(url).searchParams.get("uddg");
            if (real) url = real;
        } catch { /* keep */ }
        if (/duckduckgo\.com/.test(url) || /bing\.com\/aclick/.test(url)) continue; // adverts and help links
        // The description is the first snippet cell after this link.
        const after = html.slice(m.index + m[0].length, m.index + m[0].length + 3000);
        const snippet = /<td[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/.exec(after);
        out.push({ title: decode(m[2]), url, description: decode(snippet?.[1]), date: "", source: "" });
    }
    return out.filter(r => r.title && /^https?:\/\//.test(r.url)).slice(0, limit);
}

// Wikipedia answers almost every "what / who / how" search and never blocks servers.
async function wikiWeb(query, limit) {
    const { data } = await http.get("https://en.wikipedia.org/w/api.php", {
        params: { action: "query", list: "search", srsearch: query, srlimit: limit, format: "json" },
        headers: { "User-Agent": "3X-Legends-Bot/3.3 (WhatsApp bot search)" }
    });
    return (data?.query?.search || []).map(r => ({
        title: decode(r.title),
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(r.title).replace(/ /g, "_"))}`,
        description: decode(r.snippet),
        date: "",
        source: "Wikipedia"
    }));
}

async function web(query, limit = 5) {
    for (const [name, search] of [["duckduckgo", duckWeb], ["wikipedia", wikiWeb]]) {
        try {
            const results = await search(query, limit);
            if (results.length) return results;
        } catch (e) {
            console.error(`[search] ${name}:`, e.message);
        }
    }
    return [];
}

async function news(query, limit = 5) {
    const { data } = await http.get("https://www.bing.com/news/search", { params: { q: query, format: "rss", setlang: "en", cc: "US" } });
    return rssItems(data).slice(0, limit).map(i => ({ ...i, url: unwrap(i.url) }));
}

async function images(query, limit = 10) {
    const { data } = await http.get("https://www.bing.com/images/search", { params: { q: query, form: "HDRSC2", first: 1, setlang: "en", cc: "US", safeSearch: "Strict" } });
    const seen = new Set();
    const out = [];
    for (const m of String(data).matchAll(/murl&quot;:&quot;(.*?)&quot;/g)) {
        const url = decode(m[1]);
        if (!/^https?:\/\//.test(url) || seen.has(url)) continue;
        seen.add(url);
        out.push(url);
        if (out.length >= limit) break;
    }
    return out;
}

module.exports = { web, news, images };
