# ArrowX – Brain Escape

An arrow-escape logic puzzle for Android: endless seeded levels, 13 board shapes, 11 mechanics,
daily and weekly challenges, achievements, unlockable looks and an optional online leaderboard.

## About

ArrowX is a puzzle where you tap arrows to slide them off the board. An arrow can only leave if
the path ahead of it is clear, so the puzzle is finding the right order. Every level is checked by
a solver before you see it, and the game works fully offline.

<p>
  <img src="docs/screenshots/home.png" width="240" alt="Home screen">
  <img src="docs/screenshots/level-22.png" width="240" alt="Level 22, heart-shaped board">
  <img src="docs/screenshots/level-1200.png" width="240" alt="Level 1200, Extreme tier">
</p>

## Look

The default **Paper** theme is a white board with thin navy arrows. An escaping or hinted arrow turns
blue and cleared cells leave a grey dot. The buttons under the board are undo, hint (the badge shows
how many you can afford), grid lines and restart. Darker and coloured themes are under Themes.

## Stack

TypeScript + HTML5 Canvas, packaged with Capacitor 8 (Android 7.0+ / API 24, target API 36).
A 2D puzzle needs no game engine, the same engine code runs on the phone, in tests and on the
leaderboard server, and the download stays small. All art is drawn in code and all audio is
synthesised, so there are no third-party assets to license.

## Layout

| Folder | Contents |
| --- | --- |
| `src/engine` | Rules, solver, level generator, board shapes, difficulty, play session (no DOM) |
| `src/game` | Canvas board renderer, animations, touch and zoom |
| `src/meta` | Save format, rewards, streaks, achievements, cosmetics |
| `src/storage`, `src/net` | Local persistence, leaderboard client with offline queue |
| `src/audio`, `src/platform` | Synthesised sound, haptics, ads |
| `src/ui` | Screens, dialogs, styles |
| `server` | Leaderboard API (Node + built-in SQLite, no dependencies) |
| `android` | Native project |
| `tests`, `scripts` | Unit tests, browser end-to-end test, icon renderer |

## Commands

```powershell
npm install
npm run dev        # play in a desktop browser
npm test           # engine, progression and server tests
npm run e2e        # plays the real UI in Microsoft Edge at many screen sizes (screenshots in test-output/)
npm run server     # leaderboard on http://localhost:8787
npm run android    # build the web app and copy it into the Android project
```

## Building the APK / App Bundle

Needs JDK 21 and the Android SDK (platform 36). On this machine:

```powershell
$env:JAVA_HOME = (Get-ChildItem D:\Android\jdk21)[0].FullName
$env:ANDROID_HOME = 'D:\Android\Sdk'
$env:GRADLE_USER_HOME = 'D:\Android\gradle-home'
npm run android
cd android
.\gradlew.bat assembleDebug assembleRelease bundleRelease
```

| Output | Use |
| --- | --- |
| `android/app/build/outputs/apk/debug/app-debug.apk` | Testing |
| `android/app/build/outputs/apk/release/app-release.apk` | Signed, shrunk, for sideloading |
| `android/app/build/outputs/bundle/release/app-release.aab` | Upload to Google Play |

Install on a phone with USB debugging enabled:
`adb install android\app\build\outputs\apk\release\app-release.apk`

**Back up `android/arrowx-release.keystore` and `android/keystore.properties`.** They are not in
version control. Without them you cannot sign updates with the same key.

## How levels work

* Levels are built backwards: each new arrow is placed with a clear exit past everything already
  on the board, so removing them in reverse order always works.
* Every board is then checked by the solver before it is shown. Removing an arrow can never make
  the rest harder, so greedy solving is exact and a player cannot soft-lock a puzzle.
* A level is fully described by its seed, e.g. `v1:L:137:0` (generator version, level, difficulty
  variant). After two failures in a row the next level gets the easier variant `-1`; after five
  flawless wins it gets `+1`.
* **If you change generation or difficulty code after release, bump `GENERATOR_VERSION`** in
  `src/engine/difficulty.ts` and redeploy the server.

| Levels | Tier | | Mechanic | Introduced at |
| --- | --- | --- | --- | --- |
| 1–10 | Beginner | | Locked and key | 12 |
| 11–30 | Easy | | Frozen | 22 |
| 31–60 | Normal | | Limited moves | 32 |
| 61–100 | Medium | | Hidden heads | 42 |
| 101–200 | Hard | | Numbered order | 52 |
| 201–350 | Very Hard | | One-way gates | 65 |
| 351–500 | Expert | | Spinners | 80 |
| 501–1000 | Master | | Timed | 95 |
| 1001+ | Extreme | | Moving blocks / rotating / layers | 115 / 135 / 160 |

Every 10th level is a challenge level with an extra mechanic. Board size stops growing around
level 3000 so puzzles stay playable on a phone; mechanic mixes and density keep varying after that.

## Leaderboard server

The game is fully offline by default, and the leaderboard screen says it is not set up.
To turn rankings on:

1. Host `server/` somewhere with a **persistent disk** and HTTPS:
   `docker build -f server/Dockerfile -t arrowx-server .` then run with a volume on `/data`.
   (Hosts with temporary disks will lose all scores on restart.)
2. Create `.env.production.local` containing `VITE_API_URL=https://your-server.example`.
3. Rebuild the app.

Set this up **before your first public release**: results are only queued for upload in builds
that have a server URL, and the server expects campaign levels roughly in order.

**Anti-cheat:** the server rebuilds each puzzle from its seed, replays the submitted moves,
rejects illegal or impossibly fast solves and level skipping, and rate-limits requests. It cannot
prove a human made the moves: a determined person could write a solver. Stars and completion
times are reported by the client within those limits.

## Before publishing to Google Play

1. **Ads use Google's test IDs.** Create AdMob units, then set `VITE_ADMOB_REWARDED` and
   `VITE_ADMOB_INTERSTITIAL` in `.env.production.local`, and add `admobAppId=ca-app-pub-…~…` to
   `android/gradle.properties`. Configure a consent message in AdMob for EU/UK users.
   Clicking real ads on your own device can get the account banned, so test with the test IDs.
2. Host `docs/privacy.html` at a public URL, add a support email to it, and have the privacy
   policy and terms reviewed for your country.
3. Complete Play's Data safety form (AdMob and, if enabled, the leaderboard) and content rating.
4. Change `appId` (`com.arrowx.brainescape`) now if you want your own domain; it is permanent
   after the first upload. Check that the name "ArrowX" is free to use.
5. Store art is in `store/`. Raise `versionCode` in `android/app/build.gradle` for every upload.

## Not included

* **In-app purchases** (remove ads, paid themes). These need a Play Console account and products.
  Themes are bought with earned coins, and ads are limited: rewarded only on request, one
  interstitial per six wins, none before level 15.
* Push notifications and cloud save.
