# Downloads setup (.video / .ig / .apk)

- `.video <name|link> [480]` - searches YouTube, sends thumbnail + title + views, then the FULL video (up to 2 GB).
  Default quality 720p; add 360/480/1080 at the end. Files over 100 MB arrive as an .mp4 file (tap to download).
- `.ig <link>` - Instagram reel/post/carousel.
- `.apk <app name | package id>` - real APK file from Aptoide, up to 2000 MB.

yt-dlp is installed in the Railway image with its current default/EJS support. The bot also enables the GitHub EJS component and retries with compatible YouTube player clients. If the host does not have the binary, it still downloads a standalone copy into `./bin` on first use (needs internet access to github.com).

## If YouTube says "Sign in to confirm you're not a bot" / Instagram says "login required"
Datacenter IPs get blocked. Export cookies from a browser where you are logged in
(extension "Get cookies.txt LOCALLY"), save as Netscape `cookies.txt`. On Railway, place it on the persistent volume as `/data/cookies.txt` or set `YT_COOKIES_FILE=/data/cookies.txt`; the bot also accepts `cookies_youtube.txt`. Optional env: `IG_COOKIES_FILE`, `YT_DLP_PROXY`.

No software can guarantee YouTube downloads from every Railway/datacenter IP without valid cookies or a working proxy. Never paste cookies into GitHub; add them only to the private Railway Volume or a secret-mounted file.
