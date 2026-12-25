
"use strict";

const fs = require("fs");
const path = require("path");
const { jidDecode, jidEncode } = require("@whiskeysockets/baileys");

const SESSION_DIR =
    process.env.SESSION_DIR ||
    path.join(__dirname, "..", "session");

const lidMappingCache = new Map();

function getLidMappingValue(user, direction) {
    if (!user) return null;

    const cacheKey = `${direction}:${user}`;

    if (lidMappingCache.has(cacheKey)) {
        return lidMappingCache.get(cacheKey);
    }

    const suffix = direction === "pnToLid"
        ? ".json"
        : "_reverse.json";

    const filePath = path.join(
        SESSION_DIR,
        `lid-mapping-${user}${suffix}`
    );

    if (!fs.existsSync(filePath)) {
        lidMappingCache.set(cacheKey, null);
        return null;
    }

    try {
        const raw = fs.readFileSync(filePath, "utf8").trim();
        const value = raw ? JSON.parse(raw) : null;

        lidMappingCache.set(cacheKey, value || null);
        return value || null;
    } catch {
        lidMappingCache.set(cacheKey, null);
        return null;
    }
}

function normalizeJidWithLid(jid) {
    if (!jid) return jid;

    try {
        const decoded = jidDecode(jid);

        if (!decoded?.user) {
            return `${String(jid).split(":")[0].split("@")[0]}@s.whatsapp.net`;
        }

        let user = decoded.user;
        let server = decoded.server === "c.us"
            ? "s.whatsapp.net"
            : decoded.server;

        const pnUser = getLidMappingValue(user, "lidToPn");

        if (pnUser) {
            user = String(pnUser).split("@")[0].split(":")[0];

            if (server === "hosted.lid") {
                server = "hosted";
            } else {
                server = "s.whatsapp.net";
            }
        }

        if (server === "hosted") {
            return jidEncode(user, "hosted");
        }

        return jidEncode(user, "s.whatsapp.net");
    } catch {
        return jid;
    }
}

function buildComparableIds(jid) {
    if (!jid) return [];

    try {
        const decoded = jidDecode(jid);

        if (!decoded?.user) {
            return [normalizeJidWithLid(jid)].filter(Boolean);
        }

        const variants = new Set();

        const server = decoded.server === "c.us"
            ? "s.whatsapp.net"
            : decoded.server;

        variants.add(jidEncode(decoded.user, server));

        const isPnServer =
            server === "s.whatsapp.net" ||
            server === "hosted";

        const isLidServer =
            server === "lid" ||
            server === "hosted.lid";

        if (isPnServer) {
            const lidUser = getLidMappingValue(
                decoded.user,
                "pnToLid"
            );

            if (lidUser) {
                const lidServer = server === "hosted"
                    ? "hosted.lid"
                    : "lid";

                variants.add(jidEncode(lidUser, lidServer));
            }
        } else if (isLidServer) {
            const pnUser = getLidMappingValue(
                decoded.user,
                "lidToPn"
            );

            if (pnUser) {
                const pnServer = server === "hosted.lid"
                    ? "hosted"
                    : "s.whatsapp.net";

                variants.add(jidEncode(pnUser, pnServer));
            }
        }

        return [...variants];
    } catch {
        return [jid];
    }
}

function findParticipant(participants = [], userIds) {
    const targets = (
        Array.isArray(userIds) ? userIds : [userIds]
    )
        .filter(Boolean)
        .flatMap(buildComparableIds);

    if (!targets.length) return null;

    return participants.find(participant => {
        if (!participant) return false;

        const ids = [
            participant.id,
            participant.lid,
            participant.userJid
        ]
            .filter(Boolean)
            .flatMap(buildComparableIds);

        return ids.some(id => targets.includes(id));
    }) || null;
}

function resolveTargetJidVariants(jid, groupMetadata) {
    if (!jid) return [];

    const variants = new Set([jid]);

    for (const variant of buildComparableIds(jid)) {
        variants.add(variant);
    }

    const participants = groupMetadata?.participants;

    if (Array.isArray(participants)) {
        const matched = participants.find(participant => {
            if (!participant || typeof participant === "string") {
                return false;
            }

            return (
                participant.id === jid ||
                participant.jid === jid ||
                participant.lid === jid
            );
        });

        if (matched) {
            if (matched.id) variants.add(matched.id);
            if (matched.lid) variants.add(matched.lid);

            const phone = matched.phoneNumber || matched.pn;

            if (phone) {
                variants.add(
                    String(phone).includes("@")
                        ? phone
                        : `${phone}@s.whatsapp.net`
                );
            }
        }

        const bare = String(jid)
            .split("@")[0]
            .split(":")[0];

        const matchedByBareId = participants.find(participant => {
            if (!participant || typeof participant === "string") {
                return false;
            }

            const ids = [
                participant.id,
                participant.jid,
                participant.lid
            ].filter(Boolean);

            return ids.some(id =>
                String(id).split("@")[0].split(":")[0] === bare
            );
        });

        if (matchedByBareId) {
            if (matchedByBareId.id) {
                variants.add(matchedByBareId.id);
            }

            if (matchedByBareId.lid) {
                variants.add(matchedByBareId.lid);
            }

            const phone =
                matchedByBareId.phoneNumber ||
                matchedByBareId.pn;

            if (phone) {
                variants.add(
                    String(phone).includes("@")
                        ? phone
                        : `${phone}@s.whatsapp.net`
                );
            }
        }
    }

    return [...variants].filter(Boolean);
}

async function tryFetchProfilePictureUrl(sock, jid, groupMetadata) {
    const variants = resolveTargetJidVariants(
        jid,
        groupMetadata
    );

    let lastError;

    for (const variant of variants) {
        try {
            const url = await sock.profilePictureUrl(
                variant,
                "image"
            );

            if (url) {
                return {
                    url,
                    jid: variant
                };
            }
        } catch (error) {
            lastError = error;
        }
    }

    if (lastError) throw lastError;

    return {
        url: null,
        jid
    };
}

function displayUserTag(jid, groupMetadata) {
    if (!jid) return "";

    if (
        (jid.endsWith("@lid") || jid.endsWith("@hosted.lid")) &&
        Array.isArray(groupMetadata?.participants)
    ) {
        const participant = groupMetadata.participants.find(p =>
            p &&
            typeof p !== "string" &&
            (p.id === jid || p.lid === jid)
        );

        if (participant) {
            const phone =
                participant.phoneNumber ||
                participant.pn;

            if (phone) {
                return String(phone).split("@")[0];
            }
        }
    }

    return String(jid).split("@")[0];
}

async function resolvePhone(sock, jid) {
    if (!jid) return null;

    try {
        const decoded = jidDecode(jid);

        if (!decoded?.user) return null;

        const { user, server } = decoded;

        const isLid =
            server === "lid" ||
            server === "hosted.lid";

        if (!isLid) {
            return user.split(":")[0];
        }

        try {
            const lidStore = sock?.signalRepository?.lidMapping;

            if (lidStore?.getPNForLID) {
                const pn = await lidStore.getPNForLID(jid);

                if (pn) {
                    const pnUser =
                        jidDecode(pn)?.user ||
                        String(pn).split("@")[0];

                    return pnUser.split(":")[0];
                }
            }
        } catch {
            // Continue to the session mapping file.
        }

        const mapFile = path.join(
            SESSION_DIR,
            `lid-mapping-${user}_reverse.json`
        );

        if (fs.existsSync(mapFile)) {
            try {
                const raw = fs.readFileSync(mapFile, "utf8").trim();

                if (raw) {
                    const pn = JSON.parse(raw);

                    if (pn) {
                        const pnUser =
                            jidDecode(pn)?.user ||
                            String(pn).split("@")[0];

                        return pnUser.split(":")[0];
                    }
                }
            } catch {
                // Mapping file is unavailable or invalid.
            }
        }

        return null;
    } catch {
        return null;
    }
}

async function preloadLidResolution(
    sock,
    participants,
    {
        maxWaitMs = 12000,
        intervalMs = 1500
    } = {}
) {
    const lidParticipants = (participants || []).filter(p => {
        try {
            const decoded = jidDecode(p.id);

            return (
                decoded &&
                (
                    decoded.server === "lid" ||
                    decoded.server === "hosted.lid"
                )
            );
        } catch {
            return false;
        }
    });

    if (!lidParticipants.length) {
        return {
            attempted: 0,
            resolved: 0
        };
    }

    await Promise.all(
        lidParticipants.map(async participant => {
            try {
                await sock.presenceSubscribe(participant.id);
            } catch {
                // Continue even if presence subscription fails.
            }
        })
    );

    const start = Date.now();
    let resolvedCount = 0;

    while (Date.now() - start < maxWaitMs) {
        const results = await Promise.all(
            lidParticipants.map(participant =>
                resolvePhone(sock, participant.id)
            )
        );

        resolvedCount = results.filter(Boolean).length;

        if (resolvedCount === lidParticipants.length) {
            break;
        }

        await new Promise(resolve =>
            setTimeout(resolve, intervalMs)
        );
    }

    return {
        attempted: lidParticipants.length,
        resolved: resolvedCount
    };
}

async function enrichParticipants(
    sock,
    participants,
    {
        skipAdmins = true
    } = {}
) {
    const botJid = sock.user?.id || "";

    const botPhone =
        (await resolvePhone(sock, botJid)) ||
        botJid.split("@")[0].split(":")[0];

    const resolved = await Promise.all(
        (participants || []).map(async participant => {
            let phone = null;

            if (participant.phoneNumber) {
                try {
                    const decoded = jidDecode(
                        participant.phoneNumber
                    );

                    phone =
                        decoded?.user?.split(":")[0] ||
                        String(participant.phoneNumber)
                            .split("@")[0]
                            .split(":")[0];
                } catch {
                    phone = String(participant.phoneNumber)
                        .split("@")[0]
                        .split(":")[0];
                }
            }

            if (!phone) {
                phone = await resolvePhone(
                    sock,
                    participant.id
                );
            }

            return {
                ...participant,
                phone,
                isUnresolvableLid: !phone
            };
        })
    );

    return resolved.filter(participant => {
        const participantNumber =
            participant.phone ||
            participant.id.split("@")[0].split(":")[0];

        if (participantNumber === botPhone) return false;

        if (skipAdmins && participant.admin) return false;

        return true;
    });
}

module.exports = {
    findParticipant,
    buildComparableIds,
    normalizeJidWithLid,
    getLidMappingValue,
    resolveTargetJidVariants,
    tryFetchProfilePictureUrl,
    displayUserTag,
    resolvePhone,
    preloadLidResolution,
    enrichParticipants
};
