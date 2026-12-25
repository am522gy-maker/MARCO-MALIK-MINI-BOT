"use strict";

const database = require("../../database");

const HEX_COLOR = /^#?[0-9a-f]{6}$/i;

function toJimpColor(hex) {
    const clean = hex.replace("#", "");
    return parseInt(clean + "ff", 16);
}

module.exports = {
    name: "wallsettings",
    aliases: ["wallset", "wallconfig"],
    category: "admin",
    description: "Set a custom brick color and footer text for .wall images in this group",
    usage: ".wallsettings color <#RRGGBB> | .wallsettings footer <text|none> | .wallsettings reset | .wallsettings",
    groupOnly: true,
    adminOnly: true,

    async execute(sock, msg, args, extra) {
        const { from, reply } = extra;
        const settings = database.getGroupSettings(from);
        const action = String(args[0] || "").toLowerCase();

        if (!action) {
            return reply(
                `🧱 *WALL SETTINGS*\n\n` +
                `Brick color: *${settings.wallColor || "default (brick red)"}*\n` +
                `Footer text: *${settings.wallFooter || "none"}*\n\n` +
                `*Usage:*\n` +
                `  .wallsettings color <#RRGGBB>\n` +
                `  .wallsettings footer <text|none>\n` +
                `  .wallsettings reset`
            );
        }

        if (action === "color") {
            const value = String(args[1] || "").trim();

            if (!HEX_COLOR.test(value)) {
                return reply("❌ Give a hex color like `#8B3A2B`.");
            }

            database.updateGroupSettings(from, { wallColor: value.startsWith("#") ? value : `#${value}` });
            return reply(`✅ Wall brick color set to *${value}* for this group.`);
        }

        if (action === "footer") {
            const text = args.slice(1).join(" ").trim();

            if (!text) {
                return reply("Usage: .wallsettings footer <text>  (or `.wallsettings footer none` to remove it)");
            }

            database.updateGroupSettings(from, { wallFooter: text.toLowerCase() === "none" ? "" : text });
            return reply(
                text.toLowerCase() === "none"
                    ? "✅ Wall footer text removed for this group."
                    : `✅ Wall footer text set to: "${text}"`
            );
        }

        if (action === "reset") {
            database.updateGroupSettings(from, { wallColor: "", wallFooter: "" });
            return reply("✅ Wall settings reset to default for this group.");
        }

        return reply("Usage: .wallsettings color <#RRGGBB> | .wallsettings footer <text|none> | .wallsettings reset");
    }
};
