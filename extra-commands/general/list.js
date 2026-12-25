
"use strict";

const config = require("../../config");
const { loadCommands } = require("../../utils/commandLoader");
const { sendButtons } = require("gifted-btns");

// Set your own WhatsApp channel link in the CHANNEL_URL variable (optional)
const CHANNEL_URL = process.env.CHANNEL_URL || config.CHANNEL_URL;

const DEFAULT_REPO_URL =
    `https://github.com/${config.GITHUB_USER || "3X-LEGENDS"}/${config.GITHUB_REPO || "3X-LEGENDS-MINI-BOT"}`;

module.exports = {
    name: "list",
    aliases: ["help"],
    description: "List all commands with descriptions",
    usage: ".list",
    category: "general",

    async execute(sock, msg, args, extra = {}) {
        try {
            const prefix = extra.prefix || config.prefix || ".";
            const commands = loadCommands();
            const categories = {};

            commands.forEach((command, name) => {
                if (command.name !== name) return;

                const category = String(
                    command.category || "other"
                ).toLowerCase();

                if (!categories[category]) {
                    categories[category] = [];
                }

                let commandText = `${prefix}${command.name}`;

                if (
                    Array.isArray(command.aliases) &&
                    command.aliases.length
                ) {
                    commandText += ` (${command.aliases
                        .map(alias => prefix + alias)
                        .join(", ")})`;
                }

                categories[category].push({
                    cmd: commandText,
                    desc: command.description || "No description"
                });
            });

            let maxCommandLength = 0;

            for (const entries of Object.values(categories)) {
                for (const entry of entries) {
                    maxCommandLength = Math.max(
                        maxCommandLength,
                        entry.cmd.length
                    );
                }
            }

            maxCommandLength = Math.min(
                maxCommandLength + 2,
                40
            );

            const lines = [
                "```",
                `${"COMMAND".padEnd(maxCommandLength)} | DESCRIPTION`,
                `${"-".repeat(maxCommandLength)}-+-${"-".repeat(30)}`
            ];

            const orderedCategories =
                Object.keys(categories).sort();

            for (const category of orderedCategories) {
                lines.push("");
                lines.push(`📂 ${category.toUpperCase()}`);

                for (const entry of categories[category]) {
                    lines.push(
                        `${entry.cmd.padEnd(maxCommandLength)} | ${entry.desc}`
                    );
                }
            }

            lines.push("```");

            const table = lines.join("\n");

            const repoUrl =
                config.social?.github || DEFAULT_REPO_URL;

            const youtubeUrl =
                config.social?.youtube || "https://www.youtube.com/";

            await sendButtons(sock, extra.from, {
                title: `*${config.botName || config.BOT_NAME} - Commands List*`,
                text: table,
                footer: `> *Powered by ${config.botName || config.BOT_NAME}*`,
                buttons: [
                    {
                        name: "cta_url",
                        buttonParamsJson: JSON.stringify({
                            display_text: "YouTube",
                            url: youtubeUrl
                        })
                    },
                    {
                        name: "cta_url",
                        buttonParamsJson: JSON.stringify({
                            display_text: "Visit Bot Repo",
                            url: repoUrl
                        })
                    },
                    {
                        name: "cta_url",
                        buttonParamsJson: JSON.stringify({
                            display_text: "Join Channel",
                            url: CHANNEL_URL
                        })
                    }
                ]
            }, {
                quoted: msg
            });
        } catch (error) {
            console.error("[3X] list.js error:", error);

            if (typeof extra.reply === "function") {
                await extra.reply(
                    "❌ Failed to load commands list."
                );
            } else {
                await sock.sendMessage(extra.from, {
                    text: "❌ Failed to load commands list."
                }, { quoted: msg });
            }
        }
    }
};
