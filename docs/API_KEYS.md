# API keys and accounts

Forma needs **no** key to run in on-device mode. The table lists everything used once accounts and cloud sync are on. It also says where each value lives.

| Key / account | Required? | Secret? | Where it goes | How to get it |
|---|---|---|---|---|
| **Supabase Project URL** | For accounts and sync | No | `.env` → `EXPO_PUBLIC_SUPABASE_URL`, plus EAS env vars | supabase.com → your project → **Project Settings → API** |
| **Supabase anon / publishable key** | For accounts and sync | No: RLS-restricted and made to ship in apps | `.env` → `EXPO_PUBLIC_SUPABASE_ANON_KEY`, plus EAS env vars | Same page as the URL |
| **Supabase service_role key** | Used by `delete-account` | **Yes** | **Nowhere in the app.** Supabase injects it into Edge Functions automatically | – |
| **USDA FoodData Central API key** | Recommended: food search for signed-in users | **Yes**: rate limits are tied to it | Supabase secret only: `npx supabase secrets set USDA_API_KEY=…` | Free at https://fdc.nal.usda.gov/api-key-signup (an api.data.gov key; it arrives by email) |
| **Forma connector key** (`forma_…`) | Only for the Claude connector | **Yes**: it reads and logs in your diary | Pasted once into Claude's custom connector settings. The database keeps only its SHA-256 | Forma → Profile → Claude connector → Make a connector key (shown once; revoke there) |
| Open Food Facts | – | – | No key | Public API. Forma identifies itself with a `User-Agent`, as OFF asks |
| **Apple Developer Program** | To install on a device, HealthKit, TestFlight | Account | Used by `eas build` / `eas submit` when you log in | https://developer.apple.com/programs/ (US$99/year) |
| **Expo account / EAS project ID** | Cloud builds | No | `.env` → `EAS_PROJECT_ID`, plus EAS env vars | https://expo.dev/signup, then `npx eas-cli@latest init` |
| **iOS bundle identifier** | Builds | No | `.env` → `IOS_BUNDLE_IDENTIFIER`, plus EAS env vars | Pick a reverse-DNS id you own, e.g. `com.yourname.forma` |

## Why the USDA key is on the backend

The app never contains the USDA key. When a user is signed in, search goes to the `food-search` Edge Function:

1. Supabase checks the user's JWT (`verify_jwt = true`).
2. The function calls USDA with the secret key.
3. It normalises the result, so the app gets the same shape whichever source answered.

In on-device mode there is no backend. The app then uses USDA's public `DEMO_KEY`, which USDA publishes for low-volume use and which is not a secret. If that key hits its rate limit, Open Food Facts results still appear. The search screen says when one source failed.

## Rotating keys

- **Forma connector key:** revoke it in Forma (Profile › Claude connector), make a new one and paste it into the Claude connector settings.
- **USDA:** run `npx supabase secrets set USDA_API_KEY=new-key`. The functions pick it up without a redeploy.
- **Supabase anon key:** rotating it requires a new app build, because the key is bundled into the app.
- **Service role:** rotate it in the Supabase dashboard. Nothing in the app changes.
