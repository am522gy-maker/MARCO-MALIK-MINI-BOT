/**
 * APK Downloader
 *
 * 1. Finds the REAL app on Google Play (so "free fire" gives Garena Free Fire,
 *    not a look-alike).
 * 2. Downloads the latest original file from APKPure, with Aptoide as backup.
 * 3. Checks the file really is an Android package before sending it.
 */

const fs = require('fs');
const axios = require('axios');
const big = require('../../utils/bigDownload'); // up to 2000 MB (WhatsApp's own limit)
const { isChannel } = require('../../utils/channelSock');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const http = axios.create({ timeout: 30000, headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' } });

// Per-chat rate limiting
const downloadRequests = new Map();
const COOLDOWN_MS = 5000;

const PACKAGE_RE = /^[a-zA-Z][\w]*(\.[a-zA-Z_][\w]*)+$/;

async function playStorePackages(query) {
  const { data } = await http.get('https://play.google.com/store/search', { params: { q: query, c: 'apps', hl: 'en', gl: 'US' } });
  const found = String(data).match(/\/store\/apps\/details\?id=[\w.]+/g) || [];
  return [...new Set(found.map(x => x.split('id=')[1]))];
}

async function apkpurePackages(query) {
  const { data } = await http.get('https://apkpure.com/search', { params: { q: query } });
  const found = String(data).match(/data-dt-app="[\w.]+"/g) || [];
  return [...new Set(found.map(x => x.slice(13, -1)))];
}

async function aptoideSearch(query) {
  const { data } = await http.get(`https://ws75.aptoide.com/api/7/apps/search/query=${encodeURIComponent(query)}/limit=15`);
  const list = (data?.datalist?.list || []).filter(a => a?.package && a?.file?.malware?.rank !== 'CRITICAL');
  const q = query.toLowerCase();
  const score = a => {
    const name = String(a.name || '').toLowerCase();
    return (name === q ? 4 : name.startsWith(q) ? 2 : name.includes(q) ? 1 : 0) + Math.log10((a.stats?.downloads || 0) + 1) / 10;
  };
  return list.sort((x, y) => score(y) - score(x)).map(a => a.package);
}

async function aptoideMeta(pkg) {
  try {
    const { data } = await http.get(`https://ws75.aptoide.com/api/7/app/getMeta/package_name=${encodeURIComponent(pkg)}`);
    return data?.data || null;
  } catch { return null; }
}

async function findPackages(query) {
  if (PACKAGE_RE.test(query)) return [query];
  for (const search of [playStorePackages, apkpurePackages, aptoideSearch]) {
    try {
      const list = await search(query);
      if (list.length) return list.slice(0, 1); // the top result only: never swap in a different app
    } catch (e) {
      console.error('[apk] search source failed:', e.message);
    }
  }
  return [];
}

// "PK" zip header = a real Android package (APK and XAPK are both zip files).
function looksLikePackage(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    return head[0] === 0x50 && head[1] === 0x4b;
  } finally { fs.closeSync(fd); }
}

function fileNameFrom(saved) {
  const fromHeader = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(saved.disposition || '');
  let name = fromHeader ? fromHeader[1] : '';
  if (!name) {
    try { name = new URL(saved.finalUrl).searchParams.get('filename') || ''; } catch { /* ignore */ }
  }
  try { name = decodeURIComponent(name.replace(/\+/g, ' ')); } catch { /* keep as is */ }
  return name.trim();
}

// APKPure's own app API: lists every version with a direct download link.
async function apkpureLinks(pkg) {
  const { data } = await axios.get('https://api.pureapk.com/m/v3/cms/app_version', {
    params: { hl: 'en-US', package_name: pkg },
    responseType: 'arraybuffer',
    timeout: 30000,
    headers: { 'x-cv': '3172501', 'x-sv': '29', 'x-abis': 'arm64-v8a,armeabi-v7a,armeabi,x86,x86_64', 'x-gp': '1' }
  });
  const text = Buffer.from(data).toString('latin1');
  const links = [];
  for (const m of text.matchAll(/https:\/\/download\.pureapk\.com\/b\/(X?APK)\/([\w-]+)\?[\w%=&.,~+\-]+/g)) {
    let versionCode = 0;
    try {
      const id = Buffer.from(m[2], 'base64').toString('utf8'); // package_versionCode_hash
      const parts = id.slice(pkg.length + 1).split('_');
      if (id.startsWith(`${pkg}_`)) versionCode = Number(parts[0]) || 0;
    } catch { /* ignore */ }
    if (versionCode) links.push({ kind: m[1], url: m[0], versionCode });
  }
  if (!links.length) return [];
  const newest = Math.max(...links.map(l => l.versionCode));
  const latest = links.filter(l => l.versionCode === newest);
  // A plain APK installs with one tap, so it goes first; XAPK is the backup.
  const pick = kind => latest.find(l => l.kind === kind);
  return [pick('APK'), pick('XAPK')].filter(Boolean);
}

async function download(pkg, meta) {
  const sources = [];
  try {
    for (const link of await apkpureLinks(pkg)) sources.push({ label: 'APKPure', url: link.url, headers: { 'User-Agent': 'curl/8.5.0', Accept: '*/*' } });
  } catch (e) {
    console.error('[apk] APKPure list failed:', e.message);
  }
  // Backup: APKPure's website link. It rejects "browser" names coming from a
  // server, so a plain download-tool name is used.
  for (const kind of ['APK', 'XAPK']) {
    sources.push({ label: 'APKPure', url: `https://d.apkpure.com/b/${kind}/${pkg}?version=latest`, headers: { 'User-Agent': 'curl/8.5.0', Accept: '*/*' } });
  }
  const aptoideLink = meta?.file?.path || meta?.file?.path_alt;
  if (aptoideLink) sources.push({ label: 'Aptoide', url: aptoideLink, headers: {} });

  let lastError = new Error('no download source answered');
  for (const source of sources) {
    let saved;
    try {
      saved = await big.streamToFile(source.url, { ext: 'apk', tag: 'apk', minBytes: 50000, headers: source.headers });
      if (!looksLikePackage(saved.file)) throw new Error('the downloaded file was not a valid app package');
      const name = fileNameFrom(saved);
      const isXapk = /\.xapk$/i.test(name) || /xapk/i.test(saved.contentType) || /\/XAPK\//.test(saved.finalUrl) || /\/XAPK\//.test(source.url);
      return { ...saved, source: source.label, originalName: name, isXapk };
    } catch (e) {
      if (saved?.file) big.removeQuiet(saved.file);
      lastError = e;
      console.error(`[apk] ${source.label} failed for ${pkg}:`, e.message);
    }
  }
  throw lastError;
}

module.exports = {
  name: 'apk',
  aliases: ['apksearch', 'apkdl', 'app'],
  category: 'general',
  description: 'Download the latest original APK of any app or game',
  usage: '.apk <app name or package id>',
  async execute(sock, msg, args, extra) {
    const chatId = extra.from;
    const query = args.join(' ').trim();
    const react = text => sock.sendMessage(chatId, { react: { text, key: msg.key } }).catch(() => { });
    try {
      if (!query || query.length < 2) {
        return extra.reply('❌ Usage: .apk <app name>\nExample: .apk whatsapp');
      }
      const last = downloadRequests.get(chatId);
      if (last && Date.now() - last < COOLDOWN_MS) {
        const wait = Math.ceil((COOLDOWN_MS - (Date.now() - last)) / 1000);
        return extra.reply(`⏳ Wait ${wait}s`);
      }
      downloadRequests.set(chatId, Date.now());
      await react('🔍');

      const packages = await findPackages(query);
      if (!packages.length) {
        await react('❌');
        return extra.reply(`❌ No app found for "${query}". Check the spelling or send the package id (example: com.whatsapp).`);
      }

      // A WhatsApp channel cannot show any file, so the app is posted there
      // as a card with direct download links (any size) instead of the file.
      if (isChannel(chatId)) {
        const top = packages[0];
        const info = await aptoideMeta(top);
        const sizeBytes = Number(info?.file?.filesize || 0);
        const mirror = info?.file?.path || info?.file?.path_alt;
        await sock.sendMessage(chatId, {
          text: [
            '╭━━〔 📦 *APK DOWNLOADER* 〕━━⬣',
            `┃ 📱 *${info?.name || query}*`,
            info?.file?.vername ? `┃ 🔖 Version: ${info.file.vername}` : null,
            `┃ 🆔 ${top}`,
            sizeBytes ? `┃ 💾 Size: ${big.mb(sizeBytes)} MB` : null,
            '╰━━━━━━━━━━━━━━━━⬣',
            '',
            `⬇️ *Download (APKPure, latest):*\nhttps://d.apkpure.com/b/APK/${top}?version=latest`,
            mirror ? `\n⬇️ *Mirror (Aptoide):*\n${mirror}` : null,
            `\n🛒 *Google Play:*\nhttps://play.google.com/store/apps/details?id=${top}`,
            '\nℹ️ Channels cannot show files, so the app is posted as download links. Use .apk in a chat or group to receive the file itself.'
          ].filter(Boolean).join('\n')
        });
        await react('✅');
        return;
      }

      let saved, pkg, meta, lastError;
      for (const candidate of packages) {
        try {
          meta = await aptoideMeta(candidate);
          const declared = Number(meta?.file?.filesize || 0);
          if (declared > big.MAX_BYTES) {
            lastError = new Error(`this app is ${big.mb(declared)} MB; WhatsApp cannot send any file above ${big.MAX_MB} MB`);
            continue;
          }
          saved = await download(candidate, meta);
          pkg = candidate;
          break;
        } catch (e) {
          lastError = e;
        }
      }
      if (!saved) throw lastError || new Error('download failed');

      try {
        const ext = saved.isXapk ? 'xapk' : 'apk';
        const appName = meta?.name || saved.originalName.replace(/_v?[\d][\w.\-]*_apkpure(\.com)?\.x?apk$/i, '').replace(/\.x?apk$/i, '') || query;
        const version = /_v?([\d][\w.\-]*?)_apkpure/i.exec(saved.originalName)?.[1] || meta?.file?.vername || '';
        const fileName = `${appName.replace(/[^a-zA-Z0-9 ._-]/g, '').trim().replace(/\s+/g, '_') || 'app'}${version ? `_${version}` : ''}.${ext}`;

        await react('⬆️');
        await big.sendFile(sock, chatId, saved.file, {
          fileName,
          mimetype: saved.isXapk ? 'application/octet-stream' : 'application/vnd.android.package-archive',
          channelKind: 'apk',
          caption: [
            '╭━━〔 📦 *APK DOWNLOADER* 〕━━⬣',
            `┃ 📱 *${appName}*`,
            version ? `┃ 🔖 Version: ${version}` : null,
            `┃ 🆔 ${pkg}`,
            `┃ 💾 Size: ${big.mb(saved.size)} MB`,
            `┃ 🌐 Source: ${saved.source} (original, latest)`,
            '╰━━━━━━━━━━━━━━━━⬣',
            saved.isXapk ? '\nℹ️ This app comes as an *XAPK* (app + game data). Install it with the free "APKPure" or "XAPK Installer" app.' : null
          ].filter(Boolean).join('\n'),
          quoted: msg
        });
      } finally {
        big.removeQuiet(saved.file);
      }
      await react('✅');
      console.log('[apk]', pkg, '-', query);
    } catch (error) {
      console.error('[apk]', error.message);
      downloadRequests.delete(chatId);
      await extra.reply(`❌ Download failed: ${error.message}`);
      await react('❌');
    }
  }
};
