# Forma: testing report

Date of run: 10 December 2026. All results below come from runs in this repository's build environment, a Linux container with no Mac, no iPhone and no Supabase cloud project. Section 6 covers what that means for coverage.

## Summary

| Layer | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | ✅ no errors |
| ESLint, including the React Compiler rules (`expo lint`) | ✅ no errors or warnings |
| Unit tests (Jest) | ✅ **105 / 105** passed in 9 suites |
| Database tests on PostgreSQL 16 with all migrations | ✅ **38 / 38** passed |
| End-to-end journeys (Playwright, web build of the app) | ✅ **31 / 31** checks passed. The only console messages are the 404 status GitHub Pages-style hosting returns when a deep link is opened directly (the app then loads normally) |
| iOS native project generation (`expo prebuild -p ios`) | ✅ generated. HealthKit entitlement, usage strings and privacy manifest present |
| Build on EAS / install on a physical iPhone | ⏳ **not run here**: needs your Apple Developer and Expo accounts (see README §4) |
| Live USDA / Open Food Facts calls | ⏳ **not run here**: the container's network policy blocks both hosts (HTTP 403 from the proxy) |
| Real Supabase sign-up / email confirmation | ⏳ **not run here**: no Supabase project exists for this build |
| Claude connector against a deployed project and the Claude app | ⏳ **not run here**: needs your Supabase project. The connector logic is unit-tested, and the rows it writes were inserted into PostgreSQL with every migration and constraint applied |

## 1. Critical journeys (end to end)

**Script:** `e2e/journeys.cjs`.

**Target:** the exported web build (`expo export -p web`) in Chromium at iPhone size (393 × 852 pt).

**Setup:**
- The app runs in on-device mode. That is the same offline-first store, maths and screens the iPhone build uses.
- The food search calls are answered by a **test fixture**, clearly labelled "(test fixture)" in the food name. It uses USDA's published values for cooked, skinless chicken breast: 165 kcal, 31 g protein, 0 g carbohydrate and 3.6 g fat per 100 g. This keeps the maths check deterministic and works around the blocked network.
- The fixture lives only in the test file. The app contains no hard-coded foods.

**Screenshots:** in [`docs/screenshots`](screenshots). Machine-readable results are in [`docs/e2e-results.json`](e2e-results.json).

| # | Journey step (from the brief) | Check | Result |
|---|---|---|---|
| 1 | Create an account | Cold start shows Welcome → "Use without an account" → onboarding | ✅ |
| 2 | Onboarding / goal | Male, born 15 Jun 1994, 180 cm, 80 kg, moderate activity, maintain. Expected Mifflin–St Jeor BMR 1,770 and TDEE 2,743.5; the app shows **2,740** (rounded to 10) | ✅ |
| 3 | Set a calorie goal | Profile → Nutrition targets → 2,000 kcal (150 P / 200 C / 67 F) → Save. Today shows target **2,000 kcal** and remaining **2,000** | ✅ |
| 4 | Search "chicken breast" | Result appears, labelled **USDA** | ✅ |
| 5 | Add 150 g to lunch, verify the maths | Detail shows **248 kcal** (247.5), **46.5 g P, 0 g C, 5.4 g F**; adds to Lunch | ✅ |
| 6 | Diary and dashboard | Today shows consumed **248 kcal**, remaining **1,752**, and protein 46.5 g; the entry is in Lunch | ✅ |
| 7 | Reopen the app | Full page reload: the entry is still in Lunch, and consumed is still 248 kcal | ✅ |
| 8 | Log bench press | Empty workout → add "Barbell Bench Press - Medium Grip" → 3 sets of 60 kg × 8 → complete each (rest timer starts) | ✅ |
| 9 | Finish | Summary shows **1,440 kg** volume (3 × 60 × 8), 3 sets, 24 reps | ✅ |
| 10 | Workout history | Workouts tab lists the session; the detail shows the three 60 kg × 8 sets and 1,440 kg | ✅ |
| 11 | Record weight, charts update | Log 80.4 kg yesterday and 79.6 kg today. The trend weight updates, and both the Progress card chart and the Weight screen chart draw the new points | ✅ |
| 12 | Add from Claude: preview | Food → Add from Claude → Copy instructions (the clipboard holds the ```forma format) → a Claude-style reply is put on the clipboard → Paste. The preview shows "Chicken kabsa (1 plate)" 650 kcal marked **Estimated by Claude**, a protein bar marked **From your label**, and "Leg day" yesterday at 18:00 for 45 min with Barbell Squat 100 kg × 5 × 2 | ✅ |
| 13 | Add from Claude: logging | Add 3 items → Today shows consumed **1,108 kcal** (248 + 650 + 210); the food is in the diary; Workouts lists "Leg day" with **1,000 kg** volume (2 × 100 × 5) | ✅ |
| 14 | Add from Claude: duplicate | Pasting the same reply again shows "You already added this exact block…" before anything is logged | ✅ |
| 15 | Copy my day | Today → Copy my day: the clipboard holds "My Forma day…", **Eaten: 1,108 kcal**, and the kabsa line marked [estimate] | ✅ |
| 16 | Weight, program, meal plan from Claude | One reply with a weigh-in (79.2 kg), a 2-day program and a 2-meal plan: the preview shows each (program as "Upper/Lower: Upper A · 4 × 6–8"); Add → Open meal plan | ✅ |
| 17 | Meal plan | Tick a shopping-list item (it stays ticked); tap "Sunday: Oats" → Log to Breakfast → confirmation shown | ✅ |
| 18 | Routines and muscle map | Workouts lists "Upper/Lower: Upper A"; the muscle map shows **3** chest sets (today's 3 bench sets) | ✅ |
| 19 | Weekly report | Progress → Weekly report shows the 7-day stats and, with too little data, explains what the check-in still needs instead of suggesting a target | ✅ |
| 20 | Backup and restore | Profile → Backup & restore → Back up now saves a Forma JSON file with diary and workouts; "Last backup" updates; restoring that file reports **0 added, 0 updated, N already up to date** | ✅ |
| 21 | Log by sentence | Today → Say it → “yesterday dinner: chicken kabsa, 2 protein bars and falafel wrap”: dinner and yesterday are detected; kabsa (650) and 2 protein bars (420) are matched with earlier entries; “falafel wrap” is not known, so Add stays disabled until its calories (450) are entered; total **1,520**; after adding, yesterday shows consumed **1,520 kcal** | ✅ |
| 22 | Remembered food | “falafel wrap” typed again is matched at 450 kcal | ✅ |
| 23 | Log in one tap | Today (dinner empty) offers “Same Dinner as yesterday · 1,520 kcal”; Log adds exactly 1,520; Undo removes it again | ✅ |
| 24 | Workout sentence | Workouts → “bench 3x10, plank 3 sets 60 sec”: bench is matched to Barbell Bench Press - Medium Grip with **60 kg from the last workout** (labelled), plank 3 × 60 sec; after adding, history shows **1,800 kg** (3 × 10 × 60) | ✅ |
| 25 | Repeat a workout | Repeat → Leg day → “I did it already”: a Leg day dated today with 1,000 kg appears in history | ✅ |
| 26 | Arabic | Profile → Preferences → العربية: the document switches to `dir="rtl"` and the UI shows Arabic | ✅ |
| 27 | Arabic sentence | «تغديت كبسة دجاج وبيضتين»: lunch is detected, “كبسة دجاج” is matched with the English “Chicken kabsa” entry, and “بيضتين” (never logged) is split off as a new food, 2 × بيض | ✅ |
| 28 | Claude connector screen | Profile → Claude connector: without a private cloud in this build, the screen explains what is needed and offers no key button | ✅ |

### Arithmetic used by the checks

- 150 g chicken = 1.5 × (165 kcal, 31 g, 0 g, 3.6 g) = **247.5 kcal, 46.5 g P, 0 g C, 5.4 g F**.
- Remaining = 2,000 − 248 = **1,752**. Consumed is rounded to whole calories first, so the numbers on screen add up (see bug 4).
- BMR = 10 × 80 + 6.25 × 180 − 5 × 32 + 5 = **1,770**. TDEE = 1,770 × 1.55 = **2,743.5**.
- Bench volume = 3 × 60 kg × 8 = **1,440 kg**.

These checks run against the Home Screen web-app build (`npm run build:web-app`), served under `/Forma/` the way GitHub Pages serves it.

## 2. Unit tests (105)

| Suite | Tests | What it covers |
|---|---|---|
| `nutrition.test.ts` | 12 | Portion scaling (g, oz, servings, ml/tsp/tbsp/cup only for liquids), unknown optional nutrients stay unknown, totals, recipe per-serving division, macro split sums to 100 %, label validation (impossible labels, calorie/macro mismatch) |
| `goals.test.ts` | 8 | Mifflin–St Jeor male/female reference cases, deficit/surplus from weekly pace (7,700 kcal/kg), maintenance, minimum-calorie floor (reported, not silent), protein reference weight, percentage split |
| `training-stats.test.ts` | 14 | Epley 1RM, session totals, incomplete sets ignored, PR detection, warm-up ramp, same-day weight means, 7-day rolling average, slope, weekly rate shown only with enough data, date helpers, Arabic-Indic digits, kg/lb round trip, UUIDv5 ids (checked against the RFC 4122 reference) |
| `sync-and-search.test.ts` | 11 | Sync merge (last write wins, timestamps compared as instants, unsent local edits protected, server deletes), word-order-independent exercise search, parsing of Supabase email links (implicit tokens, PKCE code, expired-link errors) |
| `backup-weekly.test.ts` | 11 | Backup files: reading, rejecting non-Forma/newer/empty files, merging without deleting (newer edit wins, rows move to this account, profile id remapped). Weekly report: counted-day rule, 7-day summary, check-in needs enough data, maintenance from intake and weight change (with the minimum-calorie floor), "on track", macros for a new target. Sets per muscle. Day summary for Claude |
| `claude-import.test.ts` | 17 | Reading Claude replies: finding the ```forma block in a chat reply, defaults (today, meal by time of day), meal aliases incl. Arabic, items skipped with a reason (missing calories, future or invalid dates), broken blocks, detailed/compact/pound/timed sets, duplicate fingerprint, instructions document every field. Weigh-ins (lb/in converted, impossible values rejected), programs saved as routines with rep ranges, meal plans saved as estimated saved meals and replacing the previous plan; version-1 blocks unchanged. Matching exercise names to the library. Logging: foods stored as estimates (label values as user values), optional save to My foods, sync queue; a past workout stored at its own time with totals, unknown exercises created once |
| `say-log.test.ts` | 13 | Log by sentence: amounts (digits, Arabic-Indic digits, number words, “نص”, duals such as “بيضتين”/“كوبين”, grams/ml, “a cup of”), meal and “yesterday” words, separators (commas, “and”, glued “و” split only when it helps, so “ورق عنب” stays one food), Arabic words matched to English entries, unknown foods reported instead of guessed, usual portion / counted portions / grams, saved meals; workouts (sets × reps, rep lists, kg/lb, “على 60”, timed and distance sets, Arabic gym names), library matching that prefers exercises you have done. One-tap suggestions: usual foods vs. yesterday, nothing without history |
| `claude-connector.test.ts` | 12 | Claude connector (MCP): initialize/version negotiation, tools list, notifications and batches, unknown methods. Owner's time zone for “today”, meals and workout times. Reading only the owner's rows (another user's goal, foods, entries and custom exercises are invisible). `log_food` stores Claude's values as estimates, label values as user values, and `copy_of` reuses the user's own food/entry with servings. Bad input (missing or impossible calories, future dates, unknown meals, another user's food) saves nothing. `log_workout` library matching (everyday names, exercises done before), custom exercises, totals, and personal records identical to the app's rule. Weight change, water totals, undo limited to own entries. Connector key format |
| `i18n.test.ts` | 7 | Every translation key used in the code exists in English and Arabic, including keys built at runtime (meals, muscles, equipment, units, …); all six Arabic plural forms; `{{placeholders}}` match; no unused strings |

## 3. Database tests (38)

**Script:** `supabase/tests/rls_test.sql`, run by `npm run db:test`. It starts PostgreSQL 16, applies stubs for Supabase's `auth`/`storage` schemas, then applies every migration and runs the tests as two different users.

- **Account setup:** the auth trigger creates the user's `users` and `user_profiles` rows.
- **Isolation:**
  - User B cannot read user A's food entries, custom foods, workouts, sets, body measurements, profile or photos.
  - B cannot update or delete A's rows or photos.
- **Writes as another user are blocked:**
  - B cannot insert rows owned by A, or attach children to A's parent rows.
  - B cannot reference A's private food or upload into A's photo folder.
  - B cannot transfer ownership of a row.
- **Shared data:** the built-in exercise library is readable, but users cannot create shared catalogue rows.
- **Anonymous clients** have no table access.
- **Constraints:** negative calories, an invalid meal and an implausible body weight are rejected, as are duplicate HealthKit imports.
- **Sync semantics:**
  - A retried upsert does not create duplicates.
  - A stale write is ignored (last write wins).
- **Claude connector keys:**
  - A new key belongs to the signed-in user, and nobody can create one for someone else.
  - Only 64-character SHA-256 hashes are accepted; a hash can never be edited.
  - The owner can revoke a key. At most 5 can be active.
  - Another user cannot see, revoke or delete them, and anonymous clients cannot read them.
- **Account deletion:** deleting an account removes all of that user's data, connector keys included.

## 4. Bugs found by this round of testing (all fixed)

| # | Bug | Fix |
|---|---|---|
| 1 | A fresh install opened **Sign in** instead of **Welcome**, and a cold start could leave a duplicate Welcome screen underneath | The guarded route groups now use `Stack.Protected redirectTo`, which sends the user to the right screen for their state. Signed-out deep links also land on Welcome |
| 2 | Number fields placed side by side (birth date, macro targets, set weight/reps) overflowed their boxes. In the active workout this pushed the page sideways | Inputs can now shrink (`minWidth: 0`) |
| 3 | Exercise search needed the exact phrase: "bench press medium" found nothing | Search now matches all words in any order (unit-tested) |
| 4 | Today could show consumed **248** and remaining **1,753**, which don't add up to 2,000, because each number was rounded separately | Consumed is rounded once and remaining is computed from it |
| 5 | The weight chart on the Progress tab stayed blank after the second weigh-in until the app was reopened. The chart's width was only measured once a chart had first been drawn | Charts measure their width in the empty state too (now checked by the E2E). The card also uses daily averages, like the Weight screen |
| 6 | Sync compared server timestamps (`+00:00`, microseconds) with local ones (`Z`) as text, so a newer server row could be ignored | Timestamps are compared as instants (unit-tested) |
| 7 | Password-reset emails opened the app but could not finish the reset; sign-up confirmation didn't sign the user in | Added the `forma://auth-callback` screen: it completes the session from the email link, then asks for the new password when resetting. The link parser is unit-tested; on-device mode shows a clear "not configured" message |

## 5. Security checks

- **Row Level Security** is enabled on every table; section 3 tests it with two users.
- **Photos** are stored in a private bucket under the owner's folder, and the app opens them through 60-second signed URLs. Before upload, a copy is kept in the app's private documents folder. Nothing is public.
- **Secrets:**
  - The USDA key and the service role exist only as Supabase secrets.
  - The app bundle contains only the public anon key.
  - `.env` is git-ignored.
  - Auth tokens are stored with `expo-secure-store` (Keychain): the session is encrypted with a key kept in the Keychain.
- **Health data** is requested only when the user turns on Apple Health, and only for the data types they choose.
- **Calorie target:** it changes only when the user taps Save on Nutrition targets. Suggested values are shown separately.

## 6. What was not tested here, and how to test it on your iPhone

The container has no macOS, no iOS device and no Supabase project. Its network policy blocks api.nal.usda.gov and world.openfoodfacts.org. These items therefore still need checking on a real device after you follow README §3–4:

1. **Cloud account:**
   - Create an account and confirm the email on the iPhone. The link should open Forma and sign you in.
   - Log food, then sign in on a second device or after reinstalling, and check the data syncs.
   - Try a password reset from the email link.
2. **Live food search and barcode scanning:**
   - Search "chicken breast" with real USDA and Open Food Facts data.
   - Scan a packaged product's barcode, and check the camera permission prompt appears.
3. **Apple Health:** turn it on in Profile → Apple Health and check the permission sheet lists only the chosen types. Steps, active energy and weight should then appear on Today and Progress.
4. **Notifications:** check that the rest-timer alert appears on the lock screen and that meal and weigh-in reminders arrive.
5. **Progress photos:**
   - Take or choose a photo and check it appears.
   - With an account, check it uploads, and that the Supabase dashboard shows it in the private bucket under your user id.
6. **Offline:** turn on Airplane Mode, log food and a workout, then turn it off. The sync indicator should return to "Up to date".
7. **Native RTL:** switch to Arabic. The app restarts in right-to-left layout; check that the tab bar and back chevrons are mirrored.

### Web-preview limitations (they do not affect the iPhone app)

The E2E runs the web build only because it can be driven automatically on Linux. Two cosmetic differences appear in the web screenshots:
- The tab bar floats over the top of the screen; iOS uses the native bottom tab bar.
- Back chevrons are not mirrored after a live language switch; on iOS, RTL is applied at app start.

## 7. How to rerun

```bash
npm run typecheck && npm run lint && npm test
npm run db:test                                   # needs PostgreSQL 16 binaries (PGBIN=/path/to/bin)
npm run export:web
node e2e/serve.mjs dist-web 8089 &
npm run e2e -- http://localhost:8089              # screenshots → docs/screenshots
```
