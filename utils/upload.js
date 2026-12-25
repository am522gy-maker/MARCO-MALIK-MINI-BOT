'use strict';

/**
 * File uploader used by .tourl / .url / .upload
 *
 * Tries several free file hosts one after another and returns the first link that works, so one
 * host being down (or blocking the server) no longer breaks the command.
 */

const axios = require('axios');
const FormData = require('form-data');

const MB = 1024 * 1024;
const UA = 'Mozilla/5.0 (compatible; 3X-LEGENDS-MINI-BOT/2.1; +https://github.com/3X-LEGENDS/3X-LEGENDS-MINI-BOT)';
const NETWORK_ERRORS = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN', 'EPIPE']);

function newForm(fields, fileField, buffer, filename, mimetype) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append(fileField, buffer, {
    filename,
    contentType: mimetype
  });
  return form;
}

async function post(url, form, timeout = 45000) {
  const response = await axios.post(url, form, {
    headers: {
      ...form.getHeaders(),
      'User-Agent': UA
    },
    timeout,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    responseType: 'text',
    transformResponse: [data => data]
  });
  return String(response.data || '').trim();
}

function asUrl(text) {
  const found = String(text).match(/https?:\/\/\S+/);
  if (!found) throw new Error(String(text).replace(/\s+/g, ' ').slice(0, 100) || 'empty reply');
  return found[0];
}

function asJson(text) {
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new Error(String(text).replace(/\s+/g, ' ').slice(0, 100) || 'invalid reply');
  }
}

// name: shown to the user | max: largest file the host accepts | note: shown under the link
const HOSTS = [{
  name: 'Catbox',
  max: 200 * MB,
  note: '',
  run: async (buffer, filename, mimetype) => asUrl(await post('https://catbox.moe/user/api.php', newForm({
    reqtype: 'fileupload'
  }, 'fileToUpload', buffer, filename, mimetype)))
}, {
  name: 'Litterbox',
  max: 1000 * MB,
  note: 'This link expires after 72 hours.',
  run: async (buffer, filename, mimetype) => asUrl(await post('https://litterbox.catbox.moe/resources/internals/api.php', newForm({
    reqtype: 'fileupload',
    time: '72h'
  }, 'fileToUpload', buffer, filename, mimetype)))
}, {
  name: '0x0.st',
  max: 500 * MB,
  note: 'This link expires after a while (bigger files expire sooner).',
  run: async (buffer, filename, mimetype) => asUrl(await post('https://0x0.st', newForm({}, 'file', buffer, filename, mimetype)))
}, {
  name: 'qu.ax',
  max: 250 * MB,
  note: '',
  run: async (buffer, filename, mimetype) => {
    const json = asJson(await post('https://qu.ax/upload.php', newForm({}, 'files[]', buffer, filename, mimetype)));
    const url = json?.files?.[0]?.url;
    if (!json?.success || !url) throw new Error('no link returned');
    return url;
  }
}, {
  name: 'tmpfiles.org',
  max: 100 * MB,
  note: 'This link expires after about 1 hour.',
  run: async (buffer, filename, mimetype) => {
    const json = asJson(await post('https://tmpfiles.org/api/v1/upload', newForm({}, 'file', buffer, filename, mimetype)));
    const page = String(json?.data?.url || '');
    if (json?.status !== 'success' || !/^https?:\/\//i.test(page)) throw new Error('no link returned');
    // The API gives a preview page; adding /dl/ gives the direct file link.
    return page.replace(/^http:\/\//i, 'https://').replace(/tmpfiles\.org\/(?!dl\/)/i, 'tmpfiles.org/dl/');
  }
}, {
  name: 'Uguu',
  max: 128 * MB,
  note: 'This link expires after about 3 hours.',
  run: async (buffer, filename, mimetype) => {
    const json = asJson(await post('https://uguu.se/upload', newForm({}, 'files[]', buffer, filename, mimetype)));
    const url = json?.files?.[0]?.url;
    if (!json?.success || !url) throw new Error('no link returned');
    return url;
  }
}];

function shortError(error) {
  const data = error.response?.data;
  const detail = (typeof data === 'string' ? data : data?.message || data?.error) || error.message || 'unknown error';
  const status = error.response?.status ? ` (HTTP ${error.response.status})` : '';
  return `${String(detail).replace(/\s+/g, ' ').slice(0, 80)}${status}`;
}

// A dropped connection should not fail the upload, so network-level errors get one retry.
async function withRetry(task) {
  try {
    return await task();
  } catch (error) {
    if (error.response || !NETWORK_ERRORS.has(error.code)) throw error;
    await new Promise(resolve => setTimeout(resolve, 1500));
    return task();
  }
}

/**
 * Upload a Buffer. Resolves { url, host, note } or throws an Error that lists what went wrong.
 */
async function uploadBuffer(buffer, filename, mimetype) {
  const errors = [];
  for (const host of HOSTS) {
    if (buffer.length > host.max) {
      errors.push(`${host.name}: file too big`);
      continue;
    }
    try {
      const url = await withRetry(() => host.run(buffer, filename, mimetype));
      return {
        url,
        host: host.name,
        note: host.note
      };
    } catch (error) {
      console.error(`[upload] ${host.name} failed:`, shortError(error));
      errors.push(`${host.name}: ${shortError(error)}`);
    }
  }
  throw new Error(errors.slice(0, 4).join(' | '));
}
module.exports = {
  uploadBuffer,
  HOSTS
};
