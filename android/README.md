# CertiDesk Android

Open this directory in Android Studio. Configure Gradle to use JDK 17 and use SDK Manager to install **Android SDK Platform 36**, **Android SDK Build-Tools 35.0.0** and **Android SDK Platform-Tools**. Set the SDK path through Android Studio, or create an untracked local.properties with a line such as sdk.dir=C:/Users/you/AppData/Local/Android/Sdk.

## Firebase and backend

In the existing CertiDesk Firebase project, register Android package **certidesk.sbci.online** and place its Android google-services.json in **android/app/**. Use the Firebase Console's Android configuration for this package. The web Firebase config cannot substitute for it. Keep the file local. The build can compile without the file, but the sign-in screen will report that Firebase is unconfigured until a correctly configured build is installed.

The application uses the existing HTTPS origin and exchanges a Firebase ID token for the existing CertiDesk session and device-session cookies. The backend must deploy **/api/mobile/v1/overview** before the native dashboard can load. If the production session cookie name differs from cd_session, update the app build constant to match. Set a new server-only SUPER_ADMIN_SECRET_CODE before deploying the server change. Enter that code at sign-in and keep it out of build files and source control.

Student email recovery relies on the address configured in Firebase. Students assigned internal addresses should contact their institute. Firebase Admin credentials and payment secrets belong on the backend.

## Commands

From PowerShell inside android/:

    .\gradlew.bat clean
    .\gradlew.bat assembleDebug
    .\gradlew.bat testDebugUnitTest
    .\gradlew.bat lintDebug
    .\gradlew.bat assembleRelease bundleRelease

Debug output is under app/build/outputs/apk/debug. Supply CERTIDESK_SIGNING_STORE, CERTIDESK_SIGNING_ALIAS, CERTIDESK_SIGNING_STORE_PASSWORD and CERTIDESK_SIGNING_KEY_PASSWORD as local environment variables for signed release artifacts. Keep keystores outside the repository.

See [development status](../ANDROID_DEVELOPMENT_PROGRESS.md) for implementation and verification scope.
