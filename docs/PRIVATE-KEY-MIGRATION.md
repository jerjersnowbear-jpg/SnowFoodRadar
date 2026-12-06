# Private-key migration (v0.5.2 to v0.6.0)

The owner authorized a one-time signing transition. Legacy shared-key APKs cannot be updated directly by the new certificate.

## Before uninstalling
1. Wait for the validated-private-key artifact and successful emulator job. Do not use a prevalidation APK.
2. In the old app, finish processing posts and open You > Backups > Save backup.
3. Save the JSON to Downloads or another user-controlled folder outside app-private storage. Open the saved file and confirm it contains your restaurants and sources; copy it to a second safe location. Record the counts.
4. Optionally export KML and CSV as secondary records. These do not substitute for JSON restoration.
5. Local cached media, thumbnails, sign-in sessions, and API keys are not guaranteed to survive. Save original media separately; do not include secret values in a shared backup.

## Reinstall and restore
1. Only after the backup and candidate are verified, uninstall the old app.
2. Install the approved private-key APK. In You > Backups > Restore, choose the JSON file. Replace is appropriate for a fresh empty install. Verify the restaurant and source counts, notes, ratings, lists and links.
3. Re-share media where necessary and reconfigure optional credentials if wanted. Keep the backup until the map has been verified.

Future release APKs must use the same private signing key. Do not delete or regenerate it. No secrets are required from the user in chat.

## Release engineering
The approved private SHA-256 certificate is 6fefc6aa8b578da6c47c92a40ab250688537437517e691183720dc23715022d2.
CI rejects missing signing secrets and unexpected certificates. The main workflow does not publish automatically; validated builds are uploaded after emulator checks. Restore tests cover legacy JSON, duplicate IDs and failed writes. Tests are not proof that a particular phone backup has succeeded.
