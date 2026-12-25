"use strict";

const fs = require("fs");
const path = require("path");

const config = require("../config/config");
const settingsStore = require("../utils/settingsStore");
const { isOwner } = require("../utils/auth");
const {
    sendMenuWithButtons,
    sendButtonCard,
    selectButtons,
    quickReply,
    urlButton,
    attachMenuButtons,
    verifiedQuote,
    PING_ID,
    CMD_PREFIX,
    MENU_PREFIX
} = require("../utils/menuButtons");
const sessionContext = require("../utils/sessionContext");

const {
    formatUptime,
    getRAMUsage,
    getSpeed,
    readImage
} = require("../utils/helpers");

const FOOTER = "> Powered by ⚜️3X LEGENDS⚜️";

// Invisible padding that makes WhatsApp fold the command list under "Read more".
// If the fold appears too early or too late on your phone, set MENU_PAD on Render
// to a bigger or smaller number (default 1400).
const READ_MORE = "\u200B".repeat(Number(process.env.MENU_PAD) || 1400);

const DEFAULT_STYLE = "1";
const VALID_STYLES = ["1", "2", "3", "4"];

// Plain letters on purpose: fancy symbols make that line taller and leave gaps.
// Change the name here, or set OWNER_DISPLAY_NAME in your Heroku config vars.
const DISPLAY_OWNER = process.env.OWNER_DISPLAY_NAME || "Marco Malik";

const HIDDEN = new Set([
    "hneko",
    "hwaifu",
    "milf",
    "loli",
    "shota"
]);

// SPX (proxy, baileys, bancheck) comes first, then the original categories.
const SECTIONS = [
    ["SPX", "🐙", "🐙SPX🐙"],
    ["MAIN", "🏠", "MAIN"],
    ["DOWNLOADER", "📥", "DOWNLOADER"],
    ["AI", "🤖", "AI"],
    ["GROUP", "👥", "GROUP"],
    ["PROTECTION", "🛡️", "PROTECTION"],
    ["OWNER", "👑", "OWNER"],
    ["TOOLS", "🛠️", "TOOLS"],
    ["CONVERT", "🔄", "CONVERTER"],
    ["TEXTMAKER", "🎨", "LOGO & TEXT"],
    ["ANIME", "🌸", "ANIME"],
    ["REACTIONS", "💞", "REACTIONS"],
    ["FUN", "🎭", "FUN"],
    ["MOVIES", "🎬", "MOVIES"],
    ["SPORTS", "⚽", "SPORTS"],
    ["RELIGION", "📖", "RELIGION"],
    ["OTHER", "📦", "OTHER"]
];

const SECTION_ICON = Object.fromEntries(
    SECTIONS.map(section => [section[0], section[1]])
);

const SECTION_TITLE = Object.fromEntries(
    SECTIONS.map(section => [section[0], section[2]])
);

const ROOT_FILE_SECTION = {
    admin: "OWNER",
    ai: "AI",
    anime: "REACTIONS",
    baileys: "SPX",
    bancheck: "SPX",
    converter: "CONVERT",
    core: "MAIN",
    fun: "FUN",
    general: "TOOLS",
    group: "GROUP",
    media: "DOWNLOADER",
    menu: "MAIN",
    mode: "OWNER",
    repo: "MAIN",
    tools: "TOOLS",
    vv: "OWNER"
};

const EXTRA_DIR_SECTION = {
    admin: "GROUP",
    ai: "AI",
    anime: "ANIME",
    convert: "CONVERT",
    ephoto360: "TEXTMAKER",
    fun: "FUN",
    general: "TOOLS",
    media: "DOWNLOADER",
    movies: "MOVIES",
    owner: "OWNER",
    reaction: "REACTIONS",
    religeon: "RELIGION",
    religion: "RELIGION",
    sports: "SPORTS",
    textmaker: "TEXTMAKER",
    tools: "TOOLS",
    utility: "TOOLS"
};

const NAME_SECTION = {
    // SPX category
    proxy: "SPX",

    baileys: "SPX",
    baileysinfo: "SPX",
    libraryinfo: "SPX",

    bancheck: "SPX",
    checkban: "SPX",
    whatsappban: "SPX",

    // Main
    owner: "MAIN",
    alive: "MAIN",
    ping: "MAIN",
    uptime: "MAIN",
    time: "MAIN",
    botinfo: "MAIN",
    botstatus: "MAIN",
    list: "MAIN",
    pair: "MAIN",

    // Group
    groupstats: "GROUP",
    myactivity: "GROUP",
    groupinfo: "GROUP",

    // Owner
    getsettings: "OWNER",
    delpp: "OWNER",
    setprofile: "OWNER",
    antibug: "OWNER",

    // Downloader
    lyrics: "DOWNLOADER",
    mediafire: "DOWNLOADER",
    gitclone: "DOWNLOADER",

    // AI
    chatbot: "AI",
    llama: "AI",

    // Anime
    waifu: "ANIME",
    neko: "ANIME",
    shinobu: "ANIME",
    megumin: "ANIME",
    awoo: "ANIME",

    // Group administration
    promote: "GROUP",
    demote: "GROUP",
    kick: "GROUP",

    // Tools
    getpp: "TOOLS"
};

const PROTECTION_NAMES = new Set([
    "antilink",
    "antispam",
    "antitag",
    "antiviewonce",
    "antisticker",
    "antigif",
    "antiimage",
    "antiaudio",
    "anticontact",
    "antibadword"
]);

let sourceMap = null;

function walk(dir) {
    if (!fs.existsSync(dir)) return [];

    let files = [];

    for (const item of fs.readdirSync(dir, {
        withFileTypes: true
    }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(dir, item.name);

        if (item.isDirectory()) {
            files = files.concat(walk(full));
        } else if (
            item.isFile() &&
            item.name.endsWith(".js") &&
            !item.name.startsWith("_")
        ) {
            files.push(full);
        }
    }

    return files;
}

function readModule(file) {
    try {
        const exported = require(file);
        return Array.isArray(exported) ? exported : [exported];
    } catch {
        return [];
    }
}

function buildSourceMap() {
    const map = new Map();
    const extraDir = path.join(__dirname, "..", "extra-commands");

    for (const file of walk(__dirname)) {
        const base = path.basename(file, ".js");

        for (const command of readModule(file)) {
            const name = String(command?.name || "").toLowerCase();

            if (name && !map.has(name)) {
                map.set(name, {
                    type: "root",
                    place: base
                });
            }
        }
    }

    for (const file of walk(extraDir)) {
        const folder = path.relative(extraDir, file).split(path.sep)[0];

        for (const command of readModule(file)) {
            const name = String(command?.name || "").toLowerCase();

            if (name && !map.has(name)) {
                map.set(name, {
                    type: "extra",
                    place: folder
                });
            }
        }
    }

    return map;
}

function sectionOf(command) {
    const name = String(command.name || "").toLowerCase();

    if (
        PROTECTION_NAMES.has(name) ||
        (name.startsWith("anti") && !NAME_SECTION[name])
    ) {
        return "PROTECTION";
    }

    if (NAME_SECTION[name]) return NAME_SECTION[name];

    if (!sourceMap) sourceMap = buildSourceMap();

    const source = sourceMap.get(name);

    if (source) {
        const table = source.type === "root"
            ? ROOT_FILE_SECTION
            : EXTRA_DIR_SECTION;

        if (table[source.place]) {
            return table[source.place];
        }
    }

    return "OTHER";
}

function groupCommands(registry) {
    const groups = new Map();
    const seen = new Set();

    const commands = registry?.values
        ? [...new Set(registry.values())]
        : [];

    for (const command of commands) {
        const name = String(command?.name || "").toLowerCase();

        if (
            !name ||
            command.hidden ||
            HIDDEN.has(name) ||
            seen.has(name)
        ) {
            continue;
        }

        seen.add(name);

        const section = sectionOf(command);

        if (!groups.has(section)) {
            groups.set(section, []);
        }

        groups.get(section).push(name);
    }

    for (const names of groups.values()) {
        names.sort();
    }

    return {
        groups,
        order: SECTIONS
            .map(section => section[0])
            .filter(key => groups.has(key))
    };
}

function sectionBlock(section, names) {
    const title = SECTION_TITLE[section] || section;

    return [
        `┌──❒◈ ${title} ◈`,
        ...names.map(name => `│◈${name}`),
        "└❒"
    ].join("\n");
}

function platformName() {
    if (process.env.DYNO) return "☁️ Heroku";
    if (process.env.RENDER) return "⚡ Render";
    if (process.env.RAILWAY_ENVIRONMENT) return "🚆 Railway";
    if (process.env.KOYEB_APP_NAME) return "🌐 Koyeb";

    return process.platform === "linux"
        ? "🐧 Linux"
        : process.platform;
}

async function speedMs(msg) {
    const timestamp = msg?.messageTimestamp;

    const seconds =
        timestamp &&
        typeof timestamp === "object" &&
        typeof timestamp.toNumber === "function"
            ? timestamp.toNumber()
            : Number(timestamp);

    const elapsed = Date.now() - seconds * 1000;

    if (
        Number.isFinite(elapsed) &&
        elapsed >= 0 &&
        elapsed < 60000
    ) {
        return Math.round(elapsed);
    }

    return parseInt(await getSpeed(), 10) || 0;
}

function getSessionKey(extra, suffix) {
    const session = String(extra?.sessionOwner || "")
        .replace(/\D/g, "");

    return `${session}_${suffix}`;
}

function getStyle(extra) {
    const saved = String(
        settingsStore.get(
            getSessionKey(extra, "menuStyle"),
            DEFAULT_STYLE
        )
    );

    return VALID_STYLES.includes(saved)
        ? saved
        : DEFAULT_STYLE;
}

function findSection(value, order) {
    const wanted = value.toUpperCase();

    return (
        order.find(key => key === wanted) ||
        order.find(key =>
            (SECTION_TITLE[key] || "")
                .toUpperCase()
                .replace(/[^A-Z]/g, "") ===
            wanted.replace(/[^A-Z]/g, "")
        ) ||
        order.find(key => key.startsWith(wanted)) ||
        null
    );
}

// Always the number this menu is being sent for (never another user's).
function currentPhoneOf() {
    return sessionContext.currentPhone();
}

function cleanBotName(phone) {
    phone = phone || currentPhoneOf();
    const custom = phone ? settingsStore.get(`${phone}_botName`, "") : "";
    return String(custom || config.BOT_NAME || "3X LEGENDS")
        .replace(/[🔱⚜️]/gu, "")
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim() || "3X LEGENDS";
}

const SMALL_CAPS = {
    a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ",
    j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ",
    s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ"
};

const sc = word => String(word).toLowerCase().replace(/[a-z]/g, c => SMALL_CAPS[c]);

function modeLabel(mode) {
    return {
        public: "🌐 Public",
        private: "🔒 Private",
        group: "👥 Group Only",
        pm: "🔒 Private"
    }[String(mode || "").toLowerCase()] || "🌐 Public";
}

function styleHelp(prefix, current) {
    return [
        "╭━━〔 🎨 *MENU STYLE* 〕━━⬣",
        `┃ Current style: *${current}*`,
        "┃",
        "┃ *1* — Image + Read more + PAIRING SITE / PING buttons",
        "┃ *2* — ALL BUTTONS: every command is a button (categories + full list)",
        "┃ *3* — Neon card: big picture preview + stylish fonts + Read more",
        "┃ *4* — Royal grid: picture + commands in neat columns",
        "┃",
        `┃ Use *${prefix}menustyle 1* … *${prefix}menustyle 4*`,
        "╰━━━━━━━━━━━━━━━━━━⬣"
    ].join("\n");
}

function makeHeader({ prefix, mode, speed, ram, total }) {
    const CURRENT_PHONE = currentPhoneOf();
    const filled = Math.min(
        10,
        Math.max(0, Math.round((Number(ram.percent) || 0) / 10))
    );

    const bar = "█".repeat(filled) + "░".repeat(10 - filled);

    const row = (label, value) => `│ *${sc(label)}:* ${value}`;

    return [
        `┌──❒◈ ${cleanBotName()} ◈`,
        row("prefix", `[ ${prefix} ]`),
        row("owner", (CURRENT_PHONE && settingsStore.get(`${CURRENT_PHONE}_ownerName`, "")) || DISPLAY_OWNER),
        ...((CURRENT_PHONE && settingsStore.get(`${CURRENT_PHONE}_age`, "")) ? [row("age", settingsStore.get(`${CURRENT_PHONE}_age`, ""))] : []),
        row("mode", modeLabel(mode)),
        row("platform", platformName()),
        row("speed", `${speed} ms`),
        row("uptime", formatUptime()),
        row("version", `v${config.VERSION || "2.1.0"}`),
        row("usage", `${ram.used} MB of ${ram.total} MB`),
        row("ram", `[${bar}] ${ram.percent || 0}%`),
        row("commands", total),
        "└❒"
    ].join("\n");
}

// Uses the picture set with .setmenuimage if there is one, else assets/menu.jpg.
function getMenuImage(phone) {
    try {
        if (phone) {
            const up = require("path").join(require("../panel/paths").DATA_DIR, "userimg", `${phone}.jpg`);
            if (require("fs").existsSync(up)) return require("fs").readFileSync(up);
        }
    } catch { /* default image */ }
    try {
        const db = require("../database");

        if (db.getBotSetting("menuImageCustom")) {
            const data = db.getBotSetting("menuImageData");

            if (data) return Buffer.from(String(data), "base64");
        }
    } catch {
        // fall back to the default picture
    }

    return readImage(config.MENU_IMAGE);
}


/* v3.2 menu designs */

const BOLD_SANS = (() => {
    const map = {};
    const A = 0x1D5D4, a = 0x1D5EE, zero = 0x1D7EC;
    for (let i = 0; i < 26; i++) {
        map[String.fromCharCode(65 + i)] = String.fromCodePoint(A + i);
        map[String.fromCharCode(97 + i)] = String.fromCodePoint(a + i);
    }
    for (let i = 0; i < 10; i++) map[String(i)] = String.fromCodePoint(zero + i);
    return map;
})();
const boldSans = text => String(text).replace(/[A-Za-z0-9]/g, c => BOLD_SANS[c] || c);

function sectionTitlePlain(section) {
    return String(SECTION_TITLE[section] || section).replace(/[^\p{L}\p{N}& ]/gu, "").trim() || section;
}

// STYLE 3 block: neon frame, bold titles, small-caps commands
function neonBlock(section, names, prefix) {
    const icon = SECTION_ICON[section] || "✦";
    return [
        `╭─────『 ${icon} ${boldSans(sectionTitlePlain(section))} ${icon} 』`,
        ...names.map(name => `│ ➤ ${prefix}${sc(name)}`),
        `╰─────────────────⟡`
    ].join("\n");
}

// STYLE 4 block: three neat columns inside a code box
function gridBlock(section, names, prefix) {
    const icon = SECTION_ICON[section] || "✦";
    const width = Math.min(14, Math.max(...names.map(n => n.length + prefix.length)) + 1);
    const rows = [];
    for (let i = 0; i < names.length; i += 3) {
        rows.push(names.slice(i, i + 3).map(n => `${prefix}${n}`.padEnd(width)).join(" ").trimEnd());
    }
    return [
        `◆━━━ ${icon} *${boldSans(sectionTitlePlain(section))}* (${names.length}) ━━━◆`,
        "```",
        ...rows,
        "```"
    ].join("\n");
}

function neonHeader(base) {
    return [
        `╔═══════════════════╗`,
        `   ⚜️ ${boldSans(cleanBotName())} ⚜️`,
        `╚═══════════════════╝`,
        base
    ].join("\n");
}

// STYLE 2: every command is a button.
async function sendAllButtonsMenu(sock, from, card, { image, header, groups, order, prefix, total }) {
    const categoryButton = {
        name: "single_select",
        buttonParamsJson: JSON.stringify({
            title: "📂 MENU CATEGORIES",
            sections: [{
                title: `${total} commands`,
                rows: order.map(section => ({
                    id: `${MENU_PREFIX}${section.toLowerCase()}`,
                    title: `${SECTION_ICON[section] || "✦"} ${sectionTitlePlain(section)}`.slice(0, 24),
                    description: `${groups.get(section).length} commands`
                }))
            }]
        })
    };

    const buttons = [
        categoryButton,
        quickReply("📜 ALL COMMANDS", `${MENU_PREFIX}all`),
        quickReply("📍 PING", PING_ID),
        quickReply("⚡ ALIVE", `${CMD_PREFIX}alive`),
        quickReply("👑 OWNER", `${CMD_PREFIX}owner`),
        ...(config.SITE_URL ? [urlButton("🔐 PAIRING SITE", config.SITE_URL)] : []),
        ...(config.CHANNEL_URL ? [urlButton("📢 OUR CHANNEL", config.CHANNEL_URL)] : [])
    ];

    await sendButtonCard(sock, from, card, {
        image,
        body: [header, "", `👇 *Tap ${boldSans("ALL COMMANDS")} or a category below.*`, "_Every command is one tap away._"].join("\n"),
        footer: "Powered by ⚜️3X LEGENDS⚜️",
        buttons
    });
}

// STYLE 2 section card (opened from the CATEGORIES button).
// WhatsApp shows "your version doesn't support it" when a button list is too
// big, so a card never carries more than PAGE_ROWS commands; the rest are on
// the next page (NEXT / BACK buttons).
const PAGE_ROWS = 30;

function pageCount(names) {
    return Math.max(1, Math.ceil(names.length / PAGE_ROWS));
}

function pageOf(names, page) {
    const pages = pageCount(names);
    const current = Math.min(pages, Math.max(1, Number(page) || 1));
    return { current, pages, names: names.slice((current - 1) * PAGE_ROWS, current * PAGE_ROWS) };
}

async function sendSectionButtons(sock, from, msg, section, names, prefix, page) {
    const { current, pages, names: shown } = pageOf(names, page);
    const label = sectionTitlePlain(section);
    const listSections = [];
    for (let i = 0; i < shown.length; i += 10) {
        listSections.push({
            title: `${label} ${(current - 1) * PAGE_ROWS + i + 1}-${(current - 1) * PAGE_ROWS + Math.min(i + 10, shown.length)}`.slice(0, 24),
            rows: shown.slice(i, i + 10).map(name => ({ id: `${CMD_PREFIX}${name}`, title: `${prefix}${name}`.slice(0, 24) }))
        });
    }
    const key = section.toLowerCase();
    await sendButtonCard(sock, from, msg, {
        body: [
            `╭━━〔 ${SECTION_ICON[section] || "✦"} *${boldSans(label)}* 〕━━⬣`,
            `┃ ${names.length} commands — tap one below`,
            ...(pages > 1 ? [`┃ Page ${current} of ${pages}`] : []),
            `╰━━━━━━━━━━━━━━━━⬣`
        ].join("\n"),
        footer: "Powered by ⚜️3X LEGENDS⚜️",
        buttons: [
            ...selectButtons(`${SECTION_ICON[section] || "✦"} ${label}`.slice(0, 20), listSections, PAGE_ROWS),
            ...(current < pages ? [quickReply("▶️ NEXT PAGE", `${MENU_PREFIX}${key}:${current + 1}`)] : []),
            ...(current > 1 ? [quickReply("◀️ BACK PAGE", `${MENU_PREFIX}${key}:${current - 1}`)] : []),
            quickReply("🔙 MAIN MENU", `${CMD_PREFIX}menu`)
        ]
    });
}

const menuCommand = {
    name: "menu",

    aliases: [
        "help",
        "cmds",
        "commands",
        "allmenu"
    ],

    async execute(sock, from, args, msg, extra = {}) {
        const prefix = extra.prefix || config.PREFIX || ".";
        const { groups, order } = groupCommands(extra.commands);

        // Makes the PING button on the menu work.
        attachMenuButtons(sock);

        const total = [...groups.values()].reduce(
            (count, names) => count + names.length,
            0
        );

        const first = String(args[0] || "")
            .trim()
            .toLowerCase();

        // .menu list
        if (first === "list") {
            const lines = order.map(section =>
                `┃ ${SECTION_ICON[section]} ${prefix}menu ${section.toLowerCase()} ➜ ${groups.get(section).length}`
            );

            return sock.sendMessage(from, {
                text: [
                    "╭━━〔 📚 *MENU SECTIONS* 〕━━⬣",
                    ...lines,
                    "╰━━━━━━━━━━━━━━⬣",
                    "",
                    FOOTER
                ].join("\n")
            }, { quoted: msg });
        }

        // .menu all — the whole list as plain text (always readable, no buttons).
        if (first === "all") {
            const text = [
                order.map(section => sectionBlock(section, groups.get(section))).join("\n\n"),
                "",
                FOOTER
            ].join("\n");
            return sock.sendMessage(from, { text }, { quoted: msg });
        }

        // .menu <section>
        if (first) {
            const section = findSection(first, order);

            if (!section) {
                return sock.sendMessage(from, {
                    text: [
                        `❌ No section called *${first}*.`,
                        `Type *${prefix}menu list* to see available sections.`,
                        "",
                        FOOTER
                    ].join("\n")
                }, { quoted: msg });
            }

            if (getStyle(extra) === "2" && !String(from).endsWith("@newsletter")) {
                try {
                    return await sendSectionButtons(sock, from, msg, section, groups.get(section), prefix, args[1]);
                } catch (error) {
                    console.error("[3X] Section buttons failed:", error.message);
                }
            }

            return sock.sendMessage(from, {
                text: [
                    sectionBlock(section, groups.get(section)),
                    "",
                    FOOTER
                ].join("\n")
            }, { quoted: msg });
        }

        // Full menu.
        const sessionOwner = String(extra.sessionOwner || "")
            .replace(/\D/g, "");

        const mode = String(
            settingsStore.get(
                `${sessionOwner}_mode`,
                config.MODE || "PUBLIC"
            )
        ).toLowerCase();

        const header = makeHeader({
            prefix,
            mode,
            speed: await speedMs(msg),
            ram: getRAMUsage(),
            total
        });

        const list = order
            .map(section => sectionBlock(section, groups.get(section)))
            .join("\n\n");

        const style = getStyle(extra);

        // The "WhatsApp Business ✓ / Contact" bubble shown above styles 1-3.
        const phone = String(sock.user?.id || "").split(":")[0].split("@")[0];
        const card = verifiedQuote(cleanBotName(), phone);

        const image = getMenuImage(currentPhoneOf() || sessionOwner);

        // WhatsApp channels: no buttons and no quotes are allowed there.
        if (String(from).endsWith("@newsletter")) {
            const text = [header, READ_MORE, list, "", FOOTER].join("\n");
            if (image) {
                try { return await sock.sendMessage(from, { image, caption: text }); } catch (e) { console.error("[3X] Channel menu image failed:", e.message); }
            }
            return sock.sendMessage(from, { text });
        }

        // STYLE 4: royal grid — picture + commands in neat columns.
        if (style === "4") {
            const grid = order.map(section => gridBlock(section, groups.get(section), prefix)).join("\n\n");
            const text = [neonHeader(header), READ_MORE, grid, "", FOOTER].join("\n");
            if (image) {
                try { return await sock.sendMessage(from, { image, caption: text }, { quoted: card }); } catch (e) { console.error("[3X] Style 4 image failed:", e.message); }
            }
            return sock.sendMessage(from, { text }, { quoted: card });
        }

        // STYLE 3: neon card — big picture preview on top, stylish fonts.
        if (style === "3") {
            const neon = order.map(section => neonBlock(section, groups.get(section), prefix)).join("\n\n");
            const text = [neonHeader(header), READ_MORE, neon, "", FOOTER].join("\n");
            let thumbnail;
            try { thumbnail = image ? await require("sharp")(image).resize(300, 300, { fit: "cover" }).jpeg({ quality: 70 }).toBuffer() : undefined; } catch { thumbnail = undefined; }
            try {
                return await sock.sendMessage(from, {
                    text,
                    contextInfo: {
                        externalAdReply: {
                            title: `⚜️ ${cleanBotName()} ⚜️`,
                            body: `${total} commands • ${modeLabel(mode)}`,
                            mediaType: 1,
                            renderLargerThumbnail: true,
                            showAdAttribution: false,
                            ...(thumbnail ? { thumbnail } : {}),
                            ...(config.SITE_URL || config.CHANNEL_URL ? { sourceUrl: config.SITE_URL || config.CHANNEL_URL } : {})
                        }
                    }
                }, { quoted: card });
            } catch (e) {
                console.error("[3X] Style 3 card failed:", e.message);
                return sock.sendMessage(from, { text }, { quoted: card });
            }
        }

        // Styles 1-2: stats box first, commands folded under "Read more".
        const body = [header, READ_MORE, list].join("\n");
        const caption = `${body}\n\n${FOOTER}`;

        if (!image) {
            return sock.sendMessage(from, { text: caption }, { quoted: card });
        }

        // STYLE 2: ALL BUTTONS.
        if (style === "2") {
            try {
                await sendAllButtonsMenu(sock, from, card, { image, header, groups, order, prefix, total });
                return;
            } catch (error) {
                console.error("[3X] All-buttons menu failed, sending picture menu instead:", error.message);
            }
        }

        // STYLE 1: image + Read more + PAIRING SITE and PING buttons.
        if (style === "1") {
            try {
                await sendMenuWithButtons(sock, from, card, {
                    image,
                    body,
                    footer: "Powered by ⚜️3X LEGENDS⚜️",
                    pairUrl: config.SITE_URL
                });

                return;
            } catch (error) {
                console.error(
                    "[3X] Menu buttons failed, sending style 2 instead:",
                    error.message
                );
            }
        }

        // Fallback: image + Read more, no buttons.
        try {
            return await sock.sendMessage(from, {
                image,
                caption
            }, { quoted: card });
        } catch (error) {
            console.error(
                "[3X] Menu image send failed:",
                error.message
            );

            return sock.sendMessage(from, { text: caption }, { quoted: card });
        }
    }
};

const menuStyleCommand = {
    name: "menustyle",
    aliases: ["setmenu", "menuset"],

    async execute(sock, from, args, msg, extra = {}) {
        const prefix = extra.prefix || config.PREFIX || ".";
        const requested = String(args[0] || "").trim();

        if (!requested) {
            return sock.sendMessage(from, {
                text: styleHelp(prefix, getStyle(extra))
            }, { quoted: msg });
        }

        if (!VALID_STYLES.includes(requested)) {
            return sock.sendMessage(from, {
                text: "❌ Choose a menu style from 1 to 4."
            }, { quoted: msg });
        }

        const sender =
            extra.sender ||
            msg?.key?.participant ||
            msg?.key?.remoteJid;

        if (!isOwner(sender, extra)) {
            return sock.sendMessage(from, {
                text: "❌ Owner only."
            }, { quoted: msg });
        }

        settingsStore.set(
            getSessionKey(extra, "menuStyle"),
            requested
        );

        return sock.sendMessage(from, {
            text: `✅ Menu style set to *${requested}*. Send *${prefix}menu* to see it.`
        }, { quoted: msg });
    }
};

// Optional personal menu song (uploaded from the user panel) sent right after the menu
const _menuExecute = menuCommand.execute;
menuCommand.execute = async function (sock, from, args, msg, extra = {}) {
    const result = await _menuExecute.call(this, sock, from, args, msg, extra);
    try {
        const phone = String(extra.sessionOwner || "").replace(/\D/g, "");
        if (phone && settingsStore.get(`${phone}_menusong`, true)) {
            const fs = require("fs");
            const song = require("path").join(require("../panel/paths").DATA_DIR, "usersong", `${phone}.mp3`);
            if (fs.existsSync(song)) {
                await sock.sendMessage(from, { audio: fs.readFileSync(song), mimetype: "audio/mpeg", ptt: false }, { quoted: msg });
            }
        }
    } catch (error) {
        console.error("[3X] Menu song failed:", error.message);
    }
    return result;
};

module.exports = [menuCommand, menuStyleCommand];
module.exports.pageOf = pageOf;
module.exports.PAGE_ROWS = PAGE_ROWS;
