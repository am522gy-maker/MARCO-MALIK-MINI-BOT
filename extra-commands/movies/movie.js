'use strict';

/*
 * Movie commands: details, Urdu/Hindi summary and the official trailer.
 *
 * Full films are NOT downloaded: copyrighted movies from Netflix, cinema or
 * streaming apps cannot be copied legally, and the old pirate-site service these
 * commands used is permanently offline. The bot gives the details, the trailer
 * and where to look instead.
 */

const axios = require('axios');
const yts = require('yt-search');
const big = require('../../utils/bigDownload');

const UA = { 'User-Agent': '3XLegendsBot/3.1 (WhatsApp bot)' };

async function wikiSearch(lang, query) {
  const { data } = await axios.get(`https://${lang}.wikipedia.org/w/api.php`, {
    timeout: 20000,
    headers: UA,
    params: { action: 'query', list: 'search', srsearch: query, srlimit: 5, format: 'json' }
  });
  return data?.query?.search || [];
}

async function wikiSummary(lang, title) {
  const { data } = await axios.get(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { timeout: 20000, headers: UA });
  return data;
}

async function wikiLangTitle(title, lang) {
  try {
    const { data } = await axios.get('https://en.wikipedia.org/w/api.php', {
      timeout: 20000,
      headers: UA,
      params: { action: 'query', prop: 'langlinks', titles: title, lllang: lang, format: 'json' }
    });
    const page = Object.values(data?.query?.pages || {})[0];
    return page?.langlinks?.[0]?.['*'] || null;
  } catch {
    return null;
  }
}

async function findMovie(query) {
  const hits = await wikiSearch('en', `${query} film`);
  const hit = hits.find(h => /film|movie/i.test(h.title + ' ' + h.snippet)) || hits[0];
  if (!hit) return null;

  const english = await wikiSummary('en', hit.title);
  let urdu = null;

  for (const lang of ['ur', 'hi']) {
    const title = await wikiLangTitle(hit.title, lang);
    if (!title) continue;
    try {
      const page = await wikiSummary(lang, title);
      if (page?.extract) { urdu = { lang, text: page.extract }; break; }
    } catch { /* try next language */ }
  }

  return { english, urdu };
}

async function findTrailer(query, language = 'hindi') {
  const result = await yts(`${query} official trailer ${language}`);
  return (result?.videos || []).find(v => /trailer|teaser/i.test(v.title)) || result?.videos?.[0] || null;
}

const clip = (text, max) => (String(text || '').length > max ? String(text).slice(0, max).trim() + '…' : String(text || ''));

async function movieCard(sock, msg, extra, query) {
  const chatId = extra.from || msg.key.remoteJid;
  await extra.react('🎬');

  const [movie, trailer] = await Promise.all([
    findMovie(query).catch(() => null),
    findTrailer(query).catch(() => null)
  ]);

  if (!movie && !trailer) {
    await extra.react('❌');
    return extra.reply(`❌ No movie found for "${query}". Please check the name and try again.`);
  }

  const lines = ['╭━━〔 🎬 *MOVIE* 〕━━⬣'];
  const info = movie?.english;

  if (info?.title) lines.push(`┃ 🎞️ *${info.title}*`);
  if (info?.description) lines.push(`┃ 📌 ${info.description}`);
  lines.push('╰━━━━━━━━━━━━━━━━⬣');

  if (info?.extract) lines.push('', '📝 *About:*', clip(info.extract, 700));

  if (trailer) lines.push('', `▶️ *Trailer:* ${trailer.title}`, `⏱️ ${trailer.timestamp || ''}`, `🔗 ${trailer.url}`);
  if (info?.content_urls?.desktop?.page) lines.push('', `📖 ${info.content_urls.desktop.page}`);

  lines.push('', '_Full film (free / public domain): *.fullmovie <name>*  •  Trailer video: *.trailer <name>*_');

  const caption = lines.join('\n');
  const image = info?.originalimage?.source || info?.thumbnail?.source || trailer?.thumbnail;

  if (image) {
    try {
      await sock.sendMessage(chatId, { image: { url: image }, caption }, { quoted: msg });
      return extra.react('✅');
    } catch { /* fall back to text */ }
  }

  await sock.sendMessage(chatId, { text: caption }, { quoted: msg });
  await extra.react('✅');
}


/*
 * .fullmovie <name> — downloads a COMPLETE film and sends it as a file.
 * Source: Internet Archive's public-domain "Feature Films" library (thousands
 * of classic and free films). Any length; WhatsApp's own limit is 2 GB.
 * Copyrighted new releases are not there and are not downloaded.
 */
async function archiveSearch(query) {
  const clean = String(query).replace(/[():"\\]/g, ' ').trim();
  const collections = 'mediatype:(movies) AND collection:(feature_films OR moviesandfilms OR silent_films OR classic_cartoons)';
  const run = async q => {
    const { data } = await axios.get('https://archive.org/advancedsearch.php', {
      timeout: 25000,
      headers: UA,
      params: { q: `${q} AND ${collections}`, fl: ['identifier', 'title', 'year', 'downloads'], rows: 10, output: 'json', sort: ['downloads desc'] }
    });
    return (data?.response?.docs || []).filter(d => !/trailer|teaser|preview/i.test(String(d.title || d.identifier)));
  };
  const byTitle = await run(`title:(${clean})`);
  return byTitle.length ? byTitle : run(`(${clean})`);
}

// Lists every playable file of one film, smallest first.
async function archiveFiles(identifier) {
  const { data } = await axios.get(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, { timeout: 25000, headers: UA });
  const all = (data?.files || []).filter(f => /\.(mp4|m4v|mkv|webm|avi|ogv)$/i.test(f.name || '') && Number(f.size || 0) > 0);
  const fits = all.filter(f => Number(f.size) <= big.MAX_BYTES);
  if (!fits.length) {
    if (all.length) throw new Error(`this film's files are bigger than ${big.MAX_MB} MB (WhatsApp limit)`);
    return [];
  }
  // A normal MP4 plays on every phone, so MP4 files are used whenever the film has any.
  const mp4 = fits.filter(f => /\.mp4$/i.test(f.name));
  return (mp4.length ? mp4 : fits)
    .sort((x, y) => Number(x.size) - Number(y.size))
    .map(f => ({
      url: `https://archive.org/download/${encodeURIComponent(identifier)}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
      name: f.name,
      size: Number(f.size),
      length: Number(f.length || 0),
      title: data?.metadata?.title || identifier,
      year: data?.metadata?.year || data?.metadata?.date || ''
    }));
}

/*
 * Three size choices from the film's files (sorted smallest first):
 *   small  = the smallest file      (least data)
 *   medium = the file in the middle
 *   hd     = the biggest file that still fits in WhatsApp (best picture)
 * A film with one file gets one choice, a film with two gets small + hd.
 */
const SIZE_KEYS = ['small', 'medium', 'hd'];
const SIZE_LABEL = { small: '📱 SMALL', medium: '🎞️ MEDIUM', hd: '🖥️ HD' };

function sizeOptions(files) {
  if (!files.length) return [];
  if (files.length === 1) return [{ key: 'hd', file: files[0] }];
  const out = [{ key: 'small', file: files[0] }];
  if (files.length > 2) out.push({ key: 'medium', file: files[Math.floor((files.length - 1) / 2)] });
  out.push({ key: 'hd', file: files[files.length - 1] });
  return out;
}

// The film each chat is choosing a size for. Kept for 15 minutes.
const pending = new Map();
const PENDING_MS = 15 * 60 * 1000;

function rememberChoice(chatId, options) {
  pending.set(chatId, { options, at: Date.now() });
  if (pending.size > 500) pending.delete(pending.keys().next().value);
}

function recallChoice(chatId, key) {
  const saved = pending.get(chatId);
  if (!saved || Date.now() - saved.at > PENDING_MS) { pending.delete(chatId); return null; }
  return saved.options.find(o => o.key === key) || null;
}

async function sendMovieFile(sock, msg, extra, file) {
  const chatId = extra.from || msg.key.remoteJid;
  let saved;
  // A channel shows a film only as a normal video (64 MB at most). A bigger film
  // is not downloaded for nothing: the channel gets its direct download link.
  if (String(chatId).endsWith('@newsletter')) {
    const limit = require('../../utils/downloadLimits').getChannelLimits().movie;
    if (Number(file.size) > limit.bytes) {
      return extra.reply([
        '╭━━〔 🎬 *FULL MOVIE* 〕━━⬣',
        `┃ 🎞️ *${String(file.title).slice(0, 90)}*`,
        file.year ? `┃ 📅 ${String(file.year).slice(0, 10)}` : null,
        file.length ? `┃ ⏱️ ${big.formatDuration(file.length)}` : null,
        `┃ 💾 ${big.mb(file.size)} MB`,
        `┃ ⚠️ Too big for a channel post (limit ${limit.mb} MB).`,
        '╰━━━━━━━━━━━━━━━━⬣',
        '',
        `📥 *Download:* ${file.url}`,
        '',
        '_Use this command in a normal chat or group to receive the film file itself._'
      ].filter(Boolean).join('\n'));
    }
  }
  try {
    await extra.reply([
      '╭━━〔 🎬 *FULL MOVIE* 〕━━⬣',
      `┃ 🎞️ *${String(file.title).slice(0, 90)}*`,
      file.year ? `┃ 📅 ${String(file.year).slice(0, 10)}` : null,
      file.length ? `┃ ⏱️ ${big.formatDuration(file.length)}` : null,
      `┃ 💾 ${big.mb(file.size)} MB`,
      '┃ 📥 Downloading... big films can take several minutes.',
      '╰━━━━━━━━━━━━━━━━⬣'
    ].filter(Boolean).join('\n'));

    await extra.react('📥');
    saved = await big.streamToFile(file.url, { ext: (file.name.split('.').pop() || 'mp4').toLowerCase(), tag: 'movie' });
    await extra.react('📤');
    await big.sendFile(sock, chatId, saved.file, {
      fileName: `${big.safeName(file.title, 'movie')}.${file.name.split('.').pop()}`,
      mimetype: /\.mp4$/i.test(file.name) ? 'video/mp4' : 'video/x-matroska',
      channelKind: 'movie',
      caption: `🎬 *${file.title}*${file.year ? ` (${String(file.year).slice(0, 4)})` : ''}\n💾 ${big.mb(saved.size)} MB${file.length ? `  ⏱️ ${big.formatDuration(file.length)}` : ''}\n_Public-domain film • Internet Archive_`,
      quoted: msg
    });
    await extra.react('✅');
  } catch (e) {
    await extra.react('❌');
    await extra.reply(`❌ Movie download failed: ${e.message}`);
  } finally {
    if (saved?.file) big.removeQuiet(saved.file);
  }
}

const fullMovieCommand = {
  name: 'fullmovie',
  aliases: ['moviedl', 'downloadmovie', 'moviefile', 'filmdl', 'freemovie'],
  category: 'Movies',
  description: 'Download a complete public-domain film as a file. Choose the size: small, medium or HD (up to 2 GB)',
  usage: '.fullmovie <movie name> [small|medium|hd]',
  async execute(sock, msg, args, extra) {
    const words = (args || []).slice();
    // ".fullmovie Nosferatu hd" skips the buttons and sends that size straight away.
    const last = String(words[words.length - 1] || '').toLowerCase();
    const wanted = words.length > 1 && SIZE_KEYS.includes(last) ? words.pop() && last : null;
    const query = words.join(' ').trim();
    if (!query) return extra.reply(`❌ Usage: *.fullmovie <movie name>*\nExample: *.fullmovie Night of the Living Dead*\n\n_Free & public-domain films (classics, old cinema, cartoons). Any length up to 2 GB._`);
    const chatId = extra.from || msg.key.remoteJid;
    await extra.react('🔎');
    try {
      const hits = await archiveSearch(query);
      let files = [];
      let lastError = null;
      for (const hit of hits.slice(0, 5)) {
        try {
          files = await archiveFiles(hit.identifier);
          if (files.length) break;
        } catch (e) { lastError = e; }
      }
      const options = sizeOptions(files);
      if (!options.length) {
        await extra.react('❌');
        return extra.reply(lastError
          ? `❌ ${lastError.message}`
          : `❌ "${query}" is not in the free public-domain film library.\n\nNew / copyrighted films cannot be downloaded. Use *.movie ${query}* for details and *.trailer ${query}* for the trailer.`);
      }

      if (options.length === 1) return sendMovieFile(sock, msg, extra, options[0].file);
      if (wanted) {
        const exact = options.find(o => o.key === wanted) || options[options.length - 1];
        return sendMovieFile(sock, msg, extra, exact.file);
      }

      rememberChoice(chatId, options);
      const film = options[0].file;
      const prefix = extra.prefix || '.';
      const body = [
        '╭━━〔 🎬 *FULL MOVIE* 〕━━⬣',
        `┃ 🎞️ *${String(film.title).slice(0, 90)}*`,
        film.year ? `┃ 📅 ${String(film.year).slice(0, 10)}` : null,
        film.length ? `┃ ⏱️ ${big.formatDuration(film.length)}` : null,
        '┃',
        '┃ *Choose the size:*',
        ...options.map(o => `┃ ${SIZE_LABEL[o.key]} — ${big.mb(o.file.size)} MB`),
        '╰━━━━━━━━━━━━━━━━⬣',
        '',
        `_Tap a button, or type ${options.map(o => `*${prefix}movie${o.key}*`).join(' / ')}_`
      ].filter(v => v !== null).join('\n');

      try {
        const { sendButtonCard, quickReply, CMD_PREFIX } = require('../../utils/menuButtons');
        await sendButtonCard(sock, chatId, msg, {
          body,
          footer: 'Public-domain film • Internet Archive',
          buttons: options.map(o => quickReply(`${SIZE_LABEL[o.key]} ${big.mb(o.file.size)} MB`, `${CMD_PREFIX}movie${o.key}`))
        });
      } catch {
        // Buttons could not be sent: the same choices work as typed commands.
        await extra.reply(body);
      }
      await extra.react('👇');
    } catch (e) {
      await extra.react('❌');
      await extra.reply(`❌ Movie search failed: ${e.message}`);
    }
  }
};

// .moviesmall / .moviemedium / .moviehd — sends the size chosen for the last .fullmovie in this chat.
const sizeCommands = SIZE_KEYS.map(key => ({
  name: `movie${key}`,
  aliases: [],
  category: 'Movies',
  description: `Send the ${key} size of the film chosen with .fullmovie`,
  usage: `.movie${key}`,
  async execute(sock, msg, args, extra) {
    const chatId = extra.from || msg.key.remoteJid;
    const choice = recallChoice(chatId, key);
    if (!choice) return extra.reply('❌ No film is waiting for a size here. Search first: *.fullmovie <movie name>*');
    pending.delete(chatId);
    return sendMovieFile(sock, msg, extra, choice.file);
  }
}));

const usage = name => `❌ Usage: *.${name} <movie name>*\nExample: *.${name} Maula Jatt*`;

module.exports = [
  {
    name: 'movie',
    aliases: ['film', 'moviedetail', 'moviesearch', 'searchmovie', 'moviebox', 'mbsearch', 'imdb'],
    category: 'Movies',
    description: 'Movie details with Urdu/Hindi summary and the official trailer',
    usage: '.movie <movie name>',
    async execute(sock, msg, args, extra) {
      const query = (args || []).join(' ').trim();
      if (!query) return extra.reply(usage('movie'));
      try {
        await movieCard(sock, msg, extra, query);
      } catch (e) {
        await extra.react('❌');
        await extra.reply(`❌ Movie search failed: ${e.message}`);
      }
    }
  },
  {
    name: 'trailer',
    aliases: ['movietrailer', 'gettrailer'],
    category: 'Movies',
    description: 'Find the official trailer of a movie (Hindi/Urdu first)',
    usage: '.trailer <movie name>',
    async execute(sock, msg, args, extra) {
      const query = (args || []).join(' ').trim();
      if (!query) return extra.reply(usage('trailer'));
      const chatId = extra.from || msg.key.remoteJid;
      await extra.react('🎞️');
      try {
        const trailer = await findTrailer(query);
        if (!trailer) {
          await extra.react('❌');
          return extra.reply('❌ No trailer found.');
        }
        const caption = `▶️ *${trailer.title}*\n👤 ${trailer.author?.name || ''}\n⏱️ ${trailer.timestamp || ''}\n🔗 ${trailer.url}`;
        // v3.2: the trailer itself is downloaded and sent as a video.
        let saved;
        try {
          saved = await require('../../utils/ytdl').downloadToFile(trailer.url, 'video', { seconds: trailer.seconds });
          await big.sendFile(sock, chatId, saved.file, { kind: 'video', title: trailer.title, caption, quoted: msg });
        } catch (e) {
          console.log('[trailer] video download failed:', e.message);
          try {
            await sock.sendMessage(chatId, { image: { url: trailer.thumbnail }, caption }, { quoted: msg });
          } catch {
            await sock.sendMessage(chatId, { text: caption }, { quoted: msg });
          }
        } finally {
          if (saved?.file) big.removeQuiet(saved.file);
        }
        await extra.react('✅');
      } catch (e) {
        await extra.react('❌');
        await extra.reply(`❌ Trailer search failed: ${e.message}`);
      }
    }
  },
  {
    name: 'actor',
    aliases: ['actorsearch', 'findactor'],
    category: 'Movies',
    description: 'Short profile of an actor',
    usage: '.actor <name>',
    async execute(sock, msg, args, extra) {
      const query = (args || []).join(' ').trim();
      if (!query) return extra.reply(usage('actor'));
      const chatId = extra.from || msg.key.remoteJid;
      await extra.react('🎭');
      try {
        const hit = (await wikiSearch('en', `${query} actor`))[0];
        if (!hit) {
          await extra.react('❌');
          return extra.reply('❌ No actor found.');
        }
        const page = await wikiSummary('en', hit.title);
        const caption = `🎭 *${page.title}*\n${page.description ? `📌 ${page.description}\n` : ''}\n${clip(page.extract, 800)}\n\n📖 ${page.content_urls?.desktop?.page || ''}`;
        const image = page.originalimage?.source || page.thumbnail?.source;
        if (image) {
          try {
            await sock.sendMessage(chatId, { image: { url: image }, caption }, { quoted: msg });
            return extra.react('✅');
          } catch { /* text below */ }
        }
        await sock.sendMessage(chatId, { text: caption }, { quoted: msg });
        await extra.react('✅');
      } catch (e) {
        await extra.react('❌');
        await extra.reply(`❌ Actor search failed: ${e.message}`);
      }
    }
  }
  ,fullMovieCommand
  ,...sizeCommands
];

// For tests.
module.exports.sizeOptions = sizeOptions;

