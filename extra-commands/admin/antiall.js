
const fs = require("fs");
const path = require("path");
const database = require("../../database");

const DATA_DIR = path.join(__dirname, "../../data");

const ANTIBOT_PATH = path.join(DATA_DIR, "antibot.json");
const ANTIDEL_PATH = path.join(DATA_DIR, "antidelete.json");
const ANTIEDIT_PATH = path.join(DATA_DIR, "antiedit.json");

function loadJson(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, "{}");
    }

    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    console.error("[AntiAll] Read error:", error.message);
    return {};
  }
}

function saveJson(filePath, data) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    return true;
  } catch (error) {
    console.error("[AntiAll] Save error:", error.message);
    return false;
  }
}

const DB_FEATURES = [
  { key: "antilink", label: "🔗 Anti-Link" },
  { key: "antiSpam", label: "🛡️ Anti-Spam" },
  { key: "antiimage", label: "🖼️ Anti-Image" },
  { key: "antiaudio", label: "🔇 Anti-Audio" },
  { key: "antisticker", label: "🎭 Anti-Sticker" },
  { key: "antitag", label: "📛 Anti-Tag" },
  { key: "antigroupmention", label: "📌 Anti-Group Mention" },
  { key: "antigroupstatus", label: "🛡️ Anti-Group Status" },
  { key: "antidemote", label: "⬇️ Anti-Demote" },
  { key: "antipromote", label: "⬆️ Anti-Promote" },
  { key: "antiviewonce", label: "👁️ Anti-View-Once" }
];

module.exports = {
  name: "antiall",
  aliases: ["allanti", "antialll"],
  category: "admin",
  description: "Enable or disable all anti-* group protection features",
  usage: ".antiall on/off",
  groupOnly: true,
  adminOnly: true,
  botAdminNeeded: true,

  async execute(sock, msg, args, extra) {
    const from = extra.from;
    const reply = extra.reply;
    const sub = (args[0] || "").toLowerCase();

    if (!sub) {
      const settings = database.getGroupSettings(from);
      const botCfg = loadJson(ANTIBOT_PATH);
      const delCfg = loadJson(ANTIDEL_PATH);
      const editCfg = loadJson(ANTIEDIT_PATH);

      const icon = value => value ? "✅" : "❌";

      const lines = DB_FEATURES.map(feature =>
        `  ${icon(settings[feature.key])} ${feature.label}`
      );

      lines.push(`  ${icon(botCfg[from]?.enabled)} 🤖 Anti-Bot`);
      lines.push(
        `  ${icon(delCfg["_global"]?.mode && delCfg["_global"].mode !== "off")} 🗑️ Anti-Delete`
      );
      lines.push(
        `  ${icon(editCfg[from]?.mode && editCfg[from].mode !== "off")} ✏️ Anti-Edit`
      );

      return reply(
        `🛡️ *AntiAll — Group Protection Status*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        lines.join("\n") +
        `\n━━━━━━━━━━━━━━━━━━━━\n` +
        `*Commands:*\n` +
        `  .antiall on — enable all\n` +
        `  .antiall off — disable all`
      );
    }

    if (sub === "on") {
      const update = {};

      DB_FEATURES.forEach(feature => {
        update[feature.key] = true;
      });

      database.updateGroupSettings(from, update);

      const botCfg = loadJson(ANTIBOT_PATH);
      botCfg[from] = {
        ...(botCfg[from] || {}),
        enabled: true
      };
      saveJson(ANTIBOT_PATH, botCfg);

      const delCfg = loadJson(ANTIDEL_PATH);
      delCfg["_global"] = { mode: "chat" };
      saveJson(ANTIDEL_PATH, delCfg);

      const editCfg = loadJson(ANTIEDIT_PATH);
      editCfg[from] = {
        ...(editCfg[from] || {}),
        mode: "chat"
      };
      saveJson(ANTIEDIT_PATH, editCfg);

      return reply(
        `✅ *AntiAll — All Protections ENABLED*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        DB_FEATURES.map(feature => `  ✅ ${feature.label}`).join("\n") +
        `\n  ✅ 🤖 Anti-Bot\n` +
        `  ✅ 🗑️ Anti-Delete (chat mode)\n` +
        `  ✅ ✏️ Anti-Edit (chat mode)\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `_All group protections are now active with default settings._`
      );
    }

    if (sub === "off") {
      const update = {};

      DB_FEATURES.forEach(feature => {
        update[feature.key] = false;
      });

      database.updateGroupSettings(from, update);

      const botCfg = loadJson(ANTIBOT_PATH);
      botCfg[from] = {
        ...(botCfg[from] || {}),
        enabled: false
      };
      saveJson(ANTIBOT_PATH, botCfg);

      const delCfg = loadJson(ANTIDEL_PATH);
      delete delCfg["_global"];
      saveJson(ANTIDEL_PATH, delCfg);

      const editCfg = loadJson(ANTIEDIT_PATH);
      editCfg[from] = {
        ...(editCfg[from] || {}),
        mode: "off"
      };
      saveJson(ANTIEDIT_PATH, editCfg);

      return reply(
        `❌ *AntiAll — All Protections DISABLED*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        DB_FEATURES.map(feature => `  ❌ ${feature.label}`).join("\n") +
        `\n  ❌ 🤖 Anti-Bot\n` +
        `  ❌ 🗑️ Anti-Delete\n` +
        `  ❌ ✏️ Anti-Edit\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `_All group protections have been turned off._`
      );
    }

    return reply("⚠️ Usage: .antiall on | off\nNo argument shows current status.");
  }
};
