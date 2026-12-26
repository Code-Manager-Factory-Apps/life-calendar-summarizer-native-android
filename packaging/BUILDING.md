# Platform packaging notes

These overlays are intended to be merged with the shared Tauri v2 configuration using the CLI `--config` option. They set platform bundle details and all point to the original icon set in `src-tauri/icons/`. The native project must be initialized from the app root with the Tauri v2 CLI before packaging; generated Android and iOS projects belong under `src-tauri/gen/`.

| Target | Runner | Release output | Signing references |
| --- | --- | --- | --- |
| Android | Linux or macOS with Android SDK/NDK | APK and AAB | `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` |
| iOS | macOS with Xcode | Archive and IPA | `APPLE_TEAM_ID`, `APPLE_SIGNING_IDENTITY`, `APPLE_PROVISIONING_PROFILE` |
| macOS | macOS | DMG | Apple signing identity and notarization profile |
| Windows | Windows | NSIS installer | `WINDOWS_CERTIFICATE_PATH`, `WINDOWS_CERTIFICATE_PASSWORD` |
| Linux | Linux | provisional AppImage | none |

Signing values must be provided by the release runner's protected secret store. No credentials or generated signing material belong in source control. Android and Apple file selection uses OS document pickers, so the app does not declare broad calendar or storage access permissions.
