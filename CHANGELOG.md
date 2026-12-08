## 0.8.3 Food Tours candidate

- Fifth Tours tab with 12 food categories, curated tour names and descriptions, saved/manual restaurant stops, specific dishes, day grouping, manual and geographic ordering, directions, visit tracking, dish ratings and private notes.
- Share readable itinerary or export/import a clean tour JSON file. Local-only: no public catalog or live collaboration server. Existing backups include tours; snapshots remain independent of saved restaurants.
- Preserve validated interface, signing identity and existing data. Add engine, browser touch and signed APK tour entry checks.

## 0.8.2 confirmed destination candidate

- Existing user-confirmed destinations appear in Added alongside pinned posts, with Directions by address, Watch and Edit. They no longer count toward the confirmation badge or prompt the user again.
- Map offers a shortcut to saved addresses. Automatic coordinate recovery continues separately and retains confirmed textual identity. No fabricated pins.
- Existing database and signing identity retained. Shared map synchronization is not part of this change.

## 0.8.1 recovery candidate

- Give the video link and Add button stable accessibility labels and display inline empty-input feedback. Signed-release touch tests now assert an actual response and persistent sample count instead of assuming Android exposes placeholder text. Capture screenshots, accessibility trees and failure logs.

- Restore the validated 0.7.8 interface after the unvalidated Signature build was reported unresponsive. Preserve package identity, private certificate, schema and TikTok engine; increment version code to 28 for in-place updates.
- Guard startup and prevent hidden overlays from intercepting touches.
- Require real browser touch navigation and actual signed APK touch smoke validation before final distribution. Internal build inputs are clearly labeled.
- Signature UI is retained in Git history for isolated testing, not included in this recovery release.

## 0.7.8 (visual refresh candidate)

- Food-first design system with charcoal/emerald dark appearance and optional warm light appearance.
- Larger existing video covers in Inbox, restaurant details, and Nearby; clear venue headings; calm status treatments.
- Accessible contrast, focus states, improved tap sizes and responsive sheets. Technical import details stay collapsed.
- No recognition engine, geocoder, permissions, signing key or package ID changes. Existing TikTok regression gates remain.

## 0.7.6 (candidate)

- TikTok-only recognition priority: keep named location tags and inline pin/address captions together, including single-word names and missing ZIPs.
- Resolve explicit source addresses before business-directory lookup; automatically save verified address points, with one-tap confirmation for other resolved locations.
- Complete partial streets through exact name/street candidate search without auto-selecting ambiguous branches.
- Reuse resolved coordinates when confirming; prefer the fuller public TikTok caption.

## 0.7.5 (candidate)

- Restore Watch it again as a lightweight secondary action beside the source thumbnail in the simplified review. Open the original post directly without expanding location help or resetting the review.
- Keep Save place as the sole primary action; hide playback for map-only and media-only sources with no original video link.

## 0.7.4 (candidate)

- One Save place action, two editable fields, collapsed recovery options.
- Save named destinations with incomplete addresses; close the sheet immediately after saving and resolve complete addresses without blocking the user.
- Show pending saved destinations in Inbox and test the Android save button.

## 0.7.3 (candidate)

- Retry full-word street directions and types; broaden Virginia provider retrieval if street-name indexing returns no rows without relaxing exact matching.
- Report missing or invalid provider responses and disabled search explicitly.
- Add Buttery Baking House to live lookup validation and require its actual saved pin through the Android native network bridge before distribution.

## 0.7.2 (candidate)

- Resolve alphanumeric house numbers in Virginia and local address point lookups, including split suffix fields.
- Offer a distinct approximate building pin only with explicit confirmation when the suffix cannot be matched.
- Add Old Towne Perks live lookup and four regression tests.

## 0.7.1 (candidate)

- Preserve numeric restaurant names from Google Maps and prioritize explicit selected coordinate queries over map viewports.
- Distinguish selected coordinates from link-only imports; preserve map-link provenance.
- Add direct user-confirmed coordinate entry without a secondary geocoder.
- Add statewide Virginia address-point lookup and live checks for Petersburg and Chesterfield addresses.

## 0.7.0 (candidate)

- Process map links before accompanying preview images.
- Recover Android share text and links from ClipData, HTML anchors and HTTP URI fields.
- Add Paste Google Maps link to the original review for image-only shares.
- Preserve manual correction and optional ZIP improvements.

## 0.6.9 (candidate)

- Allow street, city and state without ZIP; recover ZIP from an exact geocoder result.
- Retain strict checks on supplied ZIPs and street/locality identity.
- Stop routing southern Virginia addresses to Fairfax County.

## 0.6.8 (candidate)

- Editable restaurant name and address for every review, including unreadable screenshots.
- Address-only search uses the independent geocoder rather than business name search.
- Persist Google Maps return target through process restarts and stage returned details before pinning.
- Never accept guessed viewport pins; allow a confirmed selected coordinate or validated street address.

## 0.6.7 (candidate)

- Edit extracted or accepted addresses from the review screen, save and immediately recheck coordinates.
- Preserve original post and per-venue user corrections through subsequent scans. Clear outdated options.
- Normalize full state names, including repeated District of Columbia locality labels.
- Add Bub and Pop's address to live coordinate validation and regression tests.

## 0.6.6 (candidate)

- Recognize Marketplace and additional street suffixes in source extraction and geocoder matching.
- Add Catherine's Restaurant as a live address resolution release gate and add three regression tests.

## 0.6.5 (candidate)

- Add direct DC and Fairfax authoritative address point queries with exact house number, ZIP, street and quadrant validation.
- Handle the documented Good Hope Road renaming and scoped Tysons/McLean locality variant.
- Show provider lookup diagnostics on unresolved saved addresses.
- Require a live coordinate check of all three reported failures before producing the validated APK.

## 0.6.4 (candidate)

- Add Maryland iMAP address-point resolution and a narrowly scoped Pasadena Ritchie Highway alias.
- Retry verified street spelling variants through Photon and Census; reject centroid, wrong house number, ZIP and locality matches.
- Open accepted addresses directly in Google Maps even when coordinates are unavailable.
- Label address-only and interpolated map locations in restaurant details.

## 0.6.3 (candidate)

- Select Use this address directly from an extracted complete source address.
- Persist accepted destinations without inventing map coordinates; show them under Saved addresses in Inbox.
- Retry address geocoding independently and retain accepted addresses through reprocessing.
- Add Flame Japanese Hibachi regression fixtures (synthetic coordinates only).

## 0.6.2 (candidate)

- Parse inline address labels and US addresses without commas.
- Associate a single explicitly addressed restaurant handle with its street address, retaining the original handle and suppressing weak duplicate phrases.
- Use the address locality ahead of regional hashtags and user location; preserve partial street evidence without guessing city, state or ZIP.
- Recheck previously saved captions from the review screen.

## 0.6.1 (candidate)

- Address-first recovery for complete source location tags, including suite and mall addresses.
- Hide conflicting and irrelevant automatic suggestions, including outdated review cards.
- Independent US Census street-address fallback, labeled approximate and requiring confirmation when the business listing is unverified.
- Retry source address and prefill full-address map searches.

## 0.6.0 (development candidate)

- Require unique complete source address and locality for automatic pinning; preserve ambiguous candidates in review.
- Fix one-letter street name recognition, branch deduplication, backup ID remapping and CSV formula injection.
- Persist processing checkpoints, add optional search failover, and import locally generated transcripts without cloud AI.
- Add candidate-only CI, private-signing verification against the supplied v0.5.2 certificate, and stricter emulator state checks.
- Native offline speech recognition remains planned. No public release is implied by this branch.

# Changelog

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
