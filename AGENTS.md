This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Forma specifics

- Run expo commands with `EXPO_OFFLINE=1` in sandboxes without access to the Expo API.
- Before finishing a change: `npx tsc --noEmit`, `npx expo lint`, `npx jest`. For UI changes also run the browser journeys: `npm run build:web-app` (or `export:web`), serve the output, then `node e2e/journeys.cjs <url>`.
- The owner uses Forma as a Home Screen web app at https://i7sssain.github.io/Forma/. Every push to `main` rebuilds and republishes it (`.github/workflows/web-app.yml`), so get a change onto `main` for the owner to see it, and check that the "Publish web app" run succeeded.
- The web app keeps data on the phone only. Never change stored data shapes (`src/store/`) without a migration: a broken load would wipe the owner's history.
- Data honesty rules from the original brief still apply: no invented nutrition values, estimates labelled, no fake chart data, never change the calorie target without the user's permission.
- "Add from Claude" (`src/features/claudeImport.ts`, screen `src/app/claude.tsx`): the owner logs food and workouts by pasting a ```forma block from a Claude chat. If you change the format, update `CLAUDE_INSTRUCTIONS` in the same file and keep older blocks parsing, because the owner's saved Claude Project instructions will still produce the old format.
- Device-only records kept outside the synced tables (AsyncStorage, per user): `last-backup`, `meal-plan` (which saved meals form the current plan + shopping list), `claude-imports` (duplicate warning), `claude-instructions-version`. Backup files are `{ app: 'Forma', version: 1, tables }`; restoring must keep reading version 1.
- "Say it" (`src/features/sayLog.ts` parser, pure and unit-tested; `src/features/sayApply.ts`; screen `src/app/say.tsx`) and one-tap suggestions (`src/features/usual.ts`, `src/components/UsualMeal.tsx`) only reuse values from the user's own entries and foods. Never add built-in nutrition numbers to them; unknown foods must stay "not found" until the user enters values.
- Claude connector: MCP Edge Function `supabase/functions/claude-mcp` (thin Deno wrapper) + pure logic in `supabase/functions/_shared/connector.ts` (unit-tested in `__tests__/claude-connector.test.ts`). It writes rows the app later pulls through sync, so keep its rows valid for the schema and the same as the app's (estimates flagged, PR/totals rules). Keys: `connector_tokens` (hash only), screen `src/app/settings/claude-connector.tsx`. Never add a tool that changes nutrition goals.
