# Forma

**Forma** is an iPhone app for nutrition, training and body tracking. It is built with Expo (React Native), TypeScript and Expo Router, with Supabase (PostgreSQL, Auth, Storage, Edge Functions) as the backend.

- **Today**: a calorie ring (target − food + optional exercise), macros, water, steps, active energy and the day's workout.
- **Food**:
  - A diary by meal. Entries can be edited, deleted, duplicated and moved.
  - Search of USDA FoodData Central and Open Food Facts, plus barcode scanning.
  - Custom foods, recipes, saved meals, quick add, and copying yesterday's diary.
  - Every value shows its source (USDA / Open Food Facts / You / Estimated).
- **Workouts**:
  - An exercise library of 757 exercises, plus your own custom exercises.
  - Active sessions with set types, a rest timer (with a lock-screen notification), supersets and warm-up ramps.
  - Routines and splits, PRs, history, and per-exercise progression charts.
- **Progress**:
  - Weigh-ins with a 7-day trend and measurements.
  - Private progress photos with comparison.
  - Analytics over 7 days to 1 year or a custom range.
- **Profile**: Mifflin–St Jeor / TDEE goals (changed only when you save), units, English/Arabic (RTL), light/dark, Apple Health, reminders, CSV/JSON export and account deletion.
- **Offline-first**: everything is written to the device first and synced to Supabase when online (last write wins, with soft deletes). The app also works with no account in on-device mode.

> **Status:** not published to the App Store. The app has been built and tested as described in [docs/TESTING_REPORT.md](docs/TESTING_REPORT.md). It has not been submitted to Apple. To put it on your iPhone, follow the steps below.

---

## 1. What you need

| | Needed for | Cost |
|---|---|---|
| macOS is **not** required | EAS builds in the cloud | – |
| Node.js 20+ and npm | building and running | free |
| [Expo account](https://expo.dev/signup) | EAS Build / Submit | free tier is enough |
| [Apple Developer Program](https://developer.apple.com/programs/) | installing on a real iPhone, HealthKit, TestFlight | US$99 / year |
| [Supabase project](https://supabase.com/dashboard) | accounts and cloud sync (optional) | free tier is enough |
| [USDA FoodData Central API key](https://fdc.nal.usda.gov/api-key-signup) | food search through your backend | free |

All keys and where they go are listed in [docs/API_KEYS.md](docs/API_KEYS.md).

## 2. Install and run the checks

```bash
npm install
cp .env.example .env          # fill in later; empty values = on-device mode
npm run typecheck && npm run lint && npm test
```

## 3. Back end (Supabase)

You can skip this section to run Forma in on-device mode (no accounts, no sync). To enable accounts:

1. Create a project at supabase.com. In **Project Settings → API**, copy the **Project URL** and the **anon / publishable key** into `.env`:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
   The anon key is designed to ship inside apps: Row Level Security decides what it can do. **Never** put the `service_role` key in the app or in `.env`.
2. Apply the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push            # runs supabase/migrations/*.sql
   ```
   The migrations create:
   - 20 tables with RLS on every one, 30 table policies and 4 storage policies, plus indexes.
   - The exercise library seed.
   - A **private** `progress-photos` bucket. Each user can only reach their own folder, and there are no public URLs.
3. Deploy the Edge Functions and set the server secret:
   ```bash
   npx supabase secrets set USDA_API_KEY=your-usda-key
   npx supabase functions deploy food-search
   npx supabase functions deploy delete-account
   npx supabase functions deploy claude-mcp --no-verify-jwt
   ```
   - `food-search` keeps the USDA key on the server. It only answers signed-in users (`verify_jwt = true`).
   - `delete-account` deletes the caller's data, photos and auth user. It uses the service role that Supabase injects into functions, which never leaves the server.
   - `claude-mcp` is the Claude connector (§4.6.2). It checks a Forma connector key itself, so it is deployed without the JWT check.
   - Without `USDA_API_KEY`, `food-search` uses USDA's shared, rate-limited `DEMO_KEY`.
4. **Authentication → URL Configuration**: set **Site URL** to `forma://` and add `forma://auth-callback` to **Redirect URLs**. The links in sign-up confirmation and password-reset emails open the app there.
5. Optional: run the database tests locally (needs PostgreSQL 16 binaries) with `npm run db:test`.

In on-device mode (no Supabase), food search calls USDA with its public, rate-limited `DEMO_KEY` and Open Food Facts directly. Open Food Facts needs no key.

## 4. Install on your iPhone

Forma uses native modules (HealthKit, camera, notifications), so it runs as a **development build** or a **TestFlight / App Store build**, not in Expo Go.

### 4.1 One-time setup

1. Choose a bundle identifier you own, e.g. `com.yourname.forma`, and put it in `.env` as `IOS_BUNDLE_IDENTIFIER`.
2. Create the EAS project:
   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest init          # prints the project ID
   ```
   Put that ID in `.env` as `EAS_PROJECT_ID`. Because `app.config.ts` is dynamic, `eas init` may ask you to add the ID manually; the env var covers that.
3. Give EAS builds the same values. EAS servers don't read your `.env`. Run this once for each environment (`development`, `preview`, `production`):
   ```bash
   npx eas-cli@latest env:create --environment production --name IOS_BUNDLE_IDENTIFIER --value com.yourname.forma --visibility plaintext
   npx eas-cli@latest env:create --environment production --name EAS_PROJECT_ID --value YOUR-EAS-PROJECT-ID --visibility plaintext
   npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value https://YOUR-PROJECT.supabase.co --visibility plaintext
   npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value eyJ... --visibility plaintext
   ```
   Each profile in `eas.json` already points at the matching EAS environment.
4. Signing: the first `eas build` asks you to log in with your Apple ID. EAS then creates the certificate and provisioning profile for you. It also enables the capabilities the app declares: **HealthKit** and **Push Notifications** (push is added by `expo-notifications`; Forma only schedules local notifications such as the rest timer and reminders).

### 4.2 Option A: development build (fastest way onto your own phone)

```bash
npx eas-cli@latest device:create                   # register your iPhone (open the link on the phone)
npx eas-cli@latest build --profile development --platform ios
```

1. When the build finishes, scan the QR code on the build page with the iPhone camera and install it.
2. On iOS 16+, turn on **Settings → Privacy & Security → Developer Mode** and restart when asked.
3. Then run `npx expo start` on your computer, and open the Forma app on the phone to load the JavaScript.

### 4.3 Option B: standalone internal build (no computer needed after install)

```bash
npx eas-cli@latest build --profile preview --platform ios   # ad-hoc build for registered devices
```

### 4.4 Option C: TestFlight, then the App Store

```bash
npx eas-cli@latest build --profile production --platform ios
npx eas-cli@latest submit --platform ios --latest
```

`eas submit` creates the App Store Connect record if needed and uploads the build. Once Apple has processed it (about 10–30 minutes), add yourself as a tester in **App Store Connect → TestFlight** and install it from the TestFlight app.

Publishing on the App Store is a separate step. You need:
- Screenshots (`docs/screenshots` has references).
- A privacy policy URL and the App Privacy questionnaire. Forma collects health and fitness data, linked to the user and not used for tracking.
- An explanation of the HealthKit use in review notes.
- Apple's approval.

### Simulator

Run `npx eas-cli@latest build --profile development-simulator --platform ios`. HealthKit has limited data on the simulator, and the camera is unavailable there.

## 4.5 Web app for the Home Screen (no Apple account needed)

A reduced version of Forma also runs as a web app. You open it in Safari and add it to the Home Screen; it is published with GitHub Pages:

```bash
npm run build:web-app            # → dist-web/, built for https://<user>.github.io/Forma/ (repository name, case-sensitive)
```

Every push to `main` rebuilds it and publishes it to the `gh-pages` branch (`.github/workflows/web-app.yml`); **Settings → Pages** deploys from that branch. Then:
1. Open the address in Safari.
2. Tap **Share → Add to Home Screen**.
3. Open Forma from the new icon. iOS keeps a Home Screen app's data separate from Safari's, so log your data in the icon version.

Differences from the iPhone app:
- Data stays in that web app's storage on the phone. Removing the icon removes the data.
- There is no Apple Health and there are no reminders.
- Barcodes are typed in, not scanned.
- Food search uses USDA's shared `DEMO_KEY`.

## 4.6 Log by talking to Claude

**Add from Claude** (Food, Workouts and Profile) lets you log food and workouts by describing them to Claude:
1. In Forma, tap **Copy instructions for Claude** and paste them into Claude once (a Claude Project's instructions are best, so every chat in it knows the format).
2. Tell Claude what you ate or trained. Claude replies with a short ```` ```forma ```` block.
3. Copy the reply, tap **Paste Claude's reply** in Forma, check the preview, and tap **Add**.

The same block can also carry body weight and measurements, a workout program (saved as one routine per training day) and a meal plan (each meal saved for one-tap logging under **Food › Meal plan**, with a shopping list to tick off). **Copy my day** on Today copies the day's targets, food, training, water and weight as text, so Claude can answer with your real numbers.

Nothing is logged until you confirm. Calories and macros Claude gives are its estimates, so they are stored and shown as **Estimated by Claude**; values you gave Claude from a label are stored as your own values. Exercise names are matched to the library, and the preview shows the match. Pasting the same block twice shows a warning. The format and its rules live in `src/features/claudeImport.ts`.

## 4.6.2 Claude connector (Claude logs straight into Forma)

With the connector, any Claude chat (claude.ai or the Claude iPhone app) can read your day and log food, workouts, weight and water directly. There is no copying and pasting. Ask “how many calories do I have left?” or say “تغديت كبسة دجاج”.

How it works:
- The `claude-mcp` Edge Function (`supabase/functions/claude-mcp`) is a small MCP server. Its logic is `supabase/functions/_shared/connector.ts`, which is pure TypeScript and unit-tested.
- Its tools are `get_day`, `get_summary`, `find_my_foods`, `log_food`, `log_workout`, `log_weight`, `log_water` and `delete_entry`.
- Claude reaches it over the internet, so the connector works on your cloud data. This needs a Supabase project (§3) and a cloud account in the app. Creating the account uploads what is on the phone, and the app then keeps syncing.

Data rules:
- Claude's nutrition numbers are saved as **estimates** unless they come from a label.
- `find_my_foods` lets Claude reuse your own saved values instead of guessing.
- Workouts get the same totals and personal-record rules as the app.
- There is no tool that changes the calorie target.

Security:
- In Forma, **Profile › Claude connector › Make a connector key** shows the key once. Only its SHA-256 is stored (`connector_tokens`, owner-only RLS).
- The function refuses missing, wrong or revoked keys.
- Every query is filtered to the key owner's `user_id`.
- Revoking a key on the same screen disconnects Claude immediately. You can have at most 5 active keys.

Connect it in Claude:
1. On claude.ai, go to **Settings › Connectors › Add custom connector**.
2. Name it Forma and paste the server URL `https://YOUR-PROJECT.supabase.co/functions/v1/claude-mcp`.
3. Choose API key (Bearer) and paste the connector key.
4. Turn Forma on in a chat's tools menu.

Custom connectors are available on Claude's Free plan (one connector) and on paid plans.

For the web app, set the repository variables `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (GitHub › Settings › Secrets and variables › Actions › Variables). The publish workflow builds them in. They are public values.

For a personal project:
- Turn off **Confirm email** (or set the Site URL to the web app address) before creating your account.
- After that, turn off new sign-ups under **Authentication › Providers**.
- Supabase pauses free projects after a week without any activity. Using the app or the connector counts as activity; a paused project is resumed from the dashboard.

## 4.6.1 Log by sentence and one-tap logging (no Claude, no internet)

- **Say it** (Today and Workouts): type, or dictate with the keyboard microphone, something like “بيضتين وتوست وقهوة”, “تغديت كبسة صحن”, “200g rice” or “بنش 3×10 على 60 وسكوات 4×8 على 80”. Forma reads amounts (numbers, Arabic number words, duals such as “بيضتين”, grams/ml, cups and plates), the meal and “yesterday”, matches each food with what you logged or saved before and uses **your own portion and values**, and shows the result before anything is saved. A food it hasn't seen yet is listed as “not in your foods yet”: enter its calories once (optionally remember it in My foods) or search the food database instead. Training lines become one finished workout; when no weight is said, the last weight you used for that exercise is filled in and labelled. All of this runs on the phone (`src/features/sayLog.ts`, `src/app/say.tsx`).
- **Log in one tap** (Today): for a meal that is still empty, Forma offers “Your usual breakfast” (foods you had at that meal on at least half of the logged days in the last 4 weeks) and “Same as yesterday / last time”, copied from your own past entries, with undo.
- **Repeat a workout** (Workouts): start a recent workout again with the same sets, or log it as already done today if you trained without tracking it.

## 4.7 Backup, weekly report, muscle map

- **Backup & restore** (Profile): saves everything except progress photos to one JSON file through the share sheet (choose Save to Files → iCloud Drive). Restoring merges the file in and never deletes anything; when a record exists in both, the more recently edited one wins. In on-device mode, Today reminds you once there is data and no backup in the last 7 days.
- **Weekly report** (Progress): the last 7 days (days logged, average calories and protein, days on target, workouts, weight trend) and a calorie check-in. The check-in estimates maintenance as average intake − weight change × 7,700 kcal/kg over the last 3 weeks and suggests a target for your goal pace. It needs 10 fully logged days and 4 weigh-ins over 10+ days, and it only changes your target when you tap the button and confirm.
- **Muscle map** (Workouts): working sets per muscle over the last 7 days (secondary muscles count half), with the common 10–20 sets/week guideline.

## 5. Native configuration (already done in `app.config.ts`)

`app.config.ts` already contains everything below. Continuous Native Generation creates `ios/`, so **don't** edit an `ios/` folder by hand.

- **HealthKit:**
  - The `@kingstinct/react-native-healthkit` plugin adds the HealthKit entitlement and the `NSHealthShareUsageDescription` / `NSHealthUpdateUsageDescription` strings.
  - The app asks permission only when you switch Apple Health on in **Profile → Apple Health**, and only for the types you enable.
- **Camera / photo library:** usage strings for barcode scanning and progress photos. No microphone permission.
- **Notifications:** `expo-notifications`, used for local reminders and the rest timer.
- **Localization:** `CFBundleLocalizations` is `en` and `ar`, and RTL is supported.
- **Privacy manifest:** UserDefaults (CA92.1) and file timestamp (C617.1) reasons. Tracking is off.
- **Encryption:** `ITSAppUsesNonExemptEncryption = false` (standard HTTPS only).

The generated project was checked with `npx expo prebuild -p ios`. It produced the HealthKit entitlement, the usage strings and the privacy manifest.

## 6. Project layout

```
src/app/            screens (Expo Router). (tabs)/ = Today, Food, Workouts, Progress, Profile
src/components/     UI kit (components/ui), charts, diary, food panels
src/features/       domain logic: nutrition, workouts, body, health, photos, notifications, export
src/lib/            pure helpers: nutrition maths, goals (Mifflin–St Jeor), stats, units, food APIs
src/store/          offline-first store (db.ts), sync engine (sync.ts), session/auth (session.ts)
src/i18n/           English + Arabic
supabase/           migrations, Edge Functions, RLS tests
__tests__/          unit tests (Jest)
e2e/                Playwright journeys against the web build
docs/               testing report, API keys, screenshots
```

## 7. Tests

| Command | What it covers |
|---|---|
| `npm test` | 105 unit tests: nutrition maths, goals, units, stats, training/PRs, sync merge, search, auth links, Claude replies, log by sentence, one-tap suggestions, the Claude connector, backup, weekly check-in, translation coverage |
| `npm run db:test` | 29 PostgreSQL tests: RLS isolation between users, storage policies, constraints, last-write-wins, account deletion |
| `npm run e2e -- http://localhost:8089` (after `npm run export:web` and `node e2e/serve.mjs dist-web 8089`) | 24 end-to-end checks of the brief's journeys, Add from Claude, meal plans, weekly report and backup |
| `npm run typecheck`, `npm run lint` | TypeScript and ESLint, including the React Compiler rules |

The results are in [docs/TESTING_REPORT.md](docs/TESTING_REPORT.md).

## 8. Data honesty

- Nutrition values come from USDA FoodData Central or Open Food Facts exactly as published. Each one is labelled with its source.
- Open Food Facts data is shown as community data, not as verified data.
- Values the app derives are marked **Estimated** and explained. Examples: energy converted from kJ, sodium from salt, a product with missing macros.
- Foods you create are labelled **You**.
- Foods added from a Claude reply are labelled **Estimated by Claude**, unless the values came from a label you gave Claude.
- There are no sample or demo records in the user's data. Charts show only what you've logged, and an empty state otherwise.
- Calorie targets change only when you save them on the Nutrition targets screen, or tap and confirm the weekly check-in's suggestion. The app never changes them automatically.
