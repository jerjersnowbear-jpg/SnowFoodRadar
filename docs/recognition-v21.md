# Crave Radar 2.1 candidate

## Changes
- Bundled on-device ML Kit OCR, local Vosk speech if its optional model is installed, alternate cover recovery and existing adaptive frame OCR. The emulator OCR check now calls the actual statically imported app OCR and parser, not a relative dynamic import from the injected test script.
- Cached indexes for known names, confirmed aliases and branch phone numbers. A chain-wide domain is not sufficient evidence of a branch.
- Exact OCR wordmark fallback for otherwise unrecognised cover text, requiring city or branch phone corroboration. It is not a visual symbol/logo classifier. It never treats the phone's location as the post's location.
- Merge multiple regional imports up to 50,000 total validated records; reject oversized imports and retain previous records if persistence fails. Preserve supplied source and data release metadata. No live status promise.
- Opt-in Android Auto point-of-interest experience and car-extended nearby notifications. Host controls alert display. Real-car validation still required; see android-auto-verification.md.
- Signed upgrade gate includes the currently published 2.0.0 APK.

## Official open data
Download permitted Overture place GeoJSON extracts for regions using the instructions at https://docs.overturemaps.org/getting-data/overturemaps-py/. For instance, define a bounding box within one state and download the place type:
```sh
overturemaps download --bbox=-77.2,38.7,-76.8,39.0 -f geojson --type=place -o region.geojson
node scripts/prepare-restaurant-pack.mjs ACTUAL_OVERTURE_RELEASE region.geojson packs
```
Use the actual source release identifier. Import the resulting regional JSON files in You > Settings > Regional restaurant data. The converter retains geocoded food records, groups by region and splits the files at 25,000 rows. This is a developer preparation tool, not a claim that nationwide data has been downloaded. The app retains up to 50,000 records total. Place listings must be attributed according to https://docs.overturemaps.org/attribution/ and may be outdated.

## Real recognition benchmark
Create a private JSONL file with one independently labelled post per line. Fields: url (canonical public post), verifiedBy (reviewer), expectedName, optional expectedCity and expectedRegion, and at least one captured evidence field (caption, ocr, transcript, location, pageText). Use real posts, not invented URLs. Run:
```sh
node scripts/recognition-benchmark.mjs labelled-posts.jsonl > evidence-score.json
```
The runner reports name/optional city-state recall, extra candidates, candidate precision, extraction latency, and failures. It exits with code 2 for fewer than 500 posts. This is an evidence-extraction evaluation only, not live video reading or correct-coordinate accuracy. For end-to-end evaluation, separately verify maps against actual addresses and measure processing time and inaccessible-post outcomes. Do not publish a 500-post accuracy figure until this corpus has genuinely been labelled and tested.

## Release status
Keep 2.0.0 public until the 2.1 candidate has passed engine, signed upgrade, and device gates. A 10/10 rating cannot be certified from synthetic tests. Still required: real Android Auto DHU/head-unit validation, independently labelled 500 posts, real offline speech media and logo exemplars/trained model, populated nationwide data with appropriate licensing.
