# Crave Radar

Formerly SnowFood Radar. The Android package `com.snowmastered.foodradar`, existing signing identity, and saved-map formats are unchanged. This is not the separate legacy `com.craveradar.app` application.

Share a food video from TikTok, Instagram, Facebook or YouTube to Crave Radar. It reads the post, works out which restaurant it is, and pins it on your own food map, with the dishes worth ordering.

## Install on your phone

1. Open the latest release on your phone: **github.com/jerjersnowbear-jpg/SnowFoodRadar/releases/latest**
2. Download the APK attached to the latest release and open it. If Android asks, allow installs from your browser or Files app.
3. GitHub releases use the pinned private signing certificate and increasing CI version codes. Publication requires a signed in-place upgrade test. If your current app came from Google Play with a different app-signing key, use Google Play to update it. Back up your map before any migration; never uninstall just to test an APK.

Android 8.0 or newer. No account, no ads, no paid API.

## How it works

| You do | Crave Radar does |
| --- | --- |
| Tap **Share → Crave Radar** on a TikTok, Reel, Facebook video or YouTube Short | Opens the link, reads the public caption, creator and cover image |
| (nothing) | Finds restaurant names: 📍 location tags, "we ate at …", business @handles, signs on the cover, city hashtags like #dmvfood |
| (nothing) | Searches OpenStreetMap for that name near that city and scores each result (name match, food place, right city, street number) |
| (nothing) | Clear match: pins it. A local chain with several branches: pins the best-known one, with a Change button on the spot. A weak match or branches far apart: asks you to pick, with every option ranked |
| Share the same restaurant from another video | Links the video to the existing pin and merges the dishes (🔥 hype count on the pin) |
| Share a **Google Maps** place | Pins the exact spot, or fixes the restaurant you were asked about |
| Share a downloaded video or a screenshot | Reads on-screen text on the phone; with an AI key, Gemini watches the clip and listens to the voiceover |

### Features
- **Map**: night or day street map, emoji pins (mint = want to go, amber = been), clusters, heat map, filters by status, list and cuisine, search across names, dishes, cities and creators.
- **Place sheet**: dishes to order (tap when tried), every source video, directions, share, notes, lists, "worth going back?" and stars, move pin, delete.
- **Videos** (tab): paste links, add screenshots or videos, **Add old saves** (paste a pile of links), review queue with search, Google Maps fix, drop-a-pin and hint tools.
- **Nearby**: spots by distance (1 to 100 mi), **Surprise me**, **Along a drive** (stops within 2 to 25 mi of your route with rough detour minutes), and **nearby pings** when you pass a saved spot.
- **You**: food passport stamps, stats, top cuisines, the creators you trust most, settings, backups.
- **Backups**: full JSON backup and restore (merge or replace), KML for Google My Maps, CSV for spreadsheets.

### Instagram and Facebook
- Plain fetch first: Instagram's public embed and page tags, Facebook's page tags.
- If the caption is hidden, the app opens the post in a hidden, sandboxed browser view on your phone (no images, no autoplay, no access to the app's data) and reads the caption, the **tagged location** and the visible text, like your browser would.
- For Facebook it also tries Facebook's public embed, which shows the post text for public videos without a login.
- Optional: **You → Settings → Sign in to Instagram / Facebook** opens their own login page inside the app, so posts that need a login can be read. Your password goes to them, never to Crave Radar. Sign out any time.
- On any check, **Read it from the post** opens the post in the app; tap **Use this page** and it re-reads with whatever is on screen.

### Optional AI
Add a free Google Gemini key (aistudio.google.com → Get API key) in **You → Settings**. Gemini then reads captions and cover images, and for video files you share it watches the clip and listens to the voiceover. The key stays on the phone, encrypted with a key held by the Android Keystore, and is not included in backups. On Google's free tier, Google may use what you send to improve its products; for anything sensitive, use a key on a project with billing turned on. If the free tier's limit is reached, the app falls back to the free reader automatically.

## Honest limits
- Instagram and Facebook can still hide some posts even from the browser view. The review screen's Read it from the post, hint box, Google Maps fix and drop-a-pin cover those. (An optional in-app Instagram/Facebook sign-in exists but is switched off by default; see `js/config.js`.)
- **Restaurant matching** (Settings): Best Guess is the default; Balanced asks about ambiguous branches; Verify All requires approval for automatically detected restaurants.
- **Food tours**: 200 tours and 6,000 entries. Independent operating review is a work in progress; dated findings and original evidence are displayed separately. No guarantee of current opening hours.
- Home recipe and "copycat" videos are never pinned automatically; they wait in the Videos tab in case you want the real restaurant anyway.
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

Privacy: your map, notes and videos stay on the phone (app-private storage, three rolling backups). Opening a post sends its link to that platform; restaurant names go to the place-search server with your rough area (rounded to about 1 km, never your exact position); with a Gemini key, the post text, cover image and any shared video go to Google.

Security: the interface runs under a strict Content-Security-Policy (only the app's own scripts, no eval), every value drawn on screen is escaped, restored backup files are checked field by field before use, the Gemini key is encrypted with the Android Keystore, and release builds are never debuggable.

## Build it yourself
Push to `main` and GitHub Actions runs the engine tests, builds the APK and publishes a release. Locally: Android Studio (JDK 17, SDK 35), Gradle 8.9, `gradle :app:assembleRelease`. Run the engine tests with `bash tests/run.sh` (Node 20+).

Project layout:
- `app/src/main/java/...` Android shell: share receiver, WebView host, HTTPS fetches, on-device OCR, Gemini video upload, location, proximity alerts, atomic data file.
- `app/src/main/assets/www/` the app itself (HTML/CSS/JS): `js/engine` (links, post reading, extraction, matching, AI, pipeline), `js/ui` (map and screens).
- `tests/` Node tests for the engine and the full share-to-pin pipeline.
- `tests/device/` the emulator check: GitHub installs the debug build on an Android emulator, shares real TikTok, YouTube, Instagram and Facebook posts to it, and saves screenshots, the resulting map data and a pass/miss report as the `device-results` artifact and on the `device-results` branch.
- Signing: release builds are signed only with your private key from the `SFR_KEYSTORE_B64` and `SFR_KEYSTORE_PASSWORD` repository secrets; CI stops if they are missing. There is no shared fallback key any more. Debug builds use the standard per-machine debug key, are debuggable, and are only for the emulator test: never install `debug-apk-test-only` on a real phone.

### Tour discovery
Browse food categories, regions and states; search names, dishes and addresses across the full offline catalog. Near me combines distinct venues across tours and labels city-center estimates separately from actual cached coordinates. Favorites and visit progress are saved locally and backed up.

### Custom tours, map and recommendations
Create a tour under My tours, add stops from the catalog, reorder or remove them, and share the itinerary. Visit history follows the original catalog stop. Combined map uses only real cached coordinates, and never saves catalog pins to your personal map automatically. For you uses local saved food interests, favorites and known/estimated nearby distances; no external AI service is required.

### Portable tours and map cleanup
Export a tour from its detail page and import it under My tours on another device. Only catalog references and the tour title are exchanged; this is not live synchronization. Under You, review exact duplicate restaurants before merging. Unresolved coordinates remain unpinned.

### Import Google Maps saved lists
Use https://takeout.google.com/ to download your Saved data. Extract the archive and select the CSV for a food list, or Maps (your places)/Saved Places.json, through You → Import Google Maps. Import retains original links and does not use map viewport coordinates as restaurant pins. Smart search accepts simple requests such as `find pie within 35 miles` or `BBQ in Virginia`.

### Mixed personal and catalog tours
Add a saved restaurant to a custom tour. Exporting a mixed tour requires confirmation and shares only selected names, addresses and dishes plus catalog references. Import previews the itinerary, reuses existing matching saved places and adds unresolved addresses without fabricated coordinates. No live cloud synchronization is required.
