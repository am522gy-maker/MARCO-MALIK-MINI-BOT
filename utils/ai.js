const axios = require("axios");
const { getBuffer } = require("./net");

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Models do not know today's date, so it is added to every system prompt.
const withDate = (system) => `Today's date and time (UTC): ${new Date().toUTCString()}.` + (system ? `\n${system}` : "");

// ─── Gemini (needs GEMINI_API_KEY) ───
// Google retires old model names often, so instead of hard-coding one we ask Google which models this key
// can use. Stable models are tried first (preview models are the ones that are often "overloaded"), and if
// one is busy the next one is tried. To force a model yourself, set GEMINI_MODEL on Render.
let cachedModels = null;
let cachedAt = 0;

async function listGeminiModels(key, force = false) {
    if (!force && cachedModels && Date.now() - cachedAt < 6 * 3600 * 1000) return cachedModels;

    const r = await axios.get("https://generativelanguage.googleapis.com/v1beta/models", {
        headers: { "x-goog-api-key": key }, params: { pageSize: 200 }, timeout: 20000
    });
    const names = (r.data.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map(m => m.name.replace(/^models\//, ""))
        .filter(n => /^gemini-/.test(n) && !/(image|live|audio|tts|embed|vision|robotics|computer|thinking|exp|deep|learnlm|customtools)/i.test(n));

    const score = (n) => {
        const v = parseFloat((n.match(/^gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
        let s = v * 100;
        if (/flash/.test(n)) s += 30; else if (/pro/.test(n)) s += 10;
        if (/lite/.test(n)) s -= 8;
        if (/preview/.test(n)) s -= 150; // previews are tried only after the stable models
        return s;
    };
    names.sort((a, b) => score(b) - score(a));
    if (!names.length) throw new Error("No Gemini model available for this API key");
    cachedModels = names;
    cachedAt = Date.now();
    console.log(`🤖 Gemini models ranked: ${names.slice(0, 4).join(", ")}`);
    return names;
}

// Text answers. Pass `media` ({ data: <base64>, mimeType }) to let Gemini look at an image or listen to audio.
async function gemini(prompt, { system, history = [], media, maxTokens = 1200, temperature = 0.8 } = {}) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("NO_KEY");

    const userParts = [{ text: prompt }];
    if (media) userParts.push({ inline_data: { mime_type: media.mimeType, data: media.data } });

    const body = {
        contents: [
            ...history.map(h => ({ role: h.role, parts: [{ text: h.text }] })),
            { role: "user", parts: userParts }
        ],
        generationConfig: { temperature, maxOutputTokens: maxTokens }
    };
    body.systemInstruction = { parts: [{ text: withDate(system) }] };
    if (!media) body.tools = [{ google_search: {} }]; // lets Gemini search Google for current facts

    let models;
    try { models = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : (await listGeminiModels(key)).slice(0, 4); }
    catch (e) { throw e; }

    let lastError;
    for (const model of models) {
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const r = await axios.post(
                    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
                    body, { headers: { "x-goog-api-key": key }, timeout: media ? 60000 : 35000 }
                );
                const text = (r.data?.candidates?.[0]?.content?.parts || []).map(p => p.text).filter(Boolean).join("").trim();
                if (!text) throw new Error("Gemini returned an empty answer");
                return { text, source: model };
            } catch (e) {
                lastError = e;
                const status = e.response?.status;
                if ((status === 503 || status === 429 || status === 500) && attempt === 0) { await sleep(1500); continue; } // busy: one quick retry
                break; // otherwise move on to the next model
            }
        }
    }
    cachedModels = null; // refresh the list next time
    throw lastError;
}

// Ask Gemini about an image or an audio clip.
function askMedia(prompt, media, opts = {}) {
    return gemini(prompt, { ...opts, media });
}

// ─── Gemini image editing (needs GEMINI_API_KEY; the key must be allowed to use an image model) ───
// To force a model yourself, set GEMINI_IMAGE_MODEL on Render.
let cachedImageModels = null;
let cachedImageAt = 0;

async function listGeminiImageModels(key) {
    if (cachedImageModels && Date.now() - cachedImageAt < 6 * 3600 * 1000) return cachedImageModels;
    const r = await axios.get("https://generativelanguage.googleapis.com/v1beta/models", {
        headers: { "x-goog-api-key": key }, params: { pageSize: 200 }, timeout: 20000
    });
    const names = (r.data.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map(m => m.name.replace(/^models\//, ""))
        .filter(n => /^gemini-.*image/i.test(n) && !/imagen/i.test(n));
    const score = (n) => {
        const v = parseFloat((n.match(/^gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
        let s = v * 100;
        if (/flash/.test(n)) s += 30;
        if (/preview/.test(n)) s -= 150;
        return s;
    };
    names.sort((a, b) => score(b) - score(a));
    cachedImageModels = names;
    cachedImageAt = Date.now();
    return names;
}

// Edit an image with a text instruction. Returns an image Buffer.
async function editImageGemini(buffer, mimeType, instruction) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("NO_KEY");
    const models = process.env.GEMINI_IMAGE_MODEL ? [process.env.GEMINI_IMAGE_MODEL] : (await listGeminiImageModels(key)).slice(0, 3);
    if (!models.length) throw new Error("No Gemini image model available for this API key");

    let lastError;
    for (const model of models) {
        try {
            const r = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
                {
                    contents: [{ role: "user", parts: [{ text: instruction }, { inline_data: { mime_type: mimeType, data: buffer.toString("base64") } }] }],
                    generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
                },
                { headers: { "x-goog-api-key": key }, timeout: 90000 }
            );
            const parts = r.data?.candidates?.[0]?.content?.parts || [];
            const img = parts.map(p => p.inlineData || p.inline_data).find(d => d && d.data);
            if (!img) throw new Error("Gemini returned no image");
            return Buffer.from(img.data, "base64");
        } catch (e) { lastError = e; }
    }
    cachedImageModels = null;
    throw lastError;
}

// ─── Free fallback (no key needed, but slower and rate limited) ───
async function pollinations(prompt, system, history = []) {
    // Proper chat request: keeps the full system prompt and the conversation so far.
    try {
        const messages = [
            { role: "system", content: String(withDate(system)).slice(0, 6000) },
            ...history.map(h => ({ role: h.role === "model" ? "assistant" : "user", content: String(h.text).slice(0, 2000) })),
            { role: "user", content: String(prompt).slice(0, 4000) }
        ];
        const r = await axios.post("https://text.pollinations.ai/openai", { model: "openai", messages, max_tokens: 1200 }, { timeout: 50000 });
        const text = String(r.data?.choices?.[0]?.message?.content || "").trim();
        if (text) return { text, source: "pollinations" };
    } catch (e) { /* fall through to the simple request below */ }

    // Simple request (short prompts only, because everything goes inside the link)
    const short = String(prompt).slice(0, 1500);
    const r = await axios.get("https://text.pollinations.ai/" + encodeURIComponent(short), {
        params: { model: "openai", system: String(withDate(system)).slice(0, 800) },
        timeout: 50000, responseType: "text", transformResponse: x => x
    });
    const text = String(r.data || "").trim();
    if (!text) throw new Error("Empty answer");
    return { text, source: "pollinations" };
}

// Tries Gemini first, then the free fallback. Throws a friendly error if both fail.
async function ask(prompt, opts = {}) {
    let geminiError = null;
    if (process.env.GEMINI_API_KEY) {
        try { return await gemini(prompt, opts); }
        catch (e) { geminiError = e; console.log("⚠️ Gemini failed:", e.response?.status || "", e.response?.data?.error?.message || e.message); }
    }
    try { return await pollinations(prompt, opts.system, opts.history || []); }
    catch (e) {
        console.log("⚠️ Free AI fallback failed:", e.message);
        const why = geminiError ? (geminiError.response?.data?.error?.message || geminiError.message) : "GEMINI_API_KEY is not set";
        throw new Error(`The AI is very busy right now, please try again in a minute. (${String(why).slice(0, 100)})`);
    }
}

// ─── Image generation (free, no key) ───
// The free service is often busy (error 503), so a few attempts are made with different image models.
async function generateImage(prompt) {
    let last;
    for (const model of ["flux", "turbo", ""]) {
        try {
            const seed = Math.floor(Math.random() * 1e6);
            const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(String(prompt).slice(0, 400))}?width=1024&height=1024&nologo=true&seed=${seed}${model ? `&model=${model}` : ""}`;
            const buf = await getBuffer(url, { timeout: 70000 });
            if (buf.length > 2000) return buf;
            throw new Error("empty image");
        } catch (e) { last = e; await sleep(2500); }
    }
    throw last;
}

// ─── Image editing, free (no key): needs a public link to the picture ───
async function editImagePollinations(imageUrl, instruction) {
    const seed = Math.floor(Math.random() * 1e6);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(String(instruction).slice(0, 400))}?model=kontext&image=${encodeURIComponent(imageUrl)}&nologo=true&seed=${seed}`;
    const buf = await getBuffer(url, { timeout: 90000 });
    if (buf.length < 2000 || buf[0] === 0x7B || buf[0] === 0x3C) throw new Error("empty image"); // JSON or HTML error page
    return buf;
}

module.exports = { ask, gemini, askMedia, editImageGemini, editImagePollinations, pollinations, generateImage };
