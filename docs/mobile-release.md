# Mobile apps and PWA release guide

AutoGrant AI has two phone paths:

- **PWA (Progressive Web App):** people can install the live website from a mobile browser.
- **Native apps:** a Capacitor 9 shell loads the live site at
  `https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev` and adds phone features.

## What is in the repository

| Path | Purpose |
| --- | --- |
| `capacitor.config.ts` | App ID `ai.autogrant.app`, name `AutoGrant AI`, live URL, splash and status bar settings. |
| `ios/` | Xcode project, icons and splash, `Info.plist` permission text, `PrivacyInfo.xcprivacy`. |
| `android/` | Android Studio project, adaptive and legacy icons, splash, manifest permissions, notification icon. |
| `mobile-shell/` | Local files bundled in the native app. `offline.html` is the native offline fallback. |
| `public/manifest.webmanifest` | PWA name, colors, icons and shortcuts. |
| `public/sw.js`, `public/offline.html`, `public/icons/` | PWA service worker, offline page and icons. |
| `src/lib/native/` | Platform detection, file save/share, deadline reminder logic and local notifications. |
| `src/components/autogrant/NativeBridge.tsx` | Splash hide, status bar, network banner, external links and PWA service worker. |
| `src/components/autogrant/PhoneRemindersPanel.tsx` | Settings panel for local deadline reminders. |
| `assets/icon.svg`, `scripts/generate-mobile-icons.mjs` | Brand monogram source and icon generator. |

## Phone features

- **Local deadline reminders.** In Settings, the applicant taps **Turn on phone reminders**.
  The app asks for notification permission. It sets a local notification at 9:00 AM local
  time on 7, 3 and 1 day before each saved closing date. It skips opening days and past
  dates. It updates when saved closing dates change. Reminders are local to the phone.
  There is no email or push notification server.
- **Save and share files.** Calendar (.ics), pipeline CSV/Markdown, proposal TXT/PDF and
  the application ZIP use the phone share/save sheet. The web app keeps browser downloads.
- **External links.** Links to other websites open in the phone browser. Links inside
  AutoGrant stay in the app.
- **Location.** The location button uses the native geolocation plugin. The app asks for
  permission only when the applicant taps the button.
- **Offline.** The app shows a plain banner when the phone loses internet. If the page
  cannot load, it shows a local **No internet** page with a **Try again** link.
- **Sign-in.** Email and password sign-in works in the app. Google and Apple sign-in
  buttons are hidden in the native app until OAuth deep links are set up. Do not show them
  in the WebView without that setup, because providers block embedded login pages.
- **PWA.** The service worker caches only static shell files and icons. It never caches
  authenticated pages, server functions, `/api/`, `/storage/` or other sites.

## Current status

The iOS and Android projects, icons, splash screens, permissions and native code were
generated on a Linux machine. They were **not built, signed or tested on a phone** here.
This machine has no Xcode, macOS or Android Studio/JDK. Complete the build, device tests,
store listings and submissions on your own development machines.

## Before the first upload

1. Confirm that `ai.autogrant.app` is available in App Store Connect and Google Play
   Console. An app ID cannot be changed after the first upload. If you need a different
   ID, edit `capacitor.config.ts`, update the Xcode bundle identifier and Android
   `applicationId`, then run `bun run mobile:sync` before your first upload.
2. Install the prerequisites:
   - **iOS:** a Mac with a current Xcode, an Apple Developer Program account, and a
     signing team.
   - **Android:** a current Android Studio with SDK Platform 37, JDK 21 (Capacitor 9 uses
     Java 21), and a Google Play Console account. The generated project uses minSdk 26
     and targetSdk 37. Check the current Play target API requirement.
3. Run these commands from the repository root:

   ```bash
   bun install
   bun run mobile:sync
   ```

   Other useful commands:

   ```bash
   bun run mobile:icons    # regenerate PWA and Android legacy launcher icons
   bun run mobile:assets   # regenerate iOS/Android icons and splash, then icons script
   bun run mobile:ios      # open the iOS project in Xcode
   bun run mobile:android  # open the Android project in Android Studio
   ```

   `mobile:assets` needs the `ios/` and `android/` folders to exist. It overwrites native
   icon and splash files, so check them visually after you run it.
4. Review `ios/App/App/Info.plist` permission sentences and the Android permissions in
   `android/app/src/main/AndroidManifest.xml`. Keep them only for features you use.

## iOS release steps

1. Run `bun install`, `bun run mobile:sync`, and `bun run mobile:ios` on a Mac.
2. In Xcode, open the **App** target, then **Signing & Capabilities**. Choose your team
   and confirm the bundle identifier is `ai.autogrant.app`. Set version `1.0.0` and build
   `1` (increase the build number for every upload).
3. Test on a real iPhone and in the simulator:
   - Splash screen and app icon.
   - Create an account or sign in with email and password. Confirm the email link opens
     in the browser, then return to the app and sign in.
   - Settings > **Turn on phone reminders**. Allow notifications. Save a grant closing
     date and confirm reminders appear in Settings. Check that turning reminders off
     clears them.
   - Download .ics, proposal TXT/PDF, tracker CSV and an application ZIP. Confirm the
     share/save sheet opens and the file saves.
   - Tap an outside funder link. Confirm it opens in the phone browser.
   - Turn on airplane mode. Confirm the offline banner or offline page shows.
   - Tap the location button in onboarding or Settings. Confirm the permission prompt
     and location fill work.
4. In Xcode, choose **Product > Archive**, then **Distribute App > App Store Connect**.
   Upload the build. Add it to TestFlight and test it on a real device.
5. In App Store Connect:
   - Create the app with bundle ID `ai.autogrant.app` and name `AutoGrant AI`.
   - Set the privacy policy URL to `https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/privacy`
     and add a working support URL.
   - Add the iPhone screenshots that App Store Connect asks for. The generated iOS target
     supports iPhone and iPad, so add iPad screenshots if you keep both device families.
   - Complete **App Privacy** with the data the live product actually collects. Review
     account details, business profile, Vault documents, AI inputs, usage analytics and
     diagnostics. Do not copy old labels without checking the live data flows.
   - Complete age rating and export compliance. `ITSAppUsesNonExemptEncryption` is set to
     `false` in `Info.plist` because the app uses standard HTTPS and OS encryption only.
     Confirm this matches your release.
   - Add **App Review Information** with a working demo account in App Store Connect.
     Use a dedicated review account, not a personal account. Never put its password in
     this repository.
   - In the review notes, explain the native features: local deadline reminders, native
     file share/save, system browser links, native location and offline handling. State
     that the app needs an account to save drafts and Vault files.
6. Apple may question hybrid apps that load a website (Guideline 4.2, minimum
   functionality). The native features above help, but this is a real review risk. If
   Apple rejects the app, the next options are more native features or bundling more of
   the app inside the native shell.

## Android release steps

1. Run `bun install`, `bun run mobile:sync`, and `bun run mobile:android` on a machine
   with Android Studio and JDK 21. Let Gradle sync. Confirm SDK Platform 37 is installed.
2. Test on an emulator and a real Android phone:
   - Splash screen, app icon and notification icon.
   - Email/password sign-in.
   - Settings > **Turn on phone reminders**. Allow notifications on Android 13 and newer.
     Confirm reminders are set and that turning them off clears them.
   - Save and share .ics, TXT/PDF, CSV and ZIP files.
   - External links open in the phone browser.
   - Airplane mode shows the offline banner or offline page.
   - The location button asks for permission and fills the form.
3. Create an upload keystore once. Keep it outside the repo and back it up. For example:

   ```bash
   keytool -genkeypair -v -keystore ~/keys/autogrant-upload.jks \
     -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

4. Build a signed Android App Bundle (.aab) in Android Studio (**Build > Generate Signed
   App Bundle / APK > Android App Bundle**) or with Gradle. Do not commit the keystore,
   passwords or key properties. Save the upload key. Play App Signing manages the
   distribution key.
5. In Google Play Console:
   - Create the app with package name `ai.autogrant.app`, name `AutoGrant AI` and free
     price (check this matches the live product).
   - Complete the store listing: short and full description, screenshots, feature
     graphic (1024 x 500), and a 512 x 512 PNG app icon.
   - Set the privacy policy URL to the `/privacy` page above.
   - Complete **App access** with a demo account email and password entered in Play
     Console only.
   - Complete **Ads** (the app has no ads), content rating, target audience, and **Data
     safety**. Review the real data flows before answering: account email, name, business
     profile, documents, AI inputs, usage analytics and diagnostics.
   - Declare permissions truthfully: notifications for local deadline reminders, and
     location for the optional address lookup. The app does not request background
     location.
   - Upload the App Bundle to **Internal testing** first. Add testers, install from the
     Play test link, and repeat the device checks above.
   - New personal Play developer accounts often must run a closed test with testers
     before production access. Check the current rule in Play Console and start testing
     early. Promote to production after the tests pass.

## PWA notes

- After a Cloudflare Worker deploy, check that `/manifest.webmanifest`, `/sw.js`,
  `/offline`, `/icons/icon-192.png` and `/icons/icon-512.png` return 200. Cloudflare serves
  `public/offline.html` at the clean URL `/offline` and redirects `/offline.html` there.
- The service worker registers on the production website only. It does not register
  inside the native app or local development.
- If you change the service worker cache files, increase the cache version in
  `public/sw.js`.
- On iPhone Safari, use **Share > Add to Home Screen**. On Android Chrome, use **Install
  app** or **Add to Home screen**.

## Updates and maintenance

- Web changes deploy to the Cloudflare Worker. Native apps load those changes on the
  next open, so you do not need a store release for web-only changes.
- After adding or removing a Capacitor plugin, changing `capacitor.config.ts`, or
  changing native permissions/icons, run `bun run mobile:sync` and release a new app
  build. Increase the iOS build number and Android `versionCode`.
- Native social sign-in stays hidden until you add deep links. To add it later:
  1. Configure Supabase redirect URLs for the app's callback.
  2. Add iOS universal link or custom scheme entitlements and Android intent filters.
  3. Remove the `nativeApp` hide rule in `AuthScreen.tsx`.
  4. Test Google and Apple sign-in on real devices.
- Never commit signing keys, keystores, API keys, store passwords or `.env*` files.
  Remove test secrets from screenshots before upload.
