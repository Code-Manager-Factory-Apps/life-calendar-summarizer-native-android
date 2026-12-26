# Android packaging

The app imports user-selected ICS, CSV, TXT and Markdown files through the system document picker. It does not request broad storage, calendar, contacts, camera or network permissions. Keep the generated manifest free of `READ_EXTERNAL_STORAGE`, `MANAGE_EXTERNAL_STORAGE` and calendar access declarations. The user-selected URI is the only file access granted to the app.

The ready-to-copy Android resources are in `res/`: adaptive foreground, paper-colored background and splash artwork. Copy them into the generated Android app module resources after `tauri android init`; keep Tauri bundle icons pointed at the canonical files in `src-tauri/icons`.

For release signing, inject `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` in the build runner. Keep values in runner secrets, never in this repository. Produce APK and AAB release artifacts from the same signed build configuration.
