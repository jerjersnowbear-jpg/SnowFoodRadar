# Android Auto nearby alert verification

This change uses Android for Cars App Library 1.7.0 as a point-of-interest app. It does not submit restaurant recommendations as text messages, create ads, or pretend to provide turn-by-turn navigation. Phone notification behavior and the existing app ID/signing are preserved. No new location storage or network service is introduced.

## Release gates

1. Compile the debug and signed release APK / bundle using the existing Android workflow. Verify the signing and upgrade tests still pass.
2. In Google's Desktop Head Unit (DHU), with an appropriate Android Auto test setup, verify Crave Radar appears in the launcher as a POI app.
3. While parked, enable nearby alerts, allow precise location and notifications, and start driving radar. Use a test location close to a saved restaurant. The alert should appear on the phone and as a car notification if the host permits it. Only a driving-radar alert is eligible for high importance; passive alerts are not. The host and car review control whether a heads-up is shown. Tap the car alert and verify the restaurant is first in the list; select it to request navigation on the host.
4. Trigger a second distinct restaurant within three minutes: it may appear in the car notification center without a second pop-up. Verify the same restaurant still obeys the existing cooldown.
5. Disconnect Android Auto; verify mobile behavior still works. Disable nearby alerts or revoke notifications; verify no unsolicited alert is sent.
6. Test the app installed through the intended Google Play testing track with a real car; confirm Android Auto listing and car-specific review before promotion.

The car host controls final notification visibility. A phone notification being logged does not prove it appeared on the car display.

Official documentation:
- https://developer.android.com/training/cars/apps/auto
- https://developer.android.com/training/cars/apps/poi
- https://developer.android.com/reference/androidx/car/app/notification/CarAppExtender
- https://developer.android.com/docs/quality-guidelines/car-app-quality

