# SnowFood Radar iOS beta foundation

This branch keeps Android's assets as the single source of truth. It adds a Swift/WebKit host, link/text Share Extension, app-group inbox, native HTTPS requests, foreground location, local data persistence and share-sheet exports. It is NOT a verified TestFlight build. iOS media/OCR, native page rendering/sign-in, file imports, alerts, secure optional AI credentials, and cross-platform regression tests still require implementation or validation. No paid API required for core use.

## Build
Use a Mac or macOS CI runner with Xcode 26+ and XcodeGen (`brew install xcodegen`). Run `bash ios/prepare.sh`, open `ios/SnowFoodRadar.xcodeproj` and select the SnowFoodRadar scheme. For a simulator-only compile use:
`xcodebuild -project ios/SnowFoodRadar.xcodeproj -scheme SnowFoodRadar -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build`

## Signing and TestFlight
Enroll in Apple Developer Program; register both bundle identifiers and the App Group group.com.snowmastered.foodradar in the same team, enable App Groups for both targets, select the development team in Xcode, and create the app record in App Store Connect. Archive for a generic iOS device, validate and distribute to App Store Connect. Use an external TestFlight group, supply beta review information and obtain approval before creating the invitation link. Do not commit certificates or keys. Bundle identifiers and App Group are proposed and must be confirmed available.

## Required beta checks
- Launch with no blank screen, test maps and local JS modules on physical iPhone and simulator.
- Share URLs/text from TikTok, Instagram, Facebook, Safari and Google Maps; open app and verify the queued item is processed once.
- Confirm and edit restaurant addresses, save and relaunch, verify map pins and duplicate handling.
- Deny/allow location; test offline behavior, exports, and safe-area layouts.
- Audit privacy disclosures, required reason APIs, network providers, app icon, accessibility, unsupported features and Apple review requirements.
- Complete media/OCR and other missing native functions or disable unsupported features clearly before inviting external testers.
