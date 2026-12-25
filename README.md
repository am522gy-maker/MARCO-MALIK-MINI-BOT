# 3X LEGENDS MINI BOT
Premium WhatsApp mini bot by **Marco Malik** (with Malik Zia and Waqar Writes).

This repository runs **two bots on one deployment**:

| | Server 1 | Server 2 |
|---|---|---|
| Name | 3X LEGENDS MINI BOT (`commands/`, `extra-commands/`) | MARCO MALIK MINI BOT (`server-two/`) |
| Engine | every number runs inside the main process | every number runs in its own child process (`server-two/bot-core.js`) |
| Pair from | home page → **🔷 Server 1** button, or Telegram → Server 1 | home page → **🟣 Server 2** button, or Telegram → Server 2 |
| Sessions | `DATA_DIR/session/user_<number>` | `DATA_DIR/server-two/sessions/e1/<number>` |

Both servers share **one website**, **one admin login** (`/admin` → choose Server 1 or Server 2 → that server's files, logs, reload/restart, numbers, block/remove) and **one settings login code** (`/settings` → login → the page shows which server the number is connected to → Server 1 / Server 2 → edit bot name, picture, prefix, mode and switches). The Server 2 children reload their settings file automatically, so changes apply without restarting.

### Telegram pairing (Server 1 + Server 2)
1. Create a bot with **@BotFather** and copy its token.
2. Put the token and your Telegram owner ID in `/admin` → **Telegram pairing bot** → Save (or set `TELEGRAM_BOT_TOKEN` / `TELEGRAM_OWNER_ID`). Your ID is shown by `/id` in the bot; if no owner is set, the first person to send `/start` becomes the owner.
3. In Telegram: `/start` → choose **Server 1** or **Server 2** → send the WhatsApp number with country code → the pairing code is sent in the chat. `/status` shows connected numbers, `/code <number>` sends a new settings login code.
   Only one running deployment may use a token at a time (Telegram answers `409 Conflict` otherwise).

### Chat / group theme changer
`.theme` lists the themes, `.theme <name>` (e.g. `.theme emerald`, `.theme pink`, `.theme royal`) changes the colours of the current chat — in a group it changes it for everyone. `.theme off` restores the default. Reply to a photo with `.wallpaper` to use it as the chat/group background, `.wallpaper reset` removes it. Aliases: `chattheme`, `settheme`, `bg`, `background`. Owner only in private chats, owner or group admin in groups. Same command on both servers (`dual/chatTheme.js`).

## Deploy on Railway
1. Push this folder to GitHub, then Railway -> New Project -> Deploy from repo (Dockerfile is used).
2. Add a **Volume** mounted at `/app/data` (keeps sessions, settings, panel edits, uploaded pictures and songs after redeploys).
3. Variables: copy from `.env.example` (set `PAIR_SITE_URL`, `ADMIN_PASSWORD`, `PANEL_SECRET`).
4. Generate a domain. Open `/` (pair), `/settings` (user settings), `/admin` (owner panel).

## Admin (`/admin`)
Edit / upload / delete files, add commands, **Reload** (all users keep running, new commands join the menu automatically), Restart, and view live command/error logs.

## User Settings (`/settings`)
Each person who connects gets a personal login code on WhatsApp (`.settingscode` for a new one) to change bot name, menu picture, prefix, mode and ON/OFF switches.

## Install the web app
Open the site over HTTPS in Chrome and tap **Install App**. The site installs as a Progressive Web App (PWA) and opens from the phone's home screen; it is not an APK. If Chrome does not show an install prompt, use Chrome's menu (⋮) → **Install app** or **Add to Home screen**.

## Official channel
https://whatsapp.com/channel/0029VbE1PSOGzzKS8DCvLM32

## Security notes

- Never commit `.env`, real passwords, WhatsApp session files, or GitHub tokens.
- Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `PANEL_SECRET` as host secrets.
- The settings panel stores all settings, uploaded images, and menu songs under `DATA_DIR`; use a persistent volume in production.

## Optional provider keys

Do not enter made-up or placeholder API keys. Provider-issued keys must be obtained from the named provider and are only needed for the related command. The bot does not generate or provide third-party credentials:

- `OPENWEATHER_API_KEY` — `.weather`
- `IMGBB_API_KEY` — `.tourl` / `.imgbb`
- `BANCHECK_API_KEY` — `.bancheck`
- `GEMINI_API_KEY` and `GROQ_API_KEY` — optional AI/transcription providers; general text AI has a no-key fallback, but free services can be unavailable or rate limited.
- `AI_API_URL` and `AI_API_KEY` — optional custom AI endpoint for the chatbot feature.

Leave unused values blank. This ZIP does not include or create credentials for external services.

## Large media limits

- Video downloads can use `MAX_VIDEO_MB` (default 2000 MB) and are written to disk instead of being held as one large in-memory buffer. There is no fixed clip-duration cutoff; hosting space, network speed, and the downloader's eight-hour safety timeout still apply.
- WhatsApp sending remains capped at 2000 MB. The `.fullmovie` command only searches free/public-domain films and currently sends files within that WhatsApp cap.
- A film larger than the WhatsApp cap needs a separate download handoff; that delivery method is not enabled in this copy.

## `.pair1` / `.pair2` WhatsApp commands (owner only)

You can get a pairing code from any connected bot (Server 1 or Server 2):

- `.pair1 <number>` — **Server 1** (3X LEGENDS MINI BOT) pairing code. Example: `.pair1 923001234567`
- `.pair2 <number>` — **Server 2** (MARCO MALIK MINI BOT) pairing code. Example: `.pair2 923001234567`

Rules: only the bot **owner** can use these commands. If used in a group, the code is sent to the owner in a private DM and is never shared in the group. A maximum of 3 codes can be generated for one number in 5 minutes. If the number is already linked to that server, the same error message will be shown.
