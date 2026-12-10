# SnowFood Radar 0.8.4 release candidate

Share a food video from TikTok, Instagram, Facebook or YouTube to SnowFood Radar. It reads the post, works out which restaurant it is, and pins it on your own food map, with the dishes worth ordering.

## Install on your phone

1. For the new candidate, open the GitHub Actions workflow and download only the validated-private-key APK artifact after all jobs pass.
2. Do not install an internal CI input. Legacy shared-key users must back up their map before reinstalling; see [private-key migration](docs/PRIVATE-KEY-MIGRATION.md).
3. The signed Play AAB is a separate artifact and is intended for Play Console testing, not direct installation.

Android 8.0 or newer. No account, no ads, no paid API.

## How it works

| You do | SnowFood Radar does |
| --- | --- |
| Tap **Share → SnowFood Radar** on a TikTok, Reel, Facebook video or YouTube Short | Opens the link, reads the public caption, creator and cover image |
| (nothing) | Finds restaurant names: 📍 location tags, "we ate at …", business @handles, signs on the cover, city hashtags like #dmvfood |
| (nothing) | Searches OpenStreetMap for that name near that city and scores each result (name match, food place, right city, street number) |
| (nothing) | Clear match: pins it. A local chain with several branches: pins the best-known one, with a Change button on the spot. A weak match or branches far apart: asks you to pick, with every option ranked |
| Share the same restaurant from another video | Links the video to the existing pin and merges the dishes (🔥 hype count on the pin) |
| Share a **Google Maps** place | Pins the exact spot, or fixes the restaurant you were asked about |
| Share a downloaded video or a screenshot | Reads on-screen text on the phone; with an AI key, Gemini watches the clip and listens to the voiceover |

### Features
- **Map**: night or day street map, emoji pins (mint = want to go, amber = been), clusters, heat map, filters by status, list and cuisine, search across names, dishes, cities and creators.
- **Place sheet**: dishes to order (tap when tried), every source video, directions, share, notes, lists, "worth going back?" and stars, move pin, delete.
- **Inbox**: paste links, add screenshots or videos, **Rescue old saves** (paste a pile of links), review queue with search, Google Maps fix, drop-a-pin and hint tools.
- **Nearby**: spots by distance (1 to 100 mi), **Surprise me**, **Along a drive** (stops within 2 to 25 mi of your route with rough detour minutes), and **nearby pings** when you pass a saved spot.
- **You**: food passport stamps, stats, top cuisines, the creators you trust most, settings, backups.
- **Backups**: full JSON backup and restore (merge or replace), KML for Google My Maps, CSV for spreadsheets.

### Instagram and Facebook
- Plain fetch first: Instagram's public embed and page tags, Facebook's page tags.
- If the caption is hidden, the app opens the post in a hidden, sandboxed browser view on your phone (no images, no autoplay, no access to the app's data) and reads the caption, the **tagged location** and the visible text, like your browser would.
- For Facebook it also tries Facebook's public embed, which shows the post text for public videos without a login.
- Optional: **You → Settings → Sign in to Instagram / Facebook** opens their own login page inside the app, so posts that need a login can be read. Your password goes to them, never to SnowFood Radar. Sign out any time.
- On any check, **Read it from the post** opens the post in the app; tap **Use this page** and it re-reads with whatever is on screen.

### Optional AI
Add a free Google Gemini key (aistudio.google.com → Get API key) in **You → Settings**. Gemini then reads captions and cover images, and for video files you share it watches the clip and listens to the voiceover. The key stays on the phone and is not included in backups. If the free tier's limit is reached, the app falls back to the free reader automatically.

## Honest limits
- Instagram and Facebook can still hide some posts even from the browser view. Signing in once in Settings fixes most of those; the review screen's Read it from the post, hint box, Google Maps fix and drop-a-pin cover the rest.
- Home recipe and "copycat" videos are never pinned automatically; they wait in the Inbox in case you want the real restaurant anyway.
- OpenStreetMap does not list every restaurant, especially brand-new ones. The Google Maps fix covers those.
- Nearby pings use Android's own proximity alerts for your 40 closest want-to-go spots. Android checks location occasionally to save battery, so a ping can lag. Choose "Allow all the time" for location if you want pings with the app closed.
- Without internet the map shows country outlines only; saved spots, notes and lists still work.

## Data and services
- Map tiles: [OpenFreeMap](https://openfreemap.org) (free, no key). Map data © OpenStreetMap contributors (ODbL).
- Place search: [Photon](https://photon.komoot.io) by komoot on OpenStreetMap data. Requests are user-triggered, cached and spaced at least one second apart. You can point the app at your own Photon server or turn search off in Settings.
- Post details: TikTok and YouTube official oEmbed endpoints; Instagram's public embed page; public page tags for Facebook and other sites.
- On-device text reading: Google ML Kit (requires initial model download through Google Play services).
- Optional AI: Google Gemini API with your own key.
- Map engine: MapLibre GL JS (BSD-3). Fonts: Bricolage Grotesque and DM Sans (SIL OFL).

Privacy: your map, notes and videos stay on the phone (app-private storage, three rolling backups). Opening a post sends its link to that platform; restaurant names go to the place-search server; with a Gemini key, the post text, cover image and any shared video go to Google.

## Build it yourself
Push to `main` and GitHub Actions validates engine, browser UI, live addresses, private signing, emulator and release interactions before uploading candidate APK/AAB artifacts. No automatic public release. Locally: Android Studio (JDK 17, SDK 36), Gradle 8.13, `gradle :app:assembleDebug`. Run the engine tests with `bash tests/run.sh` (Node 20+).

Project layout:
- `app/src/main/java/...` Android shell: share receiver, WebView host, HTTPS fetches, on-device OCR, Gemini video upload, location, proximity alerts, atomic data file.
- `app/src/main/assets/www/` the app itself (HTML/CSS/JS): `js/engine` (links, post reading, extraction, matching, AI, pipeline), `js/ui` (map and screens).
- `tests/` Node tests for the engine and the full share-to-pin pipeline.
- `tests/device/` the emulator check: GitHub installs the debug build on an Android emulator, shares real TikTok, YouTube, Instagram and Facebook posts to it, and saves screenshots, the resulting map data and a pass/miss report as the `device-results` artifact and on the `device-results` branch.
- Signing: builds use your private key from the `SFR_KEYSTORE_B64` and `SFR_KEYSTORE_PASSWORD` repository secrets. Release signing requires the approved private key; the shared key is never a release fallback.

## Tours and confirmed destinations

The Tours tab supports local itineraries, saved or manually entered stops, dish notes, ordering, and tour JSON sharing/import. User-confirmed destinations count as saved even if coordinates are still being resolved. Live family synchronization and a public tour catalog are not included.
