const fs = require("fs");
const path = require("path");
const config = require("../config/config");

const DB_DIR = process.env.DATA_DIR ? require('path').join(process.env.DATA_DIR, 'database') : __dirname;

const FILES = {
  groups: path.join(DB_DIR, "groups.json"),
  users: path.join(DB_DIR, "users.json"),
  warnings: path.join(DB_DIR, "warnings.json"),
  mods: path.join(DB_DIR, "mods.json"),
  muted: path.join(DB_DIR, "muted.json"),
  botmode: path.join(DB_DIR, "botmode.json"),
  settings: path.join(DB_DIR, "bot-settings.json"),
  session: path.join(DB_DIR, "session.json")
};

if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const defaults = {
  groups: {},
  users: {},
  warnings: {},
  mods: { moderators: [] },
  muted: {},
  botmode: { mode: "public" },
  settings: {},
  session: {}
};

const cache = {};

function read(file) {
  if (cache[file] !== undefined) return cache[file];

  let data;

  try {
    const content = fs.readFileSync(file, "utf8");
    if (content.trim()) data = JSON.parse(content);
  } catch (error) {
    console.error("[DB] Read failed:", path.basename(file), error.message);
  }

  if (data === undefined) {
    try {
      const backup = file + ".bak";
      if (fs.existsSync(backup)) {
        const content = fs.readFileSync(backup, "utf8");
        data = JSON.parse(content);
        fs.writeFileSync(file, content, "utf8");
      }
    } catch (error) {
      console.error("[DB] Backup recovery failed:", error.message);
    }
  }

  if (data === undefined || data === null) {
    data = {};
  }

  cache[file] = data;
  return data;
}

function write(file, data) {
  cache[file] = data;

  try {
    const temporary = file + ".tmp";
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2), "utf8");

    if (fs.existsSync(file)) {
      try {
        fs.copyFileSync(file, file + ".bak");
      } catch {}
    }

    fs.renameSync(temporary, file);
  } catch (error) {
    console.error("[DB] Write failed:", path.basename(file), error.message);
    return false;
  }

  return true;
}

for (const [name, file] of Object.entries(FILES)) {
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(defaults[name], null, 2));
  }
}

function getGroupSettings(jid) {
  const groups = read(FILES.groups);

  if (!groups[jid]) {
    groups[jid] = { ...(config.defaultGroupSettings || {}) };
    write(FILES.groups, groups);
  }

  return groups[jid];
}

function updateGroupSettings(jid, settings) {
  const groups = read(FILES.groups);

  groups[jid] = {
    ...(groups[jid] || config.defaultGroupSettings || {}),
    ...settings
  };

  return write(FILES.groups, groups);
}

function getUser(jid) {
  const users = read(FILES.users);

  if (!users[jid]) {
    users[jid] = {
      registered: Date.now(),
      premium: false,
      banned: false
    };
    write(FILES.users, users);
  }

  return users[jid];
}

function updateUser(jid, data) {
  const users = read(FILES.users);
  users[jid] = { ...(users[jid] || {}), ...data };
  return write(FILES.users, users);
}

function getWarnings(group, user) {
  return read(FILES.warnings)[`${group}_${user}`] || {
    count: 0,
    warnings: []
  };
}

function addWarning(group, user, reason) {
  const warnings = read(FILES.warnings);
  const key = `${group}_${user}`;

  if (!warnings[key]) warnings[key] = { count: 0, warnings: [] };

  warnings[key].count++;
  warnings[key].warnings.push({
    reason,
    date: Date.now()
  });

  write(FILES.warnings, warnings);
  return warnings[key];
}

function removeWarning(group, user) {
  const warnings = read(FILES.warnings);
  const key = `${group}_${user}`;

  if (!warnings[key] || warnings[key].count <= 0) return false;

  warnings[key].count--;
  warnings[key].warnings.pop();
  return write(FILES.warnings, warnings);
}

function clearWarnings(group, user) {
  const warnings = read(FILES.warnings);
  delete warnings[`${group}_${user}`];
  return write(FILES.warnings, warnings);
}

function getModerators() {
  return read(FILES.mods).moderators || [];
}

function addModerator(jid) {
  const mods = read(FILES.mods);
  if (!Array.isArray(mods.moderators)) mods.moderators = [];

  if (mods.moderators.includes(jid)) return false;

  mods.moderators.push(jid);
  return write(FILES.mods, mods);
}

function removeModerator(jid) {
  const mods = read(FILES.mods);
  mods.moderators = (mods.moderators || []).filter(item => item !== jid);
  return write(FILES.mods, mods);
}

function isModerator(jid) {
  return getModerators().includes(jid);
}

function isOwner(jid) {
  if (isModerator(jid)) return true;

  const configData = require("../config/config");
  const sessionDir = path.join(
    __dirname,
    configData.sessionName || "session"
  );

  const mapping = path.join(
    sessionDir,
    `lid-mapping-${jid}_reverse.json`
  );

  try {
    if (fs.existsSync(mapping)) {
      const mapped = JSON.parse(fs.readFileSync(mapping, "utf8").trim());
      return getModerators().includes(String(mapped));
    }
  } catch {}

  return false;
}

function getBadWords(group) {
  const settings = getGroupSettings(group);
  return Array.isArray(settings.badwords) ? settings.badwords : [];
}

function addBadWord(group, word) {
  const settings = getGroupSettings(group);
  const clean = String(word).toLowerCase().trim();

  if (!Array.isArray(settings.badwords)) settings.badwords = [];
  if (settings.badwords.includes(clean)) return false;

  settings.badwords.push(clean);
  return updateGroupSettings(group, settings);
}

function removeBadWord(group, word) {
  const settings = getGroupSettings(group);
  if (!Array.isArray(settings.badwords)) return false;

  const clean = String(word).toLowerCase().trim();
  const oldLength = settings.badwords.length;

  settings.badwords = settings.badwords.filter(item => item !== clean);

  if (settings.badwords.length === oldLength) return false;
  return updateGroupSettings(group, settings);
}

function muteUser(group, jid) {
  const muted = read(FILES.muted);
  if (!Array.isArray(muted[group])) muted[group] = [];

  const number = jid.split("@")[0] + "@s.whatsapp.net";

  if (!muted[group].includes(number)) {
    muted[group].push(number);
  }

  return write(FILES.muted, muted);
}

function unmuteUser(group, jid) {
  const muted = read(FILES.muted);
  if (!Array.isArray(muted[group])) return false;

  const number = jid.split("@")[0] + "@s.whatsapp.net";
  const oldLength = muted[group].length;

  muted[group] = muted[group].filter(item => item !== number);

  if (muted[group].length === oldLength) return false;
  return write(FILES.muted, muted);
}

function isUserMuted(group, jid) {
  const muted = read(FILES.muted);
  const number = jid.split("@")[0] + "@s.whatsapp.net";
  return (muted[group] || []).includes(number);
}

function getMutedUsers(group) {
  return read(FILES.muted)[group] || [];
}

function getBotMode() {
  return read(FILES.botmode).mode || "public";
}

const VALID_BOT_MODES = ["public", "private", "group", "pm"];

function setBotMode(mode) {
  if (!VALID_BOT_MODES.includes(mode)) {
    throw new Error("Invalid mode: " + mode);
  }

  return write(FILES.botmode, { mode });
}

const BOT_SETTINGS_DEFAULTS = {
  prefix: ".",
  botName: "3X LEGENDS MINI BOT",
  timezone: "Africa/Nairobi",
  menuStyle: "1",
  fontStyle: "normal",
  presenceMode: "off",
  autoReadMode: "off",
  autoReact: false,
  autoReactMode: "bot",
  alwaysOnline: false,
  autoStatusView: false,
  autoStatusReact: false,
  autoStatusEmoji: "💙",
  autoStatusEmojiPool: [],
  autoStatusRandomEmoji: false,
  readReceipts: "off",
  menuImageCustom: false,
  selfMode: false,
  autoSticker: false,
  autoDownload: false,
  autoBio: false
};

// These settings belong to each connected number on its own. When one person
// changes them, only their own bot changes; everyone else keeps theirs.
const PERSONAL_KEYS = new Set([
  "botName", "ownerName", "menuStyle", "menuImageCustom", "menuImageData",
  "fontStyle", "timezone", "prefix"
]);

function sessionPhone() {
  try { return require("../utils/sessionContext").currentPhone(); } catch { return ""; }
}

function getBotSetting(key) {
  const settings = read(FILES.settings);
  const phone = PERSONAL_KEYS.has(key) ? sessionPhone() : "";
  if (phone) {
    const mine = settings.__sessions?.[phone] || {};
    return mine[key] !== undefined ? mine[key] : BOT_SETTINGS_DEFAULTS[key];
  }
  return settings[key] !== undefined
    ? settings[key]
    : BOT_SETTINGS_DEFAULTS[key];
}

function setBotSetting(key, value) {
  const settings = read(FILES.settings);
  const phone = PERSONAL_KEYS.has(key) ? sessionPhone() : "";
  if (phone) {
    settings.__sessions = settings.__sessions || {};
    settings.__sessions[phone] = { ...(settings.__sessions[phone] || {}), [key]: value };
  } else {
    settings[key] = value;
  }
  return write(FILES.settings, settings);
}

function getAllBotSettings() {
  const { __sessions, ...global } = read(FILES.settings);
  const phone = sessionPhone();
  const result = { ...BOT_SETTINGS_DEFAULTS, ...global };
  if (phone) {
    for (const key of PERSONAL_KEYS) result[key] = BOT_SETTINGS_DEFAULTS[key];
    Object.assign(result, __sessions?.[phone] || {});
  }
  return result;
}

function updateBotSettings(data) {
  const settings = read(FILES.settings);
  Object.assign(settings, data);
  return write(FILES.settings, settings);
}

function getAntiforwardSettings(group) {
  const settings = getGroupSettings(group);

  return {
    antiforward: settings.antiforward === true,
    antiforwardAction: settings.antiforwardAction || "delete",
    antiforwardWarnings: settings.antiforwardWarnings || {},
    antiforwardMaxWarnings: settings.antiforwardMaxWarnings || 3
  };
}

function updateAntiforwardSettings(group, enabled, action = "delete", maxWarnings = 3) {
  return updateGroupSettings(group, {
    antiforward: enabled,
    antiforwardAction: action,
    antiforwardMaxWarnings: maxWarnings
  });
}

function addAntiforwardWarning(group, user) {
  const settings = getGroupSettings(group);

  if (!settings.antiforwardWarnings) {
    settings.antiforwardWarnings = {};
  }

  settings.antiforwardWarnings[user] =
    (settings.antiforwardWarnings[user] || 0) + 1;

  updateGroupSettings(group, settings);
  return settings.antiforwardWarnings[user];
}

function getAntiforwardWarningCount(group, user) {
  const settings = getGroupSettings(group);
  return settings.antiforwardWarnings?.[user] || 0;
}

function clearAntiforwardWarning(group, user) {
  const settings = getGroupSettings(group);
  if (!settings.antiforwardWarnings) return false;

  delete settings.antiforwardWarnings[user];
  return updateGroupSettings(group, settings);
}

function clearAllAntiforwardWarnings(group, user) {
  const settings = getGroupSettings(group);
  if (!settings.antiforwardWarnings) return false;

  settings.antiforwardWarnings[user] = 0;
  return updateGroupSettings(group, settings);
}

function saveSession(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;

    const session = read(FILES.session);
    session.creds = fs.readFileSync(filePath).toString("base64");
    session.savedAt = Date.now();

    return write(FILES.session, session);
  } catch (error) {
    console.error("[SESSION-DB] saveSession error:", error.message);
    return false;
  }
}

function getSession() {
  return read(FILES.session).creds || null;
}

function clearSession() {
  return write(FILES.session, {});
}

function loadSettings() {
  const settings = getAllBotSettings();

  return {
    enabled: settings.autoStatusView || false,
    react: settings.autoStatusReact || false,
    emoji: settings.autoStatusEmoji || "💚",
    emojiPool: settings.autoStatusEmojiPool || [],
    randomEmoji: settings.autoStatusRandomEmoji || false
  };
}

function saveSettings(data) {
  return updateBotSettings({
    autoStatusView: !!data.enabled,
    autoStatusReact: !!data.react,
    autoStatusEmoji: data.emoji || "",
    autoStatusEmojiPool: data.emojiPool || [],
    autoStatusRandomEmoji: !!data.randomEmoji
  });
}

function cleanEmoji(value) {
  return String(value).replace(
    /[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}\u200D\u200B\uFEFF]/gu,
    ""
  ).trim();
}

function pickEmoji(settings) {
  if (settings.randomEmoji && settings.emojiPool?.length) {
    return settings.emojiPool[
      Math.floor(Math.random() * settings.emojiPool.length)
    ];
  }

  return settings.emoji;
}

module.exports = {
  getGroupSettings,
  updateGroupSettings,
  getUser,
  updateUser,
  getWarnings,
  addWarning,
  removeWarning,
  clearWarnings,
  getModerators,
  addModerator,
  removeModerator,
  isModerator,
  isOwner,
  getBadWords,
  addBadWord,
  removeBadWord,
  muteUser,
  unmuteUser,
  isUserMuted,
  getMutedUsers,
  getBotMode,
  setBotMode,
  VALID_BOT_MODES,
  getBotSetting,
  setBotSetting,
  getAllBotSettings,
  updateBotSettings,
  BOT_SETTINGS_DEFAULTS,
  getAntiforwardSettings,
  updateAntiforwardSettings,
  addAntiforwardWarning,
  getAntiforwardWarningCount,
  clearAntiforwardWarning,
  clearAllAntiforwardWarnings,
  saveSession,
  getSession,
  clearSession,
  loadSettings,
  saveSettings,
  cleanEmoji,
  pickEmoji
};
