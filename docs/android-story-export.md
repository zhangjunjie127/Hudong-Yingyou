# Android Interactive Story Export

## Current availability

The general Android APK, Google Play, domestic Android stores, and PICO APK are
currently marked **Not supported yet** in the export UI. Their export controls
are disabled, and the daemon rejects direct build requests. Although Android
build code and the package workflow are documented below, users currently must
not rely on them: the required Android SDK and Build Tools are not prepared
automatically. These targets will remain paused until the build can run without
manual toolchain installation.

The planned Android package is an independent application. Its APK/AAB includes
the published web player and all media; playback uses the Android System WebView
and does not open PICO Browser. PICO WebXR remains a separate, supported export.

## Export types

- **APK** would build a locally signed release installer for device testing and
  Android stores that accept APK uploads.
- **AAB** would build a locally signed Android App Bundle for the Google Play
  submission flow.
- **Story content update** would export a signed ZIP containing only
  `manifest.json`, `playable.json`, and `assets/media/`. Copy it to the phone,
  open the installed story app, and choose **Import content update**. The app
  checks the application ID, signing certificate, allowed paths, file sizes,
  and SHA-256 hashes before switching content. A failed import leaves the
  previous content intact. **Restore original content** removes the imported
  overlay and returns to the files bundled in the installed app.

Content updates do not update the player code. Install a newer APK/AAB to
update player behavior.

## Local build requirements

The first full-package build needs Java 17, Gradle 8.13, Android SDK Platform
36, and Android Build Tools 36.0.0. Install the SDK components with Android
Studio's SDK Manager and set `ANDROID_HOME` or `ANDROID_SDK_ROOT`. The Gradle
Android plugin is resolved from Google's Maven repository on the first build.
These tools are not bundled with puteng game.

The package name is generated deterministically per project and stays the same
across APK, AAB, and content-update builds. The Android `versionCode` advances
after each successful APK/AAB build. Content-update exports do not advance it.

## Signing and store limits

A release keystore and its local credentials are created once per project in
the app's data directory under `android-signing/`. Both full packages and
content updates use that identity. Keep the application's data directory
backed up as a pair; losing the keystore or its credentials prevents signing
compatible future releases and content updates. Never share that directory
publicly.

The generated AAB is signed with this local key as its upload key. Google Play
App Signing may use a separate app-signing certificate for APKs delivered to
users. Consequently, a Play-installed app and an APK installed from another
store can only replace one another when the stores deliver builds signed with
the same app-signing certificate. The tool cannot guarantee this store-level
configuration or application review approval.

If Android export is enabled in a future release, it will build artifacts
locally. Developer accounts, store listing details, privacy declarations,
content ratings, policy checks, upload, and review remain separate steps.
Verify each store's current submission rules before release.
