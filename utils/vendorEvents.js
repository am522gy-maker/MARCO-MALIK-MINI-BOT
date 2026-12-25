"use strict";

const { commands } = require("./commandLoader");
const settingsStore = require("./settingsStore");
const messageStore = require("./messageStore");
const { applyStyle } = require("./style");

const attachedSockets = new WeakSet();

function getAdaptedCommands() {
    return [...new Set(commands.values())].filter(command =>
        command &&
        command.__legendAdapted === true
    );
}

async function invoke(command, method, ...args) {
    if (typeof command?.[method] !== "function") {
        return undefined;
    }

    try {
        return await command[method].call(command, ...args);
    } catch (error) {
        console.error(
            `[3X EVENTS] ${method} failed:`,
            error.message
        );

        return undefined;
    }
}

function getPhone(sock) {
    return String(sock?.user?.id || "")
        .split("@")[0]
        .split(":")[0];
}

function getPrefix(sock) {
    const phone = getPhone(sock);

    return (
        (phone && settingsStore.get(`${phone}_prefix`, null)) ||
        process.env.PREFIX ||
        "."
    );
}

function unwrapMessage(message) {
    if (!message) return {};

    return (
        message.ephemeralMessage?.message ||
        message.viewOnceMessageV2Extension?.message ||
        message.viewOnceMessageV2?.message ||
        message.viewOnceMessage?.message ||
        message.documentWithCaptionMessage?.message ||
        message
    );
}

function getMessageText(msg) {
    const message = unwrapMessage(msg?.message);

    return (
        message.conversation ||
        message.extendedTextMessage?.text ||
        message.imageMessage?.caption ||
        message.videoMessage?.caption ||
        message.documentMessage?.caption ||
        message.buttonsResponseMessage?.selectedButtonId ||
        message.listResponseMessage?.singleSelectReply?.selectedRowId ||
        message.templateButtonReplyMessage?.selectedId ||
        ""
    ).trim();
}

function getSender(msg) {
    return (
        msg?.key?.participant ||
        msg?.key?.remoteJid ||
        ""
    );
}

function getParticipantJid(participant) {
    if (typeof participant === "string") {
        return participant;
    }

    return (
        participant?.id ||
        participant?.jid ||
        participant?.lid ||
        ""
    );
}

async function getGroupMetadata(sock, from) {
    if (!from || !from.endsWith("@g.us")) {
        return null;
    }

    try {
        return await sock.groupMetadata(from);
    } catch (error) {
        console.error(
            "[3X EVENTS] Group metadata error:",
            error.message
        );

        return null;
    }
}

async function storeMessages(adaptedCommands, messages) {
    for (const msg of messages) {
        if (!msg?.key?.id || !msg?.key?.remoteJid) {
            continue;
        }

        try {
            messageStore.saveMessage(msg);
        } catch (error) {
            console.error(
                "[3X EVENTS] Message storage error:",
                error.message
            );
        }

        for (const command of adaptedCommands) {
            await invoke(command, "storeMessage", msg);
            await invoke(command, "storeStatusMessage", msg);
        }
    }
}

async function handleGroupMessage(
    sock,
    msg,
    adaptedCommands,
    groupMetadata,
    sender,
    from
) {
    for (const command of adaptedCommands) {
        await invoke(
            command,
            "handleMessage",
            sock,
            msg,
            groupMetadata,
            sender,
            from
        );
    }

    for (const method of [
        "handleAntiforward",
        "handleAntispam",
        "handleAntiviewonce"
    ]) {
        for (const command of adaptedCommands) {
            const result = await invoke(
                command,
                method,
                sock,
                msg,
                groupMetadata
            );

            if (result === true) {
                return true;
            }
        }
    }

    const text = getMessageText(msg);

    if (text && !text.startsWith(getPrefix(sock))) {
        for (const command of adaptedCommands) {
            const result = await invoke(
                command,
                "handleTicTacToeMove",
                sock,
                msg,
                {
                    from,
                    sender,
                    isGroup: true,
                    groupMetadata
                }
            );

            if (result === true) {
                return true;
            }
        }
    }

    return false;
}

async function handlePrivateMessage(
    sock,
    msg,
    adaptedCommands,
    sender,
    from
) {
    if (msg?.key?.fromMe) {
        return false;
    }

    const text = getMessageText(msg);

    if (!text || text.startsWith(getPrefix(sock))) {
        return false;
    }

    for (const command of adaptedCommands) {
        const result = await invoke(
            command,
            "handleTicTacToeMove",
            sock,
            msg,
            {
                from,
                sender,
                isGroup: false,
                groupMetadata: null
            }
        );

        if (result === true) {
            return true;
        }
    }

    return false;
}

async function handleAutomaticReplies(
    sock,
    msg,
    adaptedCommands
) {
    if (msg?.key?.fromMe) {
        return;
    }

    const from = msg?.key?.remoteJid || "";

    if (
        !from ||
        from === "status@broadcast" ||
        from.endsWith("@newsletter") ||
        from.endsWith("@g.us")
    ) {
        return;
    }

    const text = getMessageText(msg);

    if (!text || text.startsWith(getPrefix(sock))) {
        return;
    }

    const sender = getSender(msg);

    for (const command of adaptedCommands) {
        await invoke(
            command,
            "handleAutoReply",
            sock,
            msg,
            {
                from,
                sender,
                isGroup: false
            }
        );
    }
}

function attachMessageEvents(sock, adaptedCommands) {
    sock.ev.on(
        "messages.upsert",
        async ({ messages, type }) => {
            if (!Array.isArray(messages)) {
                return;
            }

            try {
                await storeMessages(
                    adaptedCommands,
                    messages
                );

                if (type !== "notify") {
                    return;
                }

                for (const msg of messages) {
                    try {
                        if (!msg?.key || !msg.message) {
                            continue;
                        }

                        const from =
                            msg.key.remoteJid || "";

                        if (
                            !from ||
                            from === "status@broadcast" ||
                            from.endsWith("@newsletter")
                        ) {
                            continue;
                        }

                        const sender = getSender(msg);
                        const isGroup = from.endsWith("@g.us");

                        for (const command of adaptedCommands) {
                            await invoke(
                                command,
                                "handleStatusReply",
                                sock,
                                msg
                            );
                        }

                        if (msg.key.fromMe) {
                            continue;
                        }

                        if (isGroup) {
                            const metadata =
                                await getGroupMetadata(
                                    sock,
                                    from
                                );

                            const actioned =
                                await handleGroupMessage(
                                    sock,
                                    msg,
                                    adaptedCommands,
                                    metadata,
                                    sender,
                                    from
                                );

                            if (actioned) {
                                continue;
                            }
                        } else {
                            const handled =
                                await handlePrivateMessage(
                                    sock,
                                    msg,
                                    adaptedCommands,
                                    sender,
                                    from
                                );

                            if (handled) {
                                continue;
                            }
                        }

                        await handleAutomaticReplies(
                            sock,
                            msg,
                            adaptedCommands
                        );
                    } catch (error) {
                        console.error(
                            "[3X EVENTS] Message processing error:",
                            error.message
                        );
                    }
                }
            } catch (error) {
                console.error(
                    "[3X EVENTS] Message event error:",
                    error.message
                );
            }
        }
    );
}

function attachMessageUpdateEvents(sock, adaptedCommands) {
    sock.ev.on("messages.update", async updates => {
        if (!Array.isArray(updates)) {
            return;
        }

        for (const command of adaptedCommands) {
            await invoke(command, "handleDelete", sock, updates);
            await invoke(command, "handleAntiEdit", sock, updates);
            await invoke(command, "handleStatusDelete", sock, updates);
        }
    });
}

function attachGroupEvents(sock, adaptedCommands) {
    sock.ev.on(
        "group-participants.update",
        async event => {
            if (
                !event?.id ||
                !Array.isArray(event.participants)
            ) {
                return;
            }

            const groupId = event.id;
            const actor = event.author || null;

            for (const participant of event.participants) {
                const target = getParticipantJid(participant);

                if (!target) {
                    continue;
                }

                for (const command of adaptedCommands) {
                    if (event.action === "add") {
                        await invoke(
                            command,
                            "handleGroupJoin",
                            sock,
                            groupId,
                            target
                        );
                    }

                    if (event.action === "promote") {
                        await invoke(
                            command,
                            "handlePromote",
                            sock,
                            groupId,
                            actor,
                            target
                        );
                    }

                    if (event.action === "demote") {
                        await invoke(
                            command,
                            "handleDemote",
                            sock,
                            groupId,
                            actor,
                            target
                        );
                    }
                }
            }
        }
    );
}

function attachVendorEvents(sock) {
    if (!sock?.ev || attachedSockets.has(sock)) {
        return false;
    }

    // Stylish replies with the "Powered by 3X LEGENDS" footer.
    applyStyle(sock);

    const adaptedCommands = getAdaptedCommands();

    if (!adaptedCommands.length) {
        console.warn(
            "[3X EVENTS] No adapted commands found."
        );

        return false;
    }

    attachedSockets.add(sock);

    attachMessageEvents(sock, adaptedCommands);
    attachMessageUpdateEvents(sock, adaptedCommands);
    attachGroupEvents(sock, adaptedCommands);

    console.log(
        `[3X EVENTS] Attached ${adaptedCommands.length} command modules.`
    );

    return true;
}

module.exports = {
    attachVendorEvents
};
