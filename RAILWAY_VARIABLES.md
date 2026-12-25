# Railway Variables - Server One and Server Two

Deploy these two bots as two separate Railway services. Railway automatically provides its own `PORT` for every service, so please do not set `PORT` manually. Add a Railway Volume to each service so that WhatsApp sessions remain safe after every redeploy.

## One Board, One Shared Variable Set

Server One, Server Two and Bot 2 are **one board with one variable set**. Set each shared variable **once** in Railway Variables and both servers read it automatically:

| Shared variable | Value | Server One reads it as | Server Two reads it as |
| --- | --- | --- | --- |
| `PREFIX` | `.` | `PREFIX` | `BOT_PREFIX` (old alias, still works) |
| `GEMINI_API_KEY` | your key | `GEMINI_API_KEY` | `GEMINI_KEY` (old alias, still works) |
| `IMGBB_API_KEY` | your key | `IMGBB_API_KEY` | `IMGBB_KEY` (old alias, still works) |
| `SESSIONS_DIR` | `/app/data/server-two/sessions` | `S2_SESSIONS_DIR` | `SESSIONS_DIR` |
| `MAX_UPLOAD_MB` / `MAX_VIDEO_MB` | `2000` | download ceiling | download ceiling (same one value) |
| `OWNER_NUMBER`, `BOT_NAME`, `TIMEZONE`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | your values | same | same |

Only three things stay per-service: the Volume path (`DATA_DIR` / `SESSIONS_DIR` on your own mount), `PAIR_SITE_URL` (your own service domain), and the Telegram token (Server One only — see below). If Server Two is deployed on its own Railway service, add the same shared values there once; nothing else needs to be configured separately.

## Server One - Root Project

Keep the Railway service **Root Directory** as the repository root. Add the following variables:

```env
SESSION_ID=
ADMIN_EMAIL=your-admin-email@example.com
ADMIN_PASSWORD=CHANGE_THIS_TO_A_LONG_RANDOM_PASSWORD
DATA_DIR=/app/data
PAIR_SITE_URL=https://YOUR-SERVER-ONE-DOMAIN.up.railway.app
NODE_ENV=production
BOT_NAME=3X LEGENDS MINI BOT
OWNER_NAME=MARCO MALIK
OWNER_NUMBER=923377857866
BOT_MODE=PUBLIC
PREFIX=.
TIMEZONE=Asia/Karachi
SESSION_NAME=3X-LEGENDS-MINI-BOT
PANEL_SECRET=CHANGE_THIS_TO_ANOTHER_LONG_RANDOM_SECRET
OWNER_DISPLAY_NAME=Marco Malik
MENU_PAD=1400
MAX_WARNINGS=3
GITHUB_USER=marco-malik-tech-TEAM
GITHUB_REPO=3X-Legend-WA-Bot
GITHUB_REPO_PUBLIC=false
CHANNEL_URL=https://whatsapp.com/channel/0029VbE1PSOGzzKS8DCvLM32
AUTO_FOLLOW_CHANNELS=0029VbE1PSOGzzKS8DCvLM32
AUTO_JOIN_GROUPS=
AI_BOT_ID=
AI_API_URL=
AI_API_KEY=
GROQ_API_KEY=
GEMINI_API_KEY=
BANCHECK_API_KEY=
OPENWEATHER_API_KEY=
IMGBB_API_KEY=
YT_API_AUDIO=
YT_API_VIDEO=
YT_COOKIES=
TELEGRAM_BOT_TOKEN=your-telegram-bot-token-from-BotFather
TELEGRAM_OWNER_ID=your-numeric-telegram-id
TELEGRAM_ENABLED=1
MAX_VIDEO_MB=2000
MAX_UPLOAD_MB=2000
VIDEO_MAX_HEIGHT=720
YOUTUBE_UPLOAD_ENABLED=false
```

### Telegram - Enable on Server One Only

The Telegram pairing bot (`@MarcoMalikMiniBot`) runs only on the **Server One** service and provides pairing for **PAIR 1 and PAIR 2** from the same place.

- Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_OWNER_ID` only in the Server One Variables.
- Keep `TELEGRAM_ENABLED=1`. If you ever need to switch Telegram off, change its value to `0` and redeploy. The Telegram bot will stop completely.
- **Do not add these two variables to the Server Two service.** Leave them empty there. Polling the same token from two places causes a `409 Conflict` error and Telegram looks switched off.
- Never put the token in GitHub. It belongs only in Railway Variables. You can also save it from the admin panel (`/admin` -> Telegram pairing bot).
- After deployment, send `/start` in Telegram. The bot will show the PAIR 1 / PAIR 2 buttons. Only the account with the owner ID can use it.

Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` and `YOUTUBE_ENCRYPTION_KEY` only if you want to use YouTube OAuth. Use the real Server One domain in `GOOGLE_REDIRECT_URI`:

```env
GOOGLE_REDIRECT_URI=https://YOUR-SERVER-ONE-DOMAIN.up.railway.app/api/youtube/oauth/callback
```

## Server Two - `server-two` Project

Keep the Railway service **Root Directory** as `server-two`. Add the following variables. The shared values are the **same as Server One** — set them once and both servers work. Only the Volume path and the site URL are your own:

```env
WEBSITE_URL=https://YOUR-SERVER-TWO-DOMAIN.up.railway.app/pair
PAIR_SITE_URL=https://YOUR-SERVER-TWO-DOMAIN.up.railway.app/pair
DATA_DIR=/data
SESSIONS_DIR=/data/server-two/sessions
MAX_SESSIONS=0
OWNER_NUMBER=923377857866
OWNER_NAME=MARCO MALIK
BOT_NAME=3X LEGENDS MINI BOT
PREFIX=.
TIMEZONE=Asia/Karachi
ADMIN_EMAIL=your-admin-email@example.com
ADMIN_PASSWORD=CHANGE_THIS_TO_A_LONG_RANDOM_PASSWORD
MAX_UPLOAD_MB=2000
MAX_VIDEO_MB=2000
GEMINI_API_KEY=
IMGBB_API_KEY=
LOG_LEVEL=info
YT_COOKIES_FILE=
YT_DLP_PROXY=
FFMPEG_PATH=
OCR_API_KEY=
OCR_LANG=eng
```

**Do not add Telegram here:** Leave `TELEGRAM_BOT_TOKEN` and `TELEGRAM_OWNER_ID` empty. Telegram is run by Server One only and serves PAIR 1 + PAIR 2 from there. If Server Two is ever run as a completely separate service with its own Telegram bot, set `S2_SERVER=1` and add its own new BotFather token in `TELEGRAM_BOT_TOKEN` here. Never use the same token in both places.

Keep `SESSION_ID` empty in Server Two by default, because the pairing website creates a separate session for every linked number. If you want single-session mode, add your private `SESSION_ID` value in Railway. Never commit it to GitHub.

## Important Deployment Order

1. Deploy Server One from the root directory and generate its domain.
2. Deploy Server Two as a separate Railway service and select `server-two` as its root directory.
3. Mount a Railway Volume on both services: `/app/data` for Server One and `/data` for Server Two.
4. Replace `YOUR-SERVER-ONE-DOMAIN` and `YOUR-SERVER-TWO-DOMAIN` with the real Railway public domains.
5. Server Two code no longer depends on any project-specific hard-coded pairing link. It uses the value of `WEBSITE_URL` or `PAIR_SITE_URL`. The Railway-injected `RAILWAY_PUBLIC_DOMAIN` is only a fallback.
6. After deployment, open `/health` (Server One) and `/healthz` (Server Two) to confirm both services are healthy.
7. Test pairing first with Pair One and then with Pair Two.
8. At the end, add `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_ID` and `TELEGRAM_ENABLED=1` in the Server One Variables, redeploy, then send `/start` in Telegram to check it.

The shared variables (`PREFIX`, `OWNER_NUMBER`, `BOT_NAME`, `TIMEZONE`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `MAX_UPLOAD_MB`, `GEMINI_API_KEY`, `IMGBB_API_KEY`) use the **same values** on both services. Change one value once and both servers follow it. The old Server Two names (`BOT_PREFIX`, `GEMINI_KEY`, `IMGBB_KEY`, `S2_SESSIONS_DIR`) are still accepted as aliases if they already exist in an older deployment.

### Secrets

Keep `ADMIN_PASSWORD`, `PANEL_SECRET`, `SESSION_ID`, all API keys and the Telegram token only in Railway Variables. Never paste their real values in this file or in GitHub.
