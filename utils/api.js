
"use strict";

const axios = require("axios");

const USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36";

const api = axios.create({
    timeout: 30000,
    headers: {
        "User-Agent": USER_AGENT
    }
});

const DOWNLOAD_HEADERS = {
    timeout: 60000,
    headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json, text/plain, */*"
    }
};

async function tryRequest(getter, attempts = 3) {
    let lastError;

    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await getter();
        } catch (error) {
            lastError = error;

            if (attempt < attempts) {
                await new Promise(resolve =>
                    setTimeout(resolve, 1000 * attempt)
                );
            }
        }
    }

    throw lastError;
}

const APIs = {
    generateImage: async prompt => {
        try {
            const response = await api.get(
                "https://api.siputzx.my.id/api/ai/stablediffusion",
                { params: { prompt } }
            );
            return response.data;
        } catch {
            throw new Error("Failed to generate image");
        }
    },

    chatAI: async text => {
        try {
            const response = await api.get(
                `https://api.shizo.top/ai/gpt?apikey=shizo&query=${encodeURIComponent(text)}`
            );

            if (response.data?.msg) {
                return { msg: response.data.msg };
            }

            return response.data;
        } catch {
            throw new Error("Failed to get AI response");
        }
    },

    translate: async (text, to = "en") => {
        try {
            const response = await api.get(
                "https://api.siputzx.my.id/api/tools/translate",
                { params: { text, to } }
            );

            const data = response.data;
            const translated =
                data?.data?.translatedText ||
                data?.translatedText ||
                data?.result ||
                data?.translation;

            if (!translated) {
                throw new Error("No translation returned");
            }

            return { translation: translated };
        } catch {
            throw new Error("Translation failed");
        }
    },

    wikiSearch: async query => {
        try {
            const response = await api.get(
                `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`
            );
            return response.data;
        } catch {
            throw new Error("Wikipedia search failed");
        }
    },

    shortenUrl: async url => {
        try {
            const response = await api.get(
                "https://tinyurl.com/api-create.php",
                { params: { url } }
            );
            return response.data;
        } catch {
            throw new Error("Failed to shorten URL");
        }
    },

    screenshotWebsite: async url => {
        try {
            const response = await axios.get(
                `https://eliteprotech-apis.zone.id/ssweb?url=${encodeURIComponent(url)}`,
                {
                    timeout: 30000,
                    responseType: "arraybuffer",
                    headers: { "User-Agent": USER_AGENT }
                }
            );

            if (response.headers["content-type"]?.includes("image")) {
                return Buffer.from(response.data);
            }

            try {
                const data = JSON.parse(
                    Buffer.from(response.data).toString()
                );

                return data.url || data.data?.url || data.image;
            } catch {
                return Buffer.from(response.data);
            }
        } catch {
            throw new Error("Failed to take screenshot");
        }
    },

    textToSpeech: async text => {
        try {
            const response = await axios.get(
                `https://www.laurine.site/api/tts/tts-nova?text=${encodeURIComponent(text)}`,
                {
                    timeout: 30000,
                    headers: { "User-Agent": USER_AGENT }
                }
            );

            const data = response.data;

            if (!data) {
                throw new Error("Empty response");
            }

            if (typeof data === "string" && data.startsWith("http")) {
                return data;
            }

            const source = data.data || data;

            if (source.URL) return source.URL;
            if (source.url) return source.url;

            if (source.MP3) {
                return `https://ttsmp3.com/created_mp3_ai/${source.MP3}`;
            }

            if (source.mp3) {
                return `https://ttsmp3.com/created_mp3_ai/${source.mp3}`;
            }

            throw new Error("Invalid API response structure");
        } catch (error) {
            throw new Error(`Failed to generate speech: ${error.message}`);
        }
    },

    getMeme: async () => {
        try {
            const response = await api.get("https://meme-api.com/gimme");
            return response.data;
        } catch {
            throw new Error("Failed to fetch meme");
        }
    },

    getQuote: async () => {
        try {
            const response = await api.get("https://zenquotes.io/api/random");
            const item = Array.isArray(response.data)
                ? response.data[0]
                : response.data;

            return {
                content: item.q,
                author: item.a
            };
        } catch {
            throw new Error("Failed to fetch quote");
        }
    },

    getJoke: async () => {
        try {
            const response = await api.get(
                "https://official-joke-api.appspot.com/random_joke"
            );
            return response.data;
        } catch {
            throw new Error("Failed to fetch joke");
        }
    },

    getWeather: async city => {
        try {
            const response = await api.get(
                "https://api.siputzx.my.id/api/tools/weather",
                { params: { city } }
            );
            return response.data;
        } catch {
            throw new Error("Failed to fetch weather");
        }
    },

    getIzumiDownloadByUrl: async youtubeUrl => {
        const response = await tryRequest(() =>
            axios.get(
                `https://apiskeith2-production-ec66.up.railway.app/download/audio?url=${encodeURIComponent(youtubeUrl)}`,
                DOWNLOAD_HEADERS
            )
        );

        if (response?.data?.status && response?.data?.result) {
            return {
                download: response.data.result,
                thumbnail: response.data.result.thumbnail
            };
        }

        throw new Error("no download URL returned");
    },

    getIzumiDownloadByQuery: async query => {
        const response = await tryRequest(() =>
            axios.get(
                `https://yt-dl.officialhectormanuel.workers.dev/?url=${encodeURIComponent(query)}`,
                DOWNLOAD_HEADERS
            )
        );

        if (response?.data?.audio) {
            return {
                download: response.data.audio,
                title: response.data.title,
                thumbnail: response.data.thumbnail
            };
        }

        throw new Error("Izumi query: no download URL returned");
    },

    getEliteProTechDownloadByUrl: async youtubeUrl => {
        const response = await tryRequest(() =>
            axios.get(
                `https://yt-dl.officialhectormanuel.workers.dev/?url=${encodeURIComponent(youtubeUrl)}`,
                DOWNLOAD_HEADERS
            )
        );

        if (response?.data?.audio) {
            return {
                download: response.data.audio,
                title: response.data.title
            };
        }

        throw new Error("casper audio: no download URL returned");
    },

    getEliteProTechVideoByUrl: async youtubeUrl => {
        const response = await tryRequest(() =>
            axios.get(
                `https://apissupreme.vercel.app/media/ytmp4?apikey=supreme&url=${encodeURIComponent(youtubeUrl)}&format=mp4`,
                DOWNLOAD_HEADERS
            )
        );

        if (response?.data?.status && response?.data?.downloadUrl) {
            return {
                download: response.data.downloadUrl,
                title: response.data.title
            };
        }

        throw new Error("video: no download URL returned");
    },

    igDownload: async url => {
        try {
            const response = await api.get(
                "https://api.siputzx.my.id/api/d/igdl",
                { params: { url } }
            );
            return response.data;
        } catch {
            throw new Error("Failed to download Instagram content");
        }
    },

    getTikTokDownload: async url => {
        try {
            const response = await axios.get(
                `https://api.siputzx.my.id/api/d/tiktok?url=${encodeURIComponent(url)}`,
                {
                    timeout: 15000,
                    headers: { "User-Agent": USER_AGENT }
                }
            );

            if (response.data?.status && response.data?.data) {
                const data = response.data.data;

                return {
                    videoUrl:
                        data.urls?.[0] ||
                        data.video_url ||
                        data.url ||
                        data.download_url ||
                        null,
                    title: data.metadata?.title || "TikTok Video"
                };
            }

            throw new Error("Invalid API response");
        } catch {
            throw new Error("TikTok download failed");
        }
    }
};

module.exports = APIs;
