# Downloads — setup guide (MARCO MALIK MINI BOT)

This file explains how `.play`, `.video`, `.download`, `.ig`, `.apk`,
`.fullmovie` and channel posting work, and how to make them reliable on
Railway (or any cloud host).

## The 2000 MB rule

WhatsApp itself refuses any single file bigger than **2000 MB (2 GB)**.
That is the bot's hard ceiling everywhere:

- `.play` / `.song` / `.audio` — audio up to 2000 MB, **no duration limit**
- `.video` / `.video2` / `.video3` — video up to 2000 MB, **no duration limit**
- `.download` (Server 2) — audio up to 2000 MB
- `.apk` — app file up to 2000 MB
- `.fullmovie` — public-domain film file up to 2000 MB

Files are streamed to **disk** while downloading (never held fully in RAM),
so long songs and full films do not crash a small server. Videos up to
100 MB are sent as playable video bubbles; bigger ones are sent as files
that the receiver taps to download and play.

Optional Railway variables (they can only lower the limit, never above
2000 MB):

| Variable | Default | Meaning |
| --- | --- | --- |
| `MAX_UPLOAD_MB` | `2000` | Hard ceiling for every upload |
| `MAX_VIDEO_MB` | `2000` | Ceiling for `.video` downloads |
| `VIDEO_MAX_HEIGHT` | `720` | Max video height (long videos automatically use lower) |

## Why downloads sometimes say "bot check"

YouTube aggressively blocks download bots running on datacenter IPs
(Railway, Render, VPS…). When that happens yt-dlp answers:

> Sign in to confirm you're not a bot

The bot now explains this clearly instead of the old generic
"Every download source is busy" message. Two permanent fixes:

### Fix 1 — YouTube cookies.txt (recommended)

1. On your own browser (signed in to YouTube), export cookies for
   `youtube.com` in **Netscape format** (any "Get cookies.txt" browser
   extension does this).
2. Put the file at **`/app/data/cookies.txt`** on Railway
   (the bot's data folder — the same place sessions are stored), or set the
   Railway variable `YT_COOKIES_FILE` to its path.

The bot passes it to yt-dlp automatically for YouTube **and** Instagram.
Keep the file private — it is a login session. Never commit it to GitHub
(it is already in `.gitignore`).

### Fix 2 — Your own download service (optional)

Run any yt-dlp wrapper service yourself and point the bot at it:

| Variable | Meaning |
| --- | --- |
| `YT_API_AUDIO` | URL template with `{url}`, e.g. `https://my-server/ytmp3?url={url}` |
| `YT_API_VIDEO` | Same for video |

Your service is always tried **first**, in parallel with the others.

## How a download actually happens

1. **Your service** (`YT_API_AUDIO` / `YT_API_VIDEO`) when set.
2. **yt-dlp** on the server (installed by the Dockerfile; Server 2 also
   auto-downloads it if missing). Uses `cookies.txt` when present.
3. **Public converter APIs** — tried **in parallel**, the fastest working
   one wins (one dead API no longer makes you wait a minute).
4. **YouTube directly** as the last resort.

If every source fails, you get one clear message saying why (bot check,
file too big, or "try again in a minute") plus the video title/link.

## Commands inside a WhatsApp CHANNEL

Commands also work when posted in a channel **you own or admin**:

- `.play`, `.video`, `.ig`, `.apk`, `.fullmovie`, `.theme`, `.wallpaper`,
  `.menu` … all post their result straight into the channel.
- Quotes, reactions, typing indicators, message edits and **button cards**
  are handled automatically: button cards become plain text (with links
  and copy codes written out), and the first choice — e.g. "Video" on a
  download card — is picked automatically so the download still arrives.
- This is what stops the old **"You sent a channel update but your version
  of WhatsApp doesn't support it. Update WhatsApp Business"** error:
  that popup appeared when a button/interactive message was sent into a
  channel, which WhatsApp channels cannot display. The bot now converts
  those to normal channel posts before sending.
- Songs/videos sent "as a file" become normal playable song/video posts
  inside the channel; APKs and other files stay as downloadable files.

## Instagram / Threads

`.ig <link>` accepts public links from:

- `instagram.com` / `instagr.am` — `/p/`, `/reel/`, `/reels/`, `/tv/`,
  `/stories/`, `/share/`
- `threads.net` / `threads.com` — `/t/…` and `/post/…`

Private or age-restricted posts cannot be downloaded by any bot; the bot
says so clearly. For posts that need login, use the same `cookies.txt`
trick with an Instagram-signed-in browser export.

## Movies

- `.movie <name>` — details, summary and trailer link
- `.trailer <name>` — downloads and sends the official trailer video
- `.fullmovie <name>` — downloads a **complete free / public-domain film**
  (Internet Archive library: classics, old cinema, cartoons) and sends it
  as a file up to 2000 MB. New copyrighted releases (Netflix, cinema
  premieres…) are not in that library and cannot be downloaded — the bot
  tells you and offers `.movie` / `.trailer` instead.

## Wallpaper / theme

- `.theme` — list of preset chat themes
- `.theme <name>` — apply a theme to this chat/group
- `.theme off` — back to default
- `.wallpaper` — reply to a photo to set it as the chat wallpaper
- `.wallpaper reset` — remove it

Owner (or group admin) only. If your WhatsApp connection does not support
the theme protocol yet, the bot says so and offers the preset themes.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "YouTube is blocking downloads… (bot check)" | Add `cookies.txt` (above), or wait a few minutes and retry |
| "file is bigger than 2000 MB" | WhatsApp ceiling — try audio or a shorter video |
| Channel shows "Update WhatsApp Business" | Update the bot to this version — button cards are now converted automatically |
| `.ig` says post not returned | Make sure the post is **public**; for login posts add Instagram `cookies.txt` |
| Download hangs then fails | The source server stopped sending data; the bot aborts after 2 min idle and tries the next source |

## Every command works in WhatsApp Channels (Server 1, Server 2 & Bot 2)

Post a command in a channel you own or admin and it behaves exactly like in a
chat/group: songs, videos, pictures, stickers, TTS voice notes, APKs and any
file are posted into the channel. Button cards appear as text and their first
choice is tapped automatically, so download cards (TikTok, Spotify, SoundCloud,
menus, toggles) still deliver the file. Private mode never blocks channel
posts from the channel owner/admin. Group-only actions (kick/promote/etc.)
safely do nothing in a channel instead of erroring.
