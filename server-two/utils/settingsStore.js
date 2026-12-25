const fs = require("fs");
const path = require("path");

const DATA_PATH = path.join(require("./paths").ROOT, "data", "settings.json");
const USE_DB = !!process.env.DATABASE_URL;

let db = null;
if (USE_DB) {
  db = require("./db");
}

function loadFromDisk() {
  try {
    if (!fs.existsSync(DATA_PATH)) return {};
    return JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  } catch {
    return {};
  }
}

function saveToDisk(currentState) {
  try {
    _stamp = "writing";
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(currentState, null, 2));
    _stamp = stamp();
  } catch (err) {
    console.error("[settingsStore] Failed to save to disk:", err.message);
  }
}

let state = USE_DB ? {} : loadFromDisk();
// The website (Server 1 panel) can edit data/settings.json for this number while the bot runs.
// Watch the file stamp so the next get() always sees the newest settings.
let _stamp = null;
function stamp() {
  try { const st = fs.statSync(DATA_PATH); return st.mtimeMs + ":" + st.size; } catch { return "none"; }
}
_stamp = stamp();
function fresh() {
  if (USE_DB) return;
  const s2 = stamp();
  if (s2 !== _stamp) { _stamp = s2; const d = loadFromDisk(); for (const k of Object.keys(state)) delete state[k]; Object.assign(state, d); }
}

const ready = USE_DB
  ? db
      .query(
        `
        CREATE TABLE IF NOT EXISTS bot_settings (
            key   TEXT NOT NULL PRIMARY KEY,
            value JSONB NOT NULL
        );
      `,
      )
      .then(async () => {
        const { rows } = await db.query("SELECT key, value FROM bot_settings");
        for (const row of rows) state[row.key] = row.value;
        console.log("✅ settingsStore: loaded settings from PostgreSQL");
      })
      .catch((err) => {
        console.error(
          "[settingsStore] Failed to load from PostgreSQL, falling back to disk cache:",
          err.message,
        );
        state = loadFromDisk();
      })
  : Promise.resolve();

function get(key, fallback = undefined) {
  fresh();
  return key in state ? state[key] : fallback;
}

function set(key, value) {
  state[key] = value;

  if (USE_DB) {
    db.query(
      `INSERT INTO bot_settings (key, value)
             VALUES ($1, $2)
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, JSON.stringify(value)],
    ).catch((err) => {
      console.error(
        "[settingsStore] Failed to persist to PostgreSQL:",
        err.message,
      );
    });
  } else {
    saveToDisk(state);
  }
}

function getAll() {
  fresh();
  return { ...state };
}

module.exports = { get, set, getAll, ready };
