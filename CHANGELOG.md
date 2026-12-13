## 1.9.4

- Retry delayed driving scans on the latest fresh fix, including when stopped at a second destination. Refresh larger passive zone sets from Android passive fixes.
- Serialize radar setup, explain exclusions, and show up to ten recent posts. Disabling alerts clears local radar history and cooldowns.

## 1.9.1

- User-started foreground driving radar scans all eligible saved pins, with wider alert ranges, liked destinations, permission diagnostics and shorter successful-notification cooldown. Passive geofences cover up to 100 nearby pins. Location remains local; stop via persistent notification.

## 1.9.0

- Personal saved restaurants in custom tours, with importable mixed itineraries after explicit approval; omit private metadata and coordinates.
- Backup merge remaps duplicate video IDs, repairs bidirectional links and retains local notes. Erase also clears tour history and caches.

## 1.8.0


- Import Google Takeout Saved CSV and Saved Places GeoJSON with explicit confirmation, retained notes, list membership and original links. No network geocoding or automatic location guesses during import.
- Offline smart search for explicit distance, state and unvisited filters.

## 1.7.0

- Offline coordinate evidence pack and maintainer import tool; reject mismatched identities, invalid coordinates, centroids and conflicting evidence. Empty until actual sourced point data is supplied.

- Regular opening-hour filters for documented weekly schedules. Unknown, conflicting and stale records never qualify as scheduled open. Explicit destination-local weekday/time, with holiday and live-status caveats.

## 1.6.0

- Review and merge exact duplicate restaurant records while preserving links and history.
- Export/import catalog tours as portable files, separate from private maps and visit data.
- Reject contradictory ZIP codes and known-city coordinates, including old cached tour points.
- Locate filtered catalog addresses in limited user-triggered batches; unresolved venues retain their addresses.

## 1.5.0


- Weekend itinerary generator based on known coordinates, estimated driving time, meal duration and return trip; save into custom tours.
- Full-catalog road-trip corridor discovery, with optional user-configured HTTPS OSRM routing and explicitly labeled straight-line fallback.

## 1.4.0

- Combined map for matching tour stops with exact cached coordinates only; return to the original tour stop without saving it to your personal map.
- Create, rename, reorder and delete custom tours from catalog stops; preserve original evidence and shared visit progress.
- Local food-interest recommendations and custom tour backup/restore.

## 1.3.0

- Unified tour and stop discovery across 200 tours and 6,000 entries, with food categories, region/state filters, favorites, progress and evidence sorting.
- Nearby results deduplicate venues and distinguish approximate city-center distances from saved coordinates; resolve addresses in small batches.
- Favorites survive backup and restore.

## 1.2.2

- Explicit source addresses cannot be replaced with contradictory foreign or wrong-city matches, including in Best Guess mode.
- Automatically repair existing contradictory address-backed guesses in place; preserve saved data and original address.
- Normalize cardinal street directions in address matching.

## 1.2.1

- Pin the established private APK signing certificate in CI.
- Increase Android version codes and derive subsequent CI codes from the run number.
- Require actual signed in-place installation directly over published 0.5.3 build 15, plus the 1.0.0 to 1.2.0 upgrade chain, before releasing.

## 1.2.0

- Import 32 independent tour-stop assessments; label the remaining entries as not independently rechecked. Preserve original evidence and new findings separately.
- Add Android UI tests for tour loading, tour detail, visit tracking and matching preference persistence.
- Fail the release gate on missing shares, unexpected results, CSP violations, encryption failures or app crashes. Publish only after engine and emulator gates pass.

## 1.1.0

- Three user-selectable restaurant matching modes: Best Guess, Balanced, Verify All.
- Tour coordinate caching, nearest-stop ordering, multi-stop Google Maps directions, and visible source age.
- Attach screenshots/videos to an unreadable post for on-device text reading; no login-wall bypass.
- Persist successful map-search results for offline recovery, with a 90-day maximum age.

# Changelog

## 1.0.0 (December 2026): security and presentation hardening
Includes everything in 0.6.0 (food tours).

Security and privacy
- Every saved ID drawn into the interface is escaped. Restored backup files are checked field by field (IDs, statuses, coordinates, links, cuisines) and settings are no longer restored from a file, so an edited backup cannot inject markup or code or change the place-search server.
- Content-Security-Policy on the interface: only the app's own scripts run, no inline scripts and no eval; network access from the page is limited to the map tiles.
- Device-test scripts (debug builds only) are now run by the Android side, so the page no longer contains an eval hook.
- The Gemini key is encrypted with an AES-256-GCM key held in the Android Keystore. Keys saved by older versions are encrypted the first time they are read.
- Place search receives your rough area (rounded to about 1 km) instead of your position to about 11 m. Map-link coordinates (the restaurant's own position) stay precise.
- Instagram/Facebook in-app sign-in is hidden by default (`js/config.js`); anyone already signed in can still sign out.
- Spreadsheet export: cells that start like a formula are exported as plain text.
- Removed the shared signing key and its built-in password from the repository; CI now fails instead of falling back to it, checks that the release APK is not debuggable, and labels the debug APK as test-only.

Asks you to check less
- New "Ask me less" setting, on by default: when the app isn't sure (two close matches, several far-apart places with the same name, a partial name match, or a place the map doesn't tag as food), it pins the most likely one instead of asking. Among near-ties, the one closest to the post's city or your rough area wins.
- A partial address with no city (like "1213 U St NW") uses your rough area to choose; a unique address far away (a travel video) is still found. If the address can't be placed but the name can, it pins the best name match.
- Every best guess says so on the spot's page ("Best guess. Not the right place?") with a one-tap Change to the runners-up, or Move pin.
- It still asks when nothing returned looks like the restaurant, or when the video is a home recipe. Turn the setting off to be asked as before.

Easy to read and tap (tested for older users)
- Body text is 17px and nothing a person has to read is smaller than 14px (before, 76% of text was 12 to 13px).
- Every button is at least 48px tall, Android's minimum touch size (before, most were 34 to 38px); map pins are 48px.
- The three map buttons say what they do: Heat map, Show all, Me.
- The Inbox tab is now called Videos; "Rescue old saves" is "Add old saves"; the hidden ⋮ menu on each video is a "More…" button; the free/AI note is in plain words.
- Pins no longer carry an unexplained number badge (the spot's page says how many videos saved it).
- Short messages stay up 5 seconds and close with a tap.
- At the phone's largest text size, button rows wrap, the passport numbers drop to fewer columns, map button labels wrap, and tab labels never run into each other.
- The welcome screen scrolls on small phones instead of being cut off, explains how to pin the app in the share menu, and the offline note no longer covers its buttons.

Reliability and polish
- A phone step that never answers (on-device text reading, page reading, a slow site) can no longer freeze the share queue: automatic steps now have time limits, after which the share continues with what it has. The emulator test caught a cover-text read that stalled every share behind it for 8 minutes.
- Map pins no longer blink when a new spot lands; only changed pins are redrawn. Pins can be reached with a keyboard or switch access.
- Small text and the dim color now meet WCAG AA contrast (4.5:1) on every panel; nothing is smaller than 12 px apart from the map attribution and badges.
- Restoring a backup by merging now also brings over lists the phone does not have yet. Food tour stops saved to the map (with their tour and evidence links) and tour visit progress come back with a backup; tour progress is the only setting a backup file can carry.
- The privacy note in Settings explains the rough-area search and Gemini's free-tier terms.
- Version 1.0.0 everywhere (the place-search user agent still said 0.5.2); a test now keeps them in step.

## 0.5.2 (December 2026): tested on a real Android build
Every change here came from sharing real food posts to the app on an Android emulator in CI. The last run: 9 of 9 links behaved as expected.
- TikTok: reads the place tagged on the video (name and address), the caption and the cover from the public page when TikTok's preview comes back empty.
- Covers: on-screen text is read on the phone, including the classic title card (restaurant name over the city). The text-reading module is requested when the app opens, so it is ready by the first share.
- Chains: when every branch is in one area, the best-known branch is pinned and a "Change" button on the spot lets you switch. A post that names the street or is tagged at a branch pins that branch. Later videos join the existing pin.
- Sign-in walls and "page not available" pages are never read as the caption. Those posts wait in "Needs your eyes" as unreadable, with "Read it from the post", instead of being marked not food.
- Recipes: steps like "Heat oil" are no longer read as restaurants; a copycat recipe asks once, about the real restaurant only, even when the post is tagged with a city.
- Fewer false names: "DC's Iconic Half-Smoke" style phrases and partial names inside a fuller name are dropped; schools and offices are left out of the pickers.

## 0.5.1 (December 2026): fixes from the first review
- Instagram and Facebook: hidden browser-view reading when a plain fetch gets no caption; Instagram tagged locations used as the restaurant; Facebook public embed text; optional in-app sign-in; "Read it from the post" on every check.
- Free reader handles real captions better: Title Case titles ("At Ben's Chili Bowl"), possessive names, numbered top-N lists, plural dishes, trailing city names ("Astro Doughnuts DC").
- Home recipe / copycat videos are no longer auto-pinned.
- Fixed: a video shared together with an already-saved link was never read.
- Signing moved to a private key in repository secrets.
- New emulator test in CI: real links shared on a real Android build, with screenshots and a report.

## 0.5.0 (December 2026): rebuilt end to end
- New architecture: a small native Android shell plus the app interface in a WebView, so the full UI could be built and tested in a browser before compiling.
- Share a link and it pins itself: TikTok and YouTube oEmbed, Instagram public embed, Facebook and web page tags, short links resolved (vm.tiktok.com, fb.watch, instagram.com/share, maps.app.goo.gl).
- Restaurant finder rewritten: 📍 tags, "ate at" phrases, business handles, capitalized venue names, sign text, city hashtags; then OpenStreetMap search through Photon with ranked scoring and automatic pinning when the match is clear.
- Optional Gemini AI: reads captions and covers; watches shared videos (streamed from the phone, up to 19 MB).
- Review flow: ranked options, search, Google Maps fix, drop a pin, hint and retry.
- One pin per restaurant across many videos, with merged dishes and a hype count.
- Real street map (OpenFreeMap vector tiles) with night and day looks, clusters, heat map and offline fallback.
- Nearby: distance list, Surprise me, Along a drive, and proximity notifications.
- Food passport, lists, ratings, notes; JSON backup and restore, KML and CSV export.
- Replaced the Android Geocoder: Google's terms do not allow its results on a non-Google map, and OpenStreetMap search finds businesses by name better.
- Removed the offline Vosk speech model download (it was never built or tested); speech is now handled by Gemini when a key is set.
- 26 automated engine tests; the Java shell compiles against the Android 35 API.

## 0.4.0 and earlier
Source-only releases (never compiled): share intake, OCR, offline speech, country-outline map, Android Geocoder lookup, multiple videos per pin.
