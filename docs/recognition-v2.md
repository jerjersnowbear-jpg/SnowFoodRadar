# Crave Radar Recognition Engine 2.0

This version preserves the app ID, signing configuration, matching preferences, saved map, and original notification behavior.

## Implemented
- Faster explicit-address path for readable link-only posts; existing post metadata remains accessible.
- Separate local caption, location-tag, OCR, transcript and optional AI evidence. Corroborated source evidence is stored with candidates. Ranking scores are not measured probabilities.
- Adaptive visual recognition: up to 20 distinct frames, coarse first followed by gap scans, bounded by the original time limit. Early stop after a street clue and four unchanged scans.
- Optional offline English Vosk 0.3.75 speech processing for attached video files. In You > Settings, download the open Vosk English model (approximately 40 MB). The model is installed in private no-backup storage using HTTPS, bounded extraction and validation. PCM is decoded and downmixed locally, then converted to 16 kHz. No microphone permission or audio upload is added.
- Saved user corrections, previous names/aliases, local contacts, existing food tours, and optional regional restaurant JSON/GeoJSON packs. The regional pack can be imported via settings, validated and used locally. The imported data is not independently verified operating information. Food tour coordinates are only used if sourced coordinate evidence exists.
- Local and online candidate merging, branch disambiguation, and a user-visible reason for matches. Local-only candidates without exact address evidence are marked guesses, and Balanced/Verify retain stricter behavior.
- Regression and synthetic evidence tests. Real recognition accuracy is not represented as a measured percentage.

## Remaining / release gates
- A production-grade visual logo classifier needs correctly licensed, labeled logo exemplars and a trained/validated model. Wordmark OCR and known aliases are available now; no fake visual logo classifier is included.
- No national Overture extract is bundled: regional data import is optional and must be populated from a permitted Overture extract. See [Overture Places guide](https://docs.overturemaps.org/guides/places/). Do not scrape business listings or overflow public Photon capacity.
- Link-only locked/private posts still require content available to the device or an attached file. Speech only processes a file shared by the user.
- Android SDK compilation, signed upgrade tests, emulator tests, and real-device transcription with the optional downloaded model remain mandatory. On an actual device, check model install/remove; attach video-only, audio-only clues and mixed evidence; verify the app still maps exact addresses when the phone is offline using a previously populated pack; check wrong-city/chain cases.
- Independently label and evaluate 500 real restaurant posts (include inaccessible links, non-food, multi-location chains and multiple venues). Record precision, correct-branch rate, unresolved rate and duration. The 500 synthetic cases in the automated suite test invariants only. They are not real-world accuracy validation.

Official project references: [Vosk Android](https://alphacephei.com/vosk/android), [Vosk English models](https://alphacephei.com/vosk/models), [ML Kit OCR](https://developers.google.com/ml-kit/vision/text-recognition/v2/android), [Overture Places](https://docs.overturemaps.org/guides/places/).
