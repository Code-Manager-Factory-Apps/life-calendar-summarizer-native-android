# Apple packaging

The app uses the system file importer and does not request Calendar, Photos, Contacts, camera or microphone access, so no privacy usage prompt is declared. `Info.plist` contains app identity only. Imported files remain app-local after selection.

Inject signing configuration through runner secrets: `APPLE_TEAM_ID`, `APPLE_SIGNING_IDENTITY`, `APPLE_PROVISIONING_PROFILE` and `APPLE_NOTARIZATION_PROFILE`. For notarization, store credentials in the runner keychain or a protected CI secret store; do not place certificates, profiles or passwords in source control. Build an iOS archive/IPA on macOS and sign/notarize the macOS DMG on macOS.
