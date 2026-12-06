# SnowFood Radar 0.5.0

Share a food video from TikTok, Instagram, Facebook or YouTube to SnowFood Radar. It reads the post, works out which restaurant it is, and pins it on your own food map, with the dishes worth ordering.

## Install on your phone

1. Open the latest release on your phone: **github.com/jerjersnowbear-jpg/SnowFoodRadar/releases/latest**
2. Download `SnowFoodRadar-0.5.0.apk` and open it. If Android asks, allow installs from your browser or Files app.
3. Every build is signed with the same key, so future builds install over this one and keep your map.

Android 8.0 or newer. No account, no ads, no paid API.

## How it works

| You do | SnowFood Radar does |
| --- | --- |
| Tap **Share → SnowFood Radar** on a TikTok, Reel, Facebook video or YouTube Short | Opens the link, reads the public caption, creator and cover image |
| (nothing) | Finds restaurant names: 📍 location tags, "we ate at …", business @handles, signs on the cover, city hashtags like #dmvfood |
| (nothing) | Searches OpenStreetMap for that name near that city and scores each result (name match, food place, right city, street number) |
| (nothing) | Clear match: pins it. Several branches or a weak match: asks you to pick, with every option ranked |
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

### Optional AI
Add a free Google Gemini key (aistudio.google.com → Get API key) in **You → Settings**. Gemini then reads captions and cover images, and for video files you share it watches the clip and listens to the voiceover. The key stays on the phone and is not included in backups. If the free tier's limit is reached, the app falls back to the free reader automatically.

## Honest limits
- Instagram and Facebook often hide captions from anyone not logged in. When that happens, the link is kept and the review screen offers a hint box, a Google Maps fix and a drop-a-pin tool. Sharing a screenshot or the downloaded video also works.
- OpenStreetMap does not list every restaurant, especially brand-new ones. The Google Maps fix covers those.
- Nearby pings use Android's own proximity alerts for your 40 closest want-to-go spots. Android checks location occasionally to save battery, so a ping can lag. Choose "Allow all the time" for location if you want pings with the app closed.
- Without internet the map shows country outlines only; saved spots, notes and lists still work.

## Data and services
- Map tiles: [OpenFreeMap](https://openfreemap.org) (free, no key). Map data © OpenStreetMap contributors (ODbL).
- Place search: [Photon](https://photon.komoot.io) by komoot on OpenStreetMap data. Requests are user-triggered, cached and spaced at least one second apart. You can point the app at your own Photon server or turn search off in Settings.
- Post details: TikTok and YouTube official oEmbed endpoints; Instagram's public embed page; public page tags for Facebook and other sites.
- On-device text reading: Google ML Kit (bundled, offline).
- Optional AI: Google Gemini API with your own key.
- Map engine: MapLibre GL JS (BSD-3). Fonts: Bricolage Grotesque and DM Sans (SIL OFL).

Privacy: your map, notes and videos stay on the phone (app-private storage, three rolling backups). Opening a post sends its link to that platform; restaurant names go to the place-search server; with a Gemini key, the post text, cover image and any shared video go to Google.

## Build it yourself
Push to `main` and GitHub Actions runs the engine tests, builds the APK and publishes a release. Locally: Android Studio (JDK 17, SDK 35), Gradle 8.9, `gradle :app:assembleRelease`. Run the engine tests with `bash tests/run.sh` (Node 20+).

Project layout:
- `app/src/main/java/...` Android shell: share receiver, WebView host, HTTPS fetches, on-device OCR, Gemini video upload, location, proximity alerts, atomic data file.
- `app/src/main/assets/www/` the app itself (HTML/CSS/JS): `js/engine` (links, post reading, extraction, matching, AI, pipeline), `js/ui` (map and screens).
- `tests/` Node tests for the engine and the full share-to-pin pipeline.
- `keystore/snowfood-shared.jks` a personal sideloading key so updates install cleanly. Use your own key before any Play Store release.
