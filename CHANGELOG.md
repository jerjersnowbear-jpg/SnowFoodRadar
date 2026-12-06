# Changelog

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
