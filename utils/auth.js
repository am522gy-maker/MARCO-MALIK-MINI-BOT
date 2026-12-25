const config = require("../config/config");

// Normalize WhatsApp IDs without destroying LIDs.
const clean = (jid) => String(jid || "")
    .split("@")[0]
    .split(":")[0]
    .trim();

const cleanPhone = (value) => String(value || "")
    .replace(/[^0-9]/g, "");

function isDev(sender) {
    const user = cleanPhone(sender);
    if (!user) return false;

    // config.OWNER_NUMBER is an array (supports multiple developer
    // numbers); this still handles the rare case it's a single string.
    const owners = Array.isArray(config.OWNER_NUMBER)
        ? config.OWNER_NUMBER
        : [config.OWNER_NUMBER];

    return owners.some((owner) => {
        const cleaned = cleanPhone(owner);
        return !!cleaned && cleaned === user;
    });
}

// The person who paired this session, or messages typed from the bot's own account.
function isSessionOwner(sender, extra) {
    if (extra && extra.fromMe) return true;

    if (!sender || !extra || !extra.sessionOwner) return false;

    return clean(sender) === clean(extra.sessionOwner);
}

function isOwner(sender, extra) {
    return isDev(sender) || isSessionOwner(sender, extra);
}

// Match participant phone IDs, JIDs, LIDs and phone numbers.
function sameUser(participant, target) {
    if (!participant || !target) return false;

    const targetClean = clean(target);

    return [
        participant.id,
        participant.jid,
        participant.lid,
        participant.phoneNumber
    ]
        .filter(Boolean)
        .some((x) => clean(x) === targetClean);
}

async function isAdmin(sock, from, sender) {
    try {
        const meta = await sock.groupMetadata(from);
        const target = clean(sender);

        const p = meta.participants.find((x) => sameUser(x, target));

        return p?.admin === "admin" || p?.admin === "superadmin";
    } catch (e) {
        return false;
    }
}

async function isBotAdmin(sock, from) {
    try {
        const meta = await sock.groupMetadata(from);

        const ids = [
            sock.user?.id,
            sock.user?.lid
        ].filter(Boolean).map(clean);

        const p = meta.participants.find((x) =>
            ids.some((id) => sameUser(x, id))
        );

        return p?.admin === "admin" || p?.admin === "superadmin";
    } catch (e) {
        return false;
    }
}

module.exports = {
    isDev,
    isSessionOwner,
    isOwner,
    isAdmin,
    isBotAdmin
};
