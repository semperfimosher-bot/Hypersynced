# HyperSynced Android

This is the beginning of the native Android client. It is a Kotlin/Jetpack Compose application, not a WebView wrapper.

## Current foundation

- Native Compose sign-in and account creation screens.
- Uses the existing HyperSynced API at `https://api.hypersynced.app`.
- Uses the same `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`, and `/users/me` API routes as the browser client.
- Stores the access token and refresh cookies in encrypted app-private preferences.
- GitHub Actions builds a debug APK, runs unit tests, runs Android lint, and publishes the debug APK as a workflow artifact.

The app does not create a second account system or require a backend schema change.

## Open on Windows

1. Install Android Studio: https://developer.android.com/studio
2. Clone the repository and check out `integrate-android-os-compatibility`.
3. Open the repository's `android` folder in Android Studio.
4. Allow the Gradle sync and Android SDK 36 installation to finish.
5. Create an Android emulator in Device Manager or connect an Android phone with USB debugging enabled.
6. Select the `app` run configuration and press Run.

The included `gradlew.bat` bootstraps the pinned Gradle 8.13.2 distribution on first use. Android Studio and Gradle require a JDK 17-compatible environment.

## Build from PowerShell

From the repository root:

```powershell
cd android
.\gradlew.bat assembleDebug
.\gradlew.bat testDebugUnitTest
```

The debug APK is written to `android\app\build\outputs\apk\debug\app-debug.apk`.

## GitHub Actions

The `Android app` workflow runs for changes to this directory on this branch and for pull requests. It uploads `app-debug.apk` as the `hypersynced-android-debug` artifact. This is a testing APK, not a signed public release.

## Next native milestones

1. Native home, search, library, playlists, and profile screens backed by the current API.
2. Media3 playback service and lock-screen / notification controls.
3. Offline downloads, artwork/audio cache, and background synchronization.
4. Android-specific polish, accessibility, battery/network behavior, and signed APK releases.

No production deployment, database migration, or website APK link is changed by this Android foundation.
