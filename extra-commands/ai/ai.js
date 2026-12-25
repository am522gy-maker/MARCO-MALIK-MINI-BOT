/**
 * AI Commands
 *
 * Every command first tries the Keith API. If that service is down or a route no longer exists
 * (404, timeout, ...), the command automatically switches to a backup so followers still get a result:
 *   text / lyrics / code ... the bot's own AI (utils/ai.js: Gemini, then a free fallback)
 *   .generate / .magicstudio  free image AI
 *   .vision ................  Gemini (needs GEMINI_API_KEY), then a free vision AI
 *   .whisper ...............  Groq (needs GROQ_API_KEY, optional), then Gemini
 *   .tts ...................  Google Translate voice (no key)
 *   .removebg / .imageedit ..  Gemini image model (needs GEMINI_API_KEY), then a free image-edit AI
 *   .imagehd ...............  built-in upscaler/sharpener (always works, no key)
 */

const axios = require('axios');
const FormData = require('form-data');
const {
  downloadMediaMessage
} = require('@whiskeysockets/baileys');
const {
  ask,
  askMedia,
  generateImage,
  editImageGemini,
  editImagePollinations
} = require('../../utils/ai');

const BASE = 'https://apiskeith2-production-ec66.up.railway.app';
const SYSTEM = 'You are a helpful assistant replying inside WhatsApp. Keep answers clear and reasonably short. Use *bold* for emphasis, not markdown headings.';
const BUSY = 'All AI services are busy right now. Please try again in a minute.';

// ── Shared send helpers ───────────────────────────────────────────────────────

const react = (sock, msg, emoji) => sock.sendMessage(msg.key.remoteJid, {
  react: {
    text: emoji,
    key: msg.key
  }
});
const send = (sock, msg, text) => sock.sendMessage(msg.key.remoteJid, {
  text
}, {
  quoted: msg
});

/**
 * Turn any API result shape (string, object, array, nested) into clean
 * human-readable text — never dumps raw JSON at the user.
 */
function cleanResult(result) {
  if (result == null) return '';
  if (typeof result === 'string') return result.trim();
  if (typeof result === 'number' || typeof result === 'boolean') return String(result);
  if (Array.isArray(result)) {
    return result.map(r => cleanResult(r)).filter(Boolean).join('\n\n');
  }
  if (typeof result === 'object') {
    const candidate = result.text ?? result.message ?? result.response ?? result.answer ?? result.result ?? result.output ?? result.content ?? result.reply ?? null;
    if (candidate != null) return cleanResult(candidate);
    // No known text field — fall back to a compact, readable key:value list
    // instead of a raw JSON blob.
    return Object.entries(result).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join('\n') || JSON.stringify(result);
  }
  return String(result);
}

// ── Keith API helpers ─────────────────────────────────────────────────────────

/**
 * Call a Keith JSON endpoint (full URL). Returns `data.result`.
 * Throws if status is false or result is a nested error object.
 */
async function ravenn(url, params = {}, timeout = 60000) {
  const {
    data
  } = await axios.get(url, {
    params,
    timeout
  });
  if (!data.status) throw new Error(data.error || 'Service temporarily unavailable');
  // Some endpoints wrap a nested error inside result
  if (data.result && typeof data.result === 'object' && data.result.status === false) {
    throw new Error(data.result.error || 'API error from upstream');
  }
  return data.result;
}

/**
 * Call a Keith endpoint that returns raw binary (e.g. JPEG). Takes a full URL.
 * Returns a Buffer. Detects accidental JSON error envelopes and throws them.
 */
async function ravennBinary(url, params = {}) {
  const resp = await axios.get(url, {
    params,
    responseType: 'arraybuffer',
    timeout: 60000
  });
  const raw = Buffer.from(resp.data);
  // If the response is short enough to be JSON, try parsing it as an error envelope
  if (raw.length < 2048) {
    try {
      const json = JSON.parse(raw.toString('utf8'));
      if (json && json.status === false) {
        throw new Error(json.error || 'API returned an error instead of an image');
      }
    } catch (e) {
      if (e.message !== 'Unexpected token' && !e.message.startsWith('Unexpected end')) throw e;
      // Not JSON → truly binary; fall through
    }
  }
  return raw;
}

/**
 * Get a text answer: try the Keith API first (when apiUrl is given), and if it fails
 * for any reason use the bot's own AI instead.
 */
async function answer(apiUrl, params, prompt, format = cleanResult) {
  if (apiUrl) {
    try {
      const result = await ravenn(apiUrl, params, 25000);
      const text = String(format(result) || '').trim();
      if (text) return text;
      throw new Error('Empty answer');
    } catch (err) {
      console.error('[ai] Keith API failed, using built-in AI:', err.message);
    }
  }
  const r = await ask(prompt, {
    system: SYSTEM
  });
  return cleanResult(r.text);
}

/**
 * Run backups one after another and return the first one that works.
 * steps = [[name, async () => result], ...]  (a step that returns nothing counts as failed)
 */
async function firstWorking(label, steps) {
  for (const [name, fn] of steps) {
    try {
      const result = await fn();
      if (result) return result;
      throw new Error('empty result');
    } catch (err) {
      if (err.message !== 'NO_KEY') console.error(`[${label}] ${name} failed:`, err.response?.data?.error?.message || err.message);
    }
  }
  throw new Error(BUSY);
}

/**
 * Build a text command from a short definition.
 *   path    Keith API route (leave out to use the built-in AI only)
 *   run     (input) => ({ params, prompt })  — API parameters and the prompt used by the backup
 *   format  turns the raw API result into text (default: cleanResult)
 *   clean   final text clean-up
 */
function chat(def) {
  const apiUrl = def.path ? BASE + def.path : undefined;
  return {
    name: def.name,
    aliases: def.aliases,
    category: 'ai',
    description: def.description,
    usage: def.usage || `.${def.name} <question>`,
    apiUrl,
    async execute(sock, msg, args, extra) {
      const input = args.join(' ').trim();
      if (!input) return extra.reply(def.help || `❌ ${def.ask || 'Please provide a question'}\n\nExample: ${def.example}`);
      await react(sock, msg, def.react || def.emoji);
      try {
        const job = def.run ? def.run(input) : {
          params: {
            q: input
          },
          prompt: input
        };
        let text = await answer(apiUrl, job.params, job.prompt, def.format);
        if (def.clean) text = def.clean(text);
        await send(sock, msg, `${def.emoji} *${def.title}*\n\n${text}`);
        await react(sock, msg, '✅');
      } catch (err) {
        console.error(`[${def.name}]`, err.message);
        await react(sock, msg, '❌');
        extra.reply(`❌ ${def.label || def.title} error: ${err.message}`);
      }
    }
  };
}

// ── Picture / audio helpers ───────────────────────────────────────────────────

/**
 * Upload a file buffer to uguu.se and return its public URL.
 * Uguu accepts multipart uploads under the `files[]` field and returns a
 * JSON response — normally { success, files: [{ url, ... }] }, but some
 * deployments respond with a bare array, so both shapes are handled.
 */
async function uploadToUguu(buffer, filename = 'image.jpg', contentType = 'image/jpeg') {
  const form = new FormData();
  form.append('files[]', buffer, {
    filename,
    contentType
  });
  const {
    data
  } = await axios.post('https://uguu.se/upload', form, {
    headers: form.getHeaders(),
    timeout: 30000
  });
  const fileEntry = Array.isArray(data) ? data[0] : Array.isArray(data?.files) ? data.files[0] : null;
  const url = fileEntry?.url;
  if (!url) throw new Error('Failed to upload file to Uguu');
  return url;
}

async function downloadUrl(url) {
  const resp = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 30000,
    maxContentLength: 20 * 1024 * 1024,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; 3X_LEGENDS/2.1)'
    }
  });
  return {
    buffer: Buffer.from(resp.data),
    contentType: String(resp.headers?.['content-type'] || '').split(';')[0].trim()
  };
}

function sniffImageMime(buf) {
  if (buf[0] === 0xFF && buf[1] === 0xD8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0x47 && buf[1] === 0x49) return 'image/gif';
  if (buf.length > 11 && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return 'image/jpeg';
}

async function downloadQuoted(sock, msg, ctx, quotedMsg) {
  const target = {
    key: {
      remoteJid: msg.key.remoteJid,
      id: ctx.stanzaId,
      participant: ctx.participant
    },
    message: quotedMsg
  };
  return downloadMediaMessage(target, 'buffer', {}, {
    logger: undefined,
    reuploadRequest: sock.updateMediaMessage
  });
}

/**
 * Find the picture the user means: an http link in args[0], or the image/sticker they replied to.
 * Returns null when there is none, otherwise
 *   { buffer, mimeType, getUrl(), remainingArgs }
 * getUrl() gives a public link to the picture (uploads it once, only when needed).
 */
async function loadImage(sock, msg, args) {
  if (args[0] && /^https?:\/\//i.test(args[0])) {
    const {
      buffer
    } = await downloadUrl(args[0]);
    return {
      buffer,
      mimeType: sniffImageMime(buffer),
      getUrl: async () => args[0],
      remainingArgs: args.slice(1)
    };
  }
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const quotedMsg = ctx?.quotedMessage;
  if (!(quotedMsg?.imageMessage || quotedMsg?.stickerMessage)) return null;
  const buffer = await downloadQuoted(sock, msg, ctx, quotedMsg);
  if (!buffer || !buffer.length) throw new Error('Could not download image from the replied message');
  let uploaded = null;
  return {
    buffer,
    mimeType: sniffImageMime(buffer),
    getUrl: async () => uploaded || (uploaded = await uploadToUguu(buffer)),
    remainingArgs: args
  };
}

/**
 * Same as loadImage, for a voice note / audio file.
 */
async function loadAudio(sock, msg, args) {
  if (args[0] && /^https?:\/\//i.test(args[0])) {
    const {
      buffer,
      contentType
    } = await downloadUrl(args[0]);
    return {
      buffer,
      mimeType: contentType.startsWith('audio/') ? contentType : 'audio/mpeg',
      getUrl: async () => args[0]
    };
  }
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const quotedMsg = ctx?.quotedMessage;
  const audioMsg = quotedMsg?.audioMessage;
  if (!audioMsg) return null;
  const buffer = await downloadQuoted(sock, msg, ctx, quotedMsg);
  if (!buffer || !buffer.length) throw new Error('Could not download audio from the replied message');
  const mimeType = String(audioMsg.mimetype || 'audio/ogg').split(';')[0].trim();
  const ext = mimeType.includes('mpeg') ? 'mp3' : mimeType.includes('mp4') ? 'm4a' : 'ogg';
  let uploaded = null;
  return {
    buffer,
    mimeType,
    getUrl: async () => uploaded || (uploaded = await uploadToUguu(buffer, `audio.${ext}`, mimeType))
  };
}

/**
 * Ask the Flux endpoint for an image. Returns { url } or { buffer }.
 */
async function fluxImage(apiUrl, prompt) {
  const resp = await axios.get(apiUrl, {
    params: {
      q: prompt
    },
    responseType: 'arraybuffer',
    timeout: 60000
  });
  const raw = Buffer.from(resp.data);
  let json = null;
  try {
    json = JSON.parse(raw.toString('utf8'));
  } catch (_) {}
  if (json) {
    if (json.status === false) throw new Error(json.error || 'Flux service returned an error');
    if (typeof json.result === 'string') return {
      url: json.result
    };
    throw new Error('No image returned by the service');
  }
  if (raw.length < 100) throw new Error('Response too small to be a valid image');
  return {
    buffer: raw
  };
}

// Send a result that is either { url } or { buffer }
const sendImage = (sock, extra, msg, img, caption) => sock.sendMessage(extra.from, {
  image: img.url ? {
    url: img.url
  } : img.buffer,
  caption
}, {
  quoted: msg
});

// Keith image-processing endpoints answer with a link (string, array or { url })
const urlFrom = result => typeof result === 'string' ? result : Array.isArray(result) ? result[0] : result?.url || null;

// ── Backups ───────────────────────────────────────────────────────────────────

// Free vision AI (no key). Sends the picture inline.
async function visionFree(buffer, mimeType, question) {
  const {
    data
  } = await axios.post('https://text.pollinations.ai/openai', {
    model: 'openai',
    max_tokens: 800,
    messages: [{
      role: 'user',
      content: [{
        type: 'text',
        text: question
      }, {
        type: 'image_url',
        image_url: {
          url: `data:${mimeType};base64,${buffer.toString('base64')}`
        }
      }]
    }]
  }, {
    timeout: 60000
  });
  return String(data?.choices?.[0]?.message?.content || '').trim();
}

// Groq Whisper (needs GROQ_API_KEY)
async function groqTranscribe(buffer, mimeType) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('NO_KEY');
  const ext = mimeType.includes('mpeg') ? 'mp3' : mimeType.includes('mp4') ? 'm4a' : mimeType.includes('wav') ? 'wav' : 'ogg';
  const form = new FormData();
  form.append('file', buffer, {
    filename: `audio.${ext}`,
    contentType: mimeType
  });
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'json');
  const {
    data
  } = await axios.post('https://api.groq.com/openai/v1/audio/transcriptions', form, {
    headers: {
      ...form.getHeaders(),
      Authorization: `Bearer ${key}`
    },
    timeout: 60000
  });
  return String(data?.text || '').trim();
}

// Google Translate voice (no key). Short text only, so long text is cut into pieces.
const LANG_CODES = new Set(['af', 'sq', 'am', 'ar', 'hy', 'az', 'eu', 'be', 'bn', 'bs', 'bg', 'ca', 'zh', 'hr', 'cs', 'da', 'nl', 'en', 'eo', 'et', 'fi', 'fr', 'gl', 'ka', 'de', 'el', 'gu', 'ha', 'hi', 'hu', 'is', 'ig', 'id', 'it', 'ja', 'kn', 'kk', 'km', 'rw', 'ko', 'ku', 'ky', 'lo', 'la', 'lv', 'lt', 'mk', 'mg', 'ms', 'ml', 'mt', 'mi', 'mr', 'mn', 'my', 'ne', 'no', 'ny', 'ps', 'fa', 'pl', 'pt', 'pa', 'ro', 'ru', 'sn', 'sd', 'si', 'sk', 'sl', 'so', 'es', 'su', 'sw', 'sv', 'tl', 'tg', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'uz', 'vi', 'cy', 'xh', 'yo', 'zu']);

function splitForTts(text, max = 180) {
  const words = text.split(/\s+/).filter(Boolean);
  const parts = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > max) {
      if (line) parts.push(line);
      line = w.slice(0, max);
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) parts.push(line);
  return parts;
}
async function googleTts(text, lang = 'en') {
  const chunks = splitForTts(text).slice(0, 4);
  const buffers = [];
  for (const chunk of chunks) {
    const resp = await axios.get(`https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${lang}&client=tw-ob`, {
      responseType: 'arraybuffer',
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://translate.google.com/'
      }
    });
    const buf = Buffer.from(resp.data);
    if (buf.length < 100) throw new Error('Empty audio returned from the voice service');
    buffers.push(buf);
  }
  return Buffer.concat(buffers);
}

// Built-in upscaler: 2x bigger (up to 4096px), a little sharper and more colourful. Needs no key and no internet.
async function localEnhance(buffer) {
  const sharp = require('sharp');
  const meta = await sharp(buffer, {
    failOn: 'none'
  }).metadata();
  const longest = Math.max(meta.width || 1, meta.height || 1);
  const scale = Math.max(1, Math.min(2, 4096 / longest));
  const width = Math.round((meta.width || 1) * scale);
  return sharp(buffer, {
    failOn: 'none'
  }).rotate().resize({
    width,
    kernel: 'lanczos3'
  }).modulate({
    saturation: 1.08
  }).sharpen({
    sigma: 1.1
  }).jpeg({
    quality: 95
  }).toBuffer();
}

// ── Commands ──────────────────────────────────────────────────────────────────

module.exports = [
// ═══════════════════════════════════════════════════════════════════════════
// CHAT AI — text in, text out (Keith API, with built-in AI backup)
// ═══════════════════════════════════════════════════════════════════════════

chat({ name: 'ai', aliases: ['keithai', 'supremeai'], description: 'Ask Keith AI (custom model) a question', path: '/keithai', emoji: '⚡', title: 'Keith AI', example: '.ai How does the internet work?' }),
chat({ name: 'chatgpt', aliases: ['gpt', 'gpt2', 'gptai'], description: 'Ask GPT AI a question', path: '/ai/gpt', emoji: '🤖', title: 'ChatGPT', example: '.chatgpt What is JavaScript?' }),
chat({ name: 'gpt4o', aliases: ['gpt4', 'chatgpt4', 'gpt4nano', 'gpt41nano'], description: 'Ask GPT-4 a question', path: '/ai/chatgpt4', emoji: '🤖', title: 'GPT-4', example: '.gpt4o How does a black hole form?' }),
chat({ name: 'claude', aliases: ['claudeai'], description: 'Ask Claude AI a question', path: '/ai/claudeai', emoji: '🧠', title: 'Claude AI', example: '.claude Explain recursion' }),
chat({ name: 'gemini', aliases: ['geminai'], description: 'Ask Google Gemini a question', path: '/ai/gemini', emoji: '♊', title: 'Google Gemini', label: 'Gemini', example: '.gemini Explain quantum physics' }),
chat({ name: 'mistral', aliases: ['mistralai'], description: 'Ask Mistral AI a question', path: '/ai/mistral', emoji: '🔍', title: 'Mistral AI', example: '.mistral What is machine learning?' }),
chat({ name: 'copilot', aliases: ['microsoftai'], description: 'Ask Microsoft Copilot a question', path: '/ai/copilot', emoji: '🪟', title: 'Microsoft Copilot', label: 'Copilot', example: '.copilot How are you?' }),
chat({ name: 'metaai', aliases: ['meta', 'metalai'], description: 'Ask Meta AI a question', path: '/ai/metai', emoji: '💭', title: 'Meta AI', example: '.metaai Hello, how are you?' }),
chat({ name: 'aiLlama', aliases: ['llamaai', 'ilama', 'llama3'], description: 'Ask Llama AI a question', usage: '.llama <question>', path: '/ai/ilama', emoji: '🦙', title: 'Llama AI', example: '.llama What is deep learning?' }),
chat({ name: 'blackbox', aliases: ['bb', 'blackboxai'], description: 'Ask Blackbox AI a question', path: '/ai/blackbox', emoji: '📦', title: 'Blackbox AI', example: '.blackbox Explain recursion' }),
chat({ name: 'bard', aliases: ['googlebard'], description: 'Ask Google Bard a question', path: '/ai/bard', emoji: '✨', title: 'Google Bard', label: 'Bard', example: '.bard Explain black holes' }),
chat({ name: 'perplexity', aliases: ['perplexai'], description: 'Ask Perplexity AI a question', path: '/ai/perplexity', emoji: '🔎', title: 'Perplexity AI', example: '.perplexity What is quantum computing?' }),
chat({ name: 'venice', aliases: ['vai', 'veniceai'], description: 'Ask Venice AI a question', path: '/ai/venice', emoji: '🌊', title: 'Venice AI', example: '.venice What is life?' }),
chat({ name: 'o3', aliases: ['o3ai', 'openai03'], description: 'Ask O3 AI a question', path: '/ai/o3', emoji: '🔵', title: 'O3 AI', example: '.o3 What is consciousness?' }),
chat({ name: 'grok', aliases: ['grokai', 'xai'], description: 'Ask Grok AI a question', path: '/ai/grok', emoji: '🚀', title: 'Grok AI', example: '.grok Explain dark matter' }),
chat({
  name: 'deepseek',
  aliases: ['deepseekr1', 'think'],
  description: 'Ask Deepseek R1 (reasoning model) a question',
  path: '/ai/deepseek',
  emoji: '🧠',
  title: 'Deepseek R1',
  example: '.deepseek Analyze the trolley problem',
  // Strip <think>...</think> reasoning chain for cleaner output
  clean: text => text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}),
chat({ name: 'deepseekv3', aliases: ['dsv3'], description: 'Ask Deepseek V3 a question', path: '/ai/deepseekV3', emoji: '💙', title: 'Deepseek V3', example: '.deepseekv3 Write a poem about rain' }),
chat({ name: 'qwen', aliases: ['qwenai', 'qwena'], description: 'Ask Qwen AI a question', path: '/ai/qwenai', emoji: '🟣', title: 'Qwen AI', example: '.qwen What is Alibaba?' }),
// The old WormGPT server route is gone, so this command uses the built-in AI only.
chat({ name: 'wormgpt', aliases: ['wgpt', 'darkgpt'], description: 'Ask the AI a question', react: '😈', emoji: '🤖', title: 'AI', example: '.wormgpt hi' }),
// ═══════════════════════════════════════════════════════════════════════════
// SEARCH / WEB AI
// ═══════════════════════════════════════════════════════════════════════════

chat({
  name: 'searchai',
  aliases: ['compound', 'websearch', 'ainews', 'news'],
  description: 'AI-powered web search — get detailed answers from the web',
  usage: '.searchai <query>',
  path: '/ai/searchai',
  emoji: '🌐',
  title: 'AI Web Search',
  label: 'Search AI',
  ask: 'Please provide a search query',
  example: '.searchai latest AI news',
  run: input => ({
    params: {
      query: input
    },
    prompt: input
  }),
  // result can be a string or array of search objects
  format: result => {
    if (typeof result === 'string') return result;
    if (Array.isArray(result)) {
      return result.slice(0, 3).map((r, i) => {
        const ans = r?.question?.answer;
        const body = ans?.body || ans?.text || cleanResult(r);
        return `*${i + 1}.* ${body}`;
      }).join('\n\n');
    }
    return cleanResult(result);
  }
}),
// ═══════════════════════════════════════════════════════════════════════════
// SUMMARIZE / RESEARCH
// ═══════════════════════════════════════════════════════════════════════════

chat({
  name: 'summarize',
  aliases: ['summary'],
  description: 'Summarize text using AI',
  usage: '.summarize <text>',
  path: '/keithai',
  emoji: '📝',
  title: 'Summary',
  label: 'Summarize',
  ask: 'Please provide text to summarize',
  example: '.summarize Paste your long text here',
  run: input => {
    const q = `Summarize the following text concisely:\n\n${input}`;
    return {
      params: {
        q
      },
      prompt: q
    };
  }
}),
chat({
  name: 'scite',
  aliases: ['research', 'science'],
  description: 'AI-powered academic/research question answering',
  usage: '.scite <research question>',
  path: '/keithai',
  emoji: '🔬',
  title: 'Research AI',
  ask: 'Please provide a research question',
  example: '.scite Effects of caffeine on sleep',
  run: input => {
    const q = `Answer this academic/research question in detail: ${input}`;
    return {
      params: {
        q
      },
      prompt: q
    };
  }
}),
// ═══════════════════════════════════════════════════════════════════════════
// CODE AI
// ═══════════════════════════════════════════════════════════════════════════

chat({
  name: 'codegen',
  aliases: ['code', 'generatecode'],
  description: 'Generate code in any language using AI',
  usage: '.codegen <description>',
  path: '/ai/codegen',
  emoji: '💻',
  title: 'Code Generator',
  ask: 'Please describe the code to generate',
  example: '.codegen REST API in Node.js',
  run: input => ({
    params: {
      q: input
    },
    prompt: `Write clean, working code for the following request, then explain it briefly:\n\n${input}`
  })
}),
chat({
  name: 'codedescribe',
  aliases: ['whatscode', 'explaincode'],
  description: 'Explain what a piece of code does',
  usage: '.codedescribe <code>',
  path: '/whatdoesthiscodedo',
  emoji: '🔍',
  title: 'Code Explained',
  label: 'Code Describe',
  ask: 'Please provide code to explain',
  example: ".codedescribe console.log('hello')",
  run: input => ({
    params: {
      code: input
    },
    prompt: `Explain clearly what this code does:\n\n${input}`
  })
}),
// ═══════════════════════════════════════════════════════════════════════════
// CREATIVE AI
// ═══════════════════════════════════════════════════════════════════════════

chat({
  name: 'lyricsgen',
  aliases: ['genlyrics', 'ailyrics'],
  description: 'Generate song lyrics. Format: .lyricsgen topic | genre | mood | structure | language',
  usage: '.lyricsgen heartbreak | blues | sad | verse_chorus_bridge | en',
  path: '/ai/lyricsgen',
  emoji: '🎵',
  title: 'Generated Lyrics',
  label: 'Lyrics Generator',
  help: `🎵 *Lyrics Generator*\n\n` + `Format: _.lyricsgen topic | genre | mood | structure | language_\n\n` + `Example: _.lyricsgen heartbreak | blues | sad | verse_chorus_bridge | en_\n\n` + `*Defaults:* genre=pop, mood=happy, structure=verse_chorus, language=en`,
  run: input => {
    const parts = input.split('|').map(s => s.trim());
    const [topic = input, genre = 'pop', mood = 'happy', structure = 'verse_chorus', language = 'en'] = parts;
    return {
      params: {
        topic,
        genre,
        mood,
        structure,
        language
      },
      prompt: `Write original song lyrics about "${topic}". Genre: ${genre}. Mood: ${mood}. Structure: ${structure.replace(/_/g, ' ')}. Language code: ${language}.`
    };
  }
}),
chat({
  name: 'speechwriter',
  aliases: ['writespeech', 'speech'],
  description: 'Write a speech on any topic. Format: .speechwriter topic | length | type | tone',
  usage: '.speechwriter how to pass exams | short | dedication | serious',
  path: '/ai/speechwriter',
  emoji: '🎤',
  title: 'Speech',
  label: 'Speech Writer',
  help: `🎤 *Speech Writer*\n\n` + `Format: _.speechwriter topic | length | type | tone_\n\n` + `Example: _.speechwriter climate change | medium | persuasive | serious_\n\n` + `*Lengths:* short, medium, long\n` + `*Types:* dedication, persuasive, informative, motivational\n` + `*Tones:* serious, casual, formal, inspirational`,
  run: input => {
    const parts = input.split('|').map(s => s.trim());
    const [topic = input, length = 'short', type = 'informative', tone = 'formal'] = parts;
    return {
      params: {
        topic,
        length,
        type,
        tone
      },
      prompt: `Write a ${length} ${type} speech about "${topic}" in a ${tone} tone.`
    };
  }
}),
chat({
  name: 'dreamanalyzer',
  aliases: ['dream', 'analyzedream'],
  description: 'Interpret and analyze your dreams using AI',
  usage: '.dreamanalyzer <describe your dream>',
  path: '/ai/dreamanalyzer',
  emoji: '🌙',
  title: 'Dream Analysis',
  label: 'Dream Analyzer',
  ask: 'Please describe your dream',
  example: '.dreamanalyzer I dreamt about flying over the ocean',
  run: input => ({
    params: {
      q: input
    },
    prompt: `Interpret and analyze this dream in a thoughtful, friendly way:\n\n${input}`
  })
}),
// ═══════════════════════════════════════════════════════════════════════════
// VISION AI  (Keith -> Gemini -> free vision AI)
// ═══════════════════════════════════════════════════════════════════════════

{
  name: 'vision',
  aliases: ['see', 'aiview', 'describe'],
  category: 'ai',
  description: 'Analyze an image using AI vision. Reply to an image or provide a URL.',
  usage: '.vision <question> (reply to image) | .vision <url> <question>',
  apiUrl: BASE + '/ai/vision',
  async execute(sock, msg, args, extra) {
    await react(sock, msg, '👁️');
    try {
      const image = await loadImage(sock, msg, args);
      if (!image) {
        return extra.reply(`👁️ *AI Vision*\n\n` + `Reply to an image and ask a question:\n` + `_Reply to image + .vision What is in this image?_\n\n` + `Or provide a URL:\n` + `_.vision https://example.com/img.jpg What is this?_`);
      }
      const q = image.remainingArgs.join(' ').trim() || "What's in this image?";
      const text = await firstWorking('vision', [['Keith API', async () => cleanResult(await ravenn(BASE + '/ai/vision', {
        image: await image.getUrl(),
        q
      }, 30000))], ['Gemini', async () => (await askMedia(q, {
        data: image.buffer.toString('base64'),
        mimeType: image.mimeType
      }, {
        system: SYSTEM,
        maxTokens: 1500
      })).text], ['free vision AI', () => visionFree(image.buffer, image.mimeType, q)]]);
      await send(sock, msg, `👁️ *AI Vision*\n\n${text}`);
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[vision]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ Vision AI error: ${err.message}`);
    }
  }
},
// ═══════════════════════════════════════════════════════════════════════════
// SPEECH / AUDIO AI
// ═══════════════════════════════════════════════════════════════════════════

{
  name: 'aitts',
  aliases: ['texttospeech', 'aispeech'],
  category: 'ai',
  description: 'Convert text to speech using AI voices',
  usage: '.tts <text>  |  .tts <lang> <text>',
  apiUrl: BASE + '/ai/tts',
  async execute(sock, msg, args, extra) {
    let lang = 'en';
    let words = args;
    if (args.length > 1 && LANG_CODES.has(args[0].toLowerCase())) {
      lang = args[0].toLowerCase();
      words = args.slice(1);
    }
    const text = words.join(' ').trim();
    if (!text) return extra.reply('❌ Please provide text\n\nExample: .tts Hello, how are you today?\nOther language: .tts sw Habari yako');
    await react(sock, msg, '🔊');
    try {
      let result = null;
      try {
        const voices = await ravenn(BASE + '/ai/tts', {
          q: text
        }, 30000);
        if (Array.isArray(voices) && voices.length && voices[0].audio_url) result = voices;
      } catch (e) {
        console.error('[tts] Keith API failed, using Google voice:', e.message);
      }
      if (result) {
        // Send first voice's audio
        const voice = result[0];
        await sock.sendMessage(extra.from, {
          audio: {
            url: voice.audio_url
          },
          mimetype: 'audio/mpeg',
          ptt: false
        }, {
          quoted: msg
        });
        // List all available voice names
        const names = result.slice(0, 8).map(v => `• ${v.voice_name}`).join('\n');
        await send(sock, msg, `🔊 *Text to Speech*\n\n_Voice: ${voice.voice_name}_\n\n*Other available voices:*\n${names}`);
      } else {
        const audio = await googleTts(text, lang);
        await sock.sendMessage(extra.from, {
          audio,
          mimetype: 'audio/mpeg',
          ptt: false
        }, {
          quoted: msg
        });
      }
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[tts]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ TTS error: ${err.message}`);
    }
  }
},
{
  name: 'whisper',
  aliases: ['speech2text', 'aistranscribe', 'transcribe'],
  category: 'ai',
  description: 'Transcribe audio using AI. Reply to a voice note/audio or provide a URL.',
  usage: '.whisper (reply to audio) | .whisper <audio url>',
  apiUrl: BASE + '/ai/transcribe',
  async execute(sock, msg, args, extra) {
    await react(sock, msg, '🎙️');
    try {
      const audio = await loadAudio(sock, msg, args);
      if (!audio) {
        return extra.reply(`🎙️ *AI Transcribe*\n\n` + `Reply to a voice note or audio file:\n` + `_Reply to audio + .whisper_\n\n` + `Or provide a URL:\n` + `_.whisper https://example.com/audio.mp3_`);
      }
      const text = await firstWorking('whisper', [['Keith API', async () => {
        const result = await ravenn(BASE + '/ai/transcribe', {
          q: await audio.getUrl()
        }, 40000);
        return typeof result === 'string' ? result : result?.text || result?.transcript || cleanResult(result);
      }], ['Groq', () => groqTranscribe(audio.buffer, audio.mimeType)], ['Gemini', async () => (await askMedia('Transcribe this audio word for word. Reply with only the transcription, in the language spoken.', {
        data: audio.buffer.toString('base64'),
        mimeType: audio.mimeType
      }, {
        maxTokens: 4000,
        temperature: 0.1
      })).text]]);
      await send(sock, msg, `🎙️ *Transcription*\n\n${text}`);
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[whisper]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ Transcribe error: ${err.message}`);
    }
  }
},
// ═══════════════════════════════════════════════════════════════════════════
// IMAGE GENERATION (Keith API, with free image AI backup)
// ═══════════════════════════════════════════════════════════════════════════

{
  name: 'magicstudio',
  aliases: ['magic', 'magicai'],
  category: 'ai',
  description: 'Generate an AI image using Magic Studio',
  usage: '.magicstudio <prompt>',
  apiUrl: BASE + '/ai/magicstudio',
  async execute(sock, msg, args, extra) {
    const prompt = args.join(' ').trim();
    if (!prompt) return extra.reply('❌ Please provide a prompt\n\nExample: .magicstudio a futuristic city at sunset');
    await react(sock, msg, '✨');
    try {
      let buffer;
      try {
        buffer = await ravennBinary(BASE + '/ai/magicstudio', {
          prompt
        });
      } catch (e) {
        console.error('[magicstudio] Keith API failed, using built-in image AI:', e.message);
        buffer = await generateImage(prompt);
      }
      await sendImage(sock, extra, msg, {
        buffer
      }, `✨ *Magic Studio AI*\n\n_Prompt:_ ${prompt}`);
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[magicstudio]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ Magic Studio error: ${err.message}`);
    }
  }
},
{
  name: 'generate',
  aliases: ['genimage', 'aiimage', 'dalle', 'flux', 'fluxai'],
  category: 'ai',
  description: 'Generate an AI image using Flux',
  usage: '.generate <prompt>',
  apiUrl: BASE + '/ai/flux',
  async execute(sock, msg, args, extra) {
    const prompt = args.join(' ').trim();
    if (!prompt) return extra.reply('❌ Please provide a prompt\n\nExample: .generate sunset over mountains');
    await react(sock, msg, '🎨');
    try {
      let img;
      try {
        img = await fluxImage(BASE + '/ai/flux', prompt);
      } catch (e) {
        console.error('[generate] Flux API failed, using built-in image AI:', e.message);
        img = {
          buffer: await generateImage(prompt)
        };
      }
      await sendImage(sock, extra, msg, img, `🎨 *AI Image*\n\n_Prompt:_ ${prompt}`);
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[generate]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ Image generation failed: ${err.message}`);
    }
  }
},
// ═══════════════════════════════════════════════════════════════════════════
// IMAGE PROCESSING
// ═══════════════════════════════════════════════════════════════════════════

{
  name: 'removebg',
  aliases: ['rembg', 'removebackground', 'bgremove'],
  category: 'ai',
  description: 'Remove the background from an image. Reply to image or provide URL.',
  usage: '.removebg (reply to image) | .removebg <url>',
  apiUrl: BASE + '/ai/removebg',
  async execute(sock, msg, args, extra) {
    await react(sock, msg, '✂️');
    try {
      const image = await loadImage(sock, msg, args);
      if (!image) {
        return extra.reply('❌ Reply to an image or provide an image URL\n\nExample: .removebg https://example.com/image.jpg');
      }
      const instruction = 'Remove the background from this image. Keep the main subject exactly as it is, with clean edges, and place it on a plain pure white background.';
      let caption = '✂️ *Background Removed*';
      const img = await firstWorking('removebg', [['Keith API', async () => {
        const link = urlFrom(await ravenn(BASE + '/ai/removebg', {
          url: await image.getUrl()
        }, 40000));
        return link ? {
          url: link
        } : null;
      }], ['Gemini', async () => {
        const buffer = await editImageGemini(image.buffer, image.mimeType, instruction);
        caption = '✂️ *Background Removed*\n_(plain white background)_';
        return {
          buffer
        };
      }], ['free image AI', async () => {
        const buffer = await editImagePollinations(await image.getUrl(), instruction);
        caption = '✂️ *Background Removed*\n_(plain white background)_';
        return {
          buffer
        };
      }]]);
      await sendImage(sock, extra, msg, img, caption);
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[removebg]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ Remove BG error: ${err.message}`);
    }
  }
},
{
  name: 'imagehd',
  aliases: ['enhanceimage', 'hd', 'aiupscale'],
  category: 'ai',
  description: 'Enhance an image to HD quality using AI. Reply to image or provide URL.',
  usage: '.imagehd (reply to image) | .imagehd <url>',
  apiUrl: BASE + '/ai/hd',
  async execute(sock, msg, args, extra) {
    await react(sock, msg, '🔆');
    try {
      const image = await loadImage(sock, msg, args);
      if (!image) {
        return extra.reply('❌ Reply to an image or provide an image URL\n\nExample: .imagehd https://example.com/image.jpg');
      }
      let caption = '🔆 *Image Enhanced to HD*';
      const img = await firstWorking('imagehd', [['Keith API', async () => {
        // result is an array with one URL
        const link = urlFrom(await ravenn(BASE + '/ai/hd', {
          url: await image.getUrl()
        }, 40000));
        return link ? {
          url: link
        } : null;
      }], ['built-in enhancer', async () => {
        const buffer = await localEnhance(image.buffer);
        caption = '🔆 *Image Enhanced*\n_Upscaled 2x and sharpened_';
        return {
          buffer
        };
      }]]);
      await sendImage(sock, extra, msg, img, caption);
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[imagehd]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ Image HD error: ${err.message}`);
    }
  }
},
{
  name: 'imageedit',
  aliases: ['editimage', 'aiedit', 'editimg'],
  category: 'ai',
  description: 'Edit an image with an AI instruction. Reply to image or provide URL.',
  usage: '.imageedit <instruction> (reply to image) | .imageedit <url> <instruction>',
  apiUrl: BASE + '/ai/imageedit',
  async execute(sock, msg, args, extra) {
    await react(sock, msg, '🖌️');
    try {
      const image = await loadImage(sock, msg, args);
      const instruction = image ? image.remainingArgs.join(' ').trim() : '';
      if (!image || !instruction) {
        return extra.reply(`🖌️ *AI Image Editor*\n\n` + `Reply to an image and add an instruction:\n` + `_Reply to image + .imageedit make it black and white_\n\n` + `Or with a URL:\n` + `_.imageedit https://example.com/img.jpg make him smile_`);
      }
      const img = await firstWorking('imageedit', [['Keith API', async () => {
        const link = urlFrom(await ravenn(BASE + '/ai/imageedit', {
          q: instruction,
          url: await image.getUrl()
        }, 40000));
        return link ? {
          url: link
        } : null;
      }], ['Gemini', async () => ({
        buffer: await editImageGemini(image.buffer, image.mimeType, instruction)
      })], ['free image AI', async () => ({
        buffer: await editImagePollinations(await image.getUrl(), instruction)
      })]]);
      await sendImage(sock, extra, msg, img, `🖌️ *AI Edited Image*\n\n_Instruction:_ ${instruction}`);
      await react(sock, msg, '✅');
    } catch (err) {
      console.error('[imageedit]', err.message);
      await react(sock, msg, '❌');
      extra.reply(`❌ Image Edit error: ${err.message}`);
    }
  }
}];
