# SnowFood Radar product requirements

Approved development baseline, December 6, 2026.

## Non-negotiable requirements

- No mandatory paid APIs, tokens or subscriptions.
- No mandatory account registration, advertisements or sale of user data.
- Prefer local AI processing, local storage and automatic backups/recovery.
- Identify restaurants automatically from shared posts, but only place automatic pins when the source evidence sufficiently identifies a unique location. Otherwise require confirmation.
- Nearby restaurant notifications are opt-in.
- Optional family sharing and cloud synchronization require an explicit choice.
- Android Auto and CraveRadar integration must be driving-safe and subject to platform eligibility.

## Implementation order

1. Accuracy and resilience: prevent ambiguous branch selection, inaccurate address matches, mistaken merging, unsafe exports and broken backup relationships. Recover interrupted processing and provide explicitly configured search fallback.
2. Offline speech recognition: transcribe local user-supplied media on Android, retaining the no-API transcript import as a fallback.
3. Evidence-based review: explain why a candidate was found and why a pin requires confirmation.
4. Travel mode: route-aware saved restaurant discovery, food tours and CraveRadar interoperability.
5. Family maps: export/import first, optional synchronization after authentication, access-control and privacy testing.
6. Release engineering: full engine regression suite, Android compilation, emulator/device tests, upgrade preservation, private signing and release checks.

## Current upgrade branch

The 11 changed JavaScript application files are taken from the cumulative accuracy and resilience patch. Their Git blob hashes were matched against the locally tested files. The targeted patch suites contain 29 accuracy checks and 13 resilience checks. Local host checks passed; these are not an Android build or device test. Legacy tests that explicitly expect automatic guesses must be reconciled with the new evidence requirement before merge. Do not bypass failures or publish a release from this branch.

Desktop transcript helper: install FFmpeg and whisper.cpp separately, download a compatible model, and run tools/transcribe-offline.py against an authorized local media file. Import the resulting text into the app. This is not native Android inference, which remains planned.

External services remain optional where possible. Public social media posts may expose only a link, and inaccessible content must be marked for review rather than fabricated. Online place search and detailed maps need internet access unless cached or self-hosted.

## Release gates

- All targeted and existing regression tests pass with the intended new behavior.
- Android build and emulator smoke tests pass.
- Private signing only for releases; verify the approved private certificate on every candidate. The owner authorized a one-time backup/reinstall/restore transition from the legacy shared key on December 6, 2026.
- No claim of in-place upgrade compatibility for legacy installations. Keep old backups and require passing validation before recommending migration.
- Preserve existing restaurant and source data on update. Back up before device tests.
- No mandatory API charges, external synchronization or account creation introduced.
