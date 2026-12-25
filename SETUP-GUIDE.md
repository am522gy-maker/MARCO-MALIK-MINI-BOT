# 3X LEGENDS x MARCO MALIK - Complete Setup Guide

One deployment runs **two bots**: **Server 1 = 3X LEGENDS MINI BOT** and **Server 2 = MARCO MALIK MINI BOT**. The website, admin panel and settings code are the same for both servers.

## 1. Deploy on Railway

1. Push this complete folder to GitHub, then open Railway -> New Project -> Deploy from repo. The Dockerfile will be used automatically.
2. Add a **Volume** mounted at `/app/data`. Sessions, settings, panel edits and the saved Telegram token will stay safe there.
3. Add the main variables:
   - `ADMIN_EMAIL` = your Gmail address
   - `ADMIN_PASSWORD` = a strong password
   - `PANEL_SECRET` = a long random secret text
   - `DATA_DIR=/app/data`
4. **One shared variable set for both servers:** Server 1, Server 2 and Bot 2 are one board, so there is only one list of variables (`RAILWAY_VARIABLES.md`). Set each shared value once in Railway — `PREFIX`, `OWNER_NUMBER`, `BOT_NAME`, `TIMEZONE`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `MAX_UPLOAD_MB=2000`, `MAX_VIDEO_MB=2000`, `GEMINI_API_KEY`, `IMGBB_API_KEY` — and both servers read it. The old Server 2 names (`BOT_PREFIX`, `GEMINI_KEY`, `IMGBB_KEY`, `S2_SESSIONS_DIR`) still work as fallback aliases. Only `DATA_DIR` / `SESSIONS_DIR` (your own Volume path), `PAIR_SITE_URL` (your own domain) and the Telegram token (Server 1 only) stay per-service.
5. Generate the domain. Pages: `/` pairing, `/settings` user settings, `/admin` admin panel.

## 2. Pairing Website (`/`)

- Before pairing, press the **Step 1: Server 1 or Server 2** button.
- Select **Server 1** and take the code -> the Server 1 bot will connect.
- Select **Server 2** and take the code -> the Server 2 bot will connect. It runs in a separate process.
- The QR code also works for both servers.
- On connection, WhatsApp will receive a welcome message plus the **settings login code**.

## 3. Admin Panel (`/admin`)

- One login for both servers (Gmail + password). After login, choose **Server 1 / Server 2**.
- **Server 1 view:** overview, reload, restart, channel setup, Server 1 files (`commands/`, `extra-commands/`, `public/`), and live log.
- **Server 2 view:** linked numbers list (Restart / Block / Unblock / Remove), **Reload Server 2**, **Restart all**, Server 2 files (`server-two/` and `dual/`), and live log.
- **Telegram card** (on the chooser screen): Enter the bot token and Owner ID, then press Save.

## 4. Telegram Pairing (Server 1 + Server 2)

1. In Telegram, open **@BotFather** -> `/newbot` -> copy the token.
2. Open `/admin` -> Telegram card, enter the **token** and your **owner ID**, then Save. You can get your owner ID from the bot with `/id`. If the owner ID is left empty, the first person who sends `/start` will become the owner.
3. In Telegram:
   - `/start` -> **Server 1** or **Server 2** button
   - then send your WhatsApp number with country code, for example `923001377857866`
   - the pairing code will arrive in Telegram
   - `/status` - see which numbers are connected
   - `/code 92300xxxxxxx` - generate a new settings login code
- Remember: one token can be used by only one running deployment at a time, otherwise Telegram returns `409 Conflict`.

## 5. User Settings (`/settings`)

- Login with number + code. The page automatically checks which server the number is connected to and shows a CONNECTED badge on the **Server 1 / Server 2** button.
- From there you can change the bot name, menu picture, prefix, mode and all ON/OFF switches. Changes apply immediately.
- The same code works for Server 2. Get a new code with `.settingscode`.

## 6. Theme Changer (Both Servers)

- `.theme` - list of all themes
- `.theme emerald` / `.theme pink` / `.theme royal` / `.theme red` / `.theme purple` / `.theme green` / `.theme blue2`
- `.theme off` - back to the default theme
- Reply to any photo with `.wallpaper` - that photo becomes the chat/group background
- `.wallpaper reset` - remove the background
- Aliases: `.chattheme`, `.settheme`, `.bg`, `.background`
- In private chat only the owner can use it. In a group, the owner or a group admin can use it. In a group the theme changes for everyone.

## 7. Server 2 Dependencies

All packages needed by Server 2 are already added in the root `package.json`. `npm install` during the Docker build will install everything automatically. There is no need to run `cd server-two && npm install` separately.

## 8. Tests

Run `npm test` - 55 tests covering chat themes, wallpaper, file editors, the settings bridge, Telegram, downloads and WhatsApp Channel posting.

## WhatsApp Commands `.pair1` / `.pair2`

- `.pair1 923001234567` - gives the Server 1 pairing code
- `.pair2 923001234567` - gives the Server 2 pairing code

These commands work in the bots of both servers. Only the owner should use them. If used in a group, the code is sent to the owner in a private DM, never in the group.
