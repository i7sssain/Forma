-- =====================================================================
-- Forma — initial schema
-- Every user-owned table carries:
--   id                 uuid primary key (generated on the device, so offline
--                      writes are idempotent: retrying an upsert never duplicates)
--   user_id            owner, references auth.users (cascade on account deletion)
--   created_at / updated_at   client timestamps; updated_at drives last-write-wins
--   deleted_at         soft-delete tombstone so deletions sync across devices
--   server_updated_at  set by the server on every write; used as the pull cursor
-- Row Level Security restricts every row to its owner.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------

-- Stamps server_updated_at and rejects stale writes (last-write-wins on updated_at).
create or replace function public.sync_row_stamp()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then
      return old; -- an older copy of this row arrived late: ignore it
    end if;
    new.user_id := old.user_id; -- ownership can never be reassigned
    new.created_at := old.created_at;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- users (mirror of auth.users, server-managed)
-- ---------------------------------------------------------------------
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- user_profiles
-- ---------------------------------------------------------------------
create table public.user_profiles (
  id uuid primary key,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  sex text check (sex in ('male', 'female')),
  birth_date date check (birth_date > '1900-01-01' and birth_date < current_date),
  height_cm numeric(5, 1) check (height_cm between 100 and 250),
  target_weight_kg numeric(5, 2) check (target_weight_kg between 30 and 300),
  activity_level text check (activity_level in ('sedentary', 'light', 'moderate', 'very', 'extra')),
  goal text check (goal in ('fat_loss', 'muscle_gain', 'recomposition', 'maintenance')),
  goal_pace_kg_per_week numeric(4, 2) check (goal_pace_kg_per_week between 0 and 1.5),
  weekly_training_days smallint check (weekly_training_days between 0 and 7),
  unit_weight text not null default 'kg' check (unit_weight in ('kg', 'lb')),
  unit_length text not null default 'cm' check (unit_length in ('cm', 'in')),
  language text not null default 'en' check (language in ('en', 'ar')),
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  water_target_ml integer not null default 2500 check (water_target_ml between 250 and 10000),
  add_exercise_calories boolean not null default false,
  onboarding_completed boolean not null default false,
  workout_prefs jsonb not null default '{}'::jsonb,
  notification_prefs jsonb not null default '{}'::jsonb,
  health_prefs jsonb not null default '{}'::jsonb,
  privacy_prefs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  constraint user_profiles_id_is_user check (id = user_id)
);

-- ---------------------------------------------------------------------
-- nutrition_goals (history of targets; the goal for a day is the latest
-- row with effective_date <= that day, so past adherence stays accurate)
-- ---------------------------------------------------------------------
create table public.nutrition_goals (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  effective_date date not null,
  calories integer not null check (calories between 800 and 10000),
  protein_g numeric(6, 1) not null check (protein_g between 0 and 1000),
  carbs_g numeric(6, 1) not null check (carbs_g between 0 and 2000),
  fat_g numeric(6, 1) not null check (fat_g between 0 and 1000),
  fiber_g numeric(5, 1) check (fiber_g between 0 and 200),
  method text not null default 'custom' check (method in ('calculated', 'custom')),
  bmr integer check (bmr between 500 and 5000),
  tdee integer check (tdee between 500 and 10000),
  calorie_adjustment integer check (calorie_adjustment between -2500 and 2500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index nutrition_goals_user_date_idx on public.nutrition_goals (user_id, effective_date desc);

-- ---------------------------------------------------------------------
-- food_brands (shared, read-only for clients)
-- ---------------------------------------------------------------------
create table public.food_brands (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 160),
  name_ar text,
  is_restaurant boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- food_items
-- user_id null  => shared catalogue row (maintained by the backend)
-- user_id set   => the user's custom food or their saved copy of a database food
-- Nutrients are stored per base_amount of base_unit (e.g. per 100 g).
-- ---------------------------------------------------------------------
create table public.food_items (
  id uuid primary key,
  user_id uuid references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  name_ar text check (char_length(name_ar) <= 200),
  brand text check (char_length(brand) <= 160),
  brand_id uuid references public.food_brands (id) on delete set null,
  barcode text check (barcode ~ '^[0-9]{6,14}$'),
  source text not null check (source in ('user', 'usda', 'open_food_facts', 'recipe')),
  source_ref text,
  is_verified boolean not null default false,
  is_estimated boolean not null default false,
  category text,
  base_amount numeric(8, 2) not null default 100 check (base_amount > 0),
  base_unit text not null default 'g' check (base_unit in ('g', 'ml', 'serving')),
  calories numeric(8, 2) not null check (calories >= 0 and calories <= 10000),
  protein_g numeric(8, 2) not null default 0 check (protein_g >= 0),
  carbs_g numeric(8, 2) not null default 0 check (carbs_g >= 0),
  fat_g numeric(8, 2) not null default 0 check (fat_g >= 0),
  fiber_g numeric(8, 2) check (fiber_g >= 0),
  sugar_g numeric(8, 2) check (sugar_g >= 0),
  sat_fat_g numeric(8, 2) check (sat_fat_g >= 0),
  sodium_mg numeric(10, 2) check (sodium_mg >= 0),
  servings jsonb not null default '[]'::jsonb check (jsonb_typeof(servings) = 'array'),
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index food_items_user_idx on public.food_items (user_id, server_updated_at);
create index food_items_barcode_idx on public.food_items (barcode) where barcode is not null;
create index food_items_source_ref_idx on public.food_items (user_id, source, source_ref);
create index food_items_name_trgm_idx on public.food_items using gin (to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(name_ar, '') || ' ' || coalesce(brand, '')));

-- ---------------------------------------------------------------------
-- recipes + recipe_ingredients
-- ---------------------------------------------------------------------
create table public.recipes (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  servings numeric(6, 2) not null default 1 check (servings > 0 and servings <= 500),
  notes text check (char_length(notes) <= 4000),
  -- cached totals for the whole recipe (recomputed by the client from ingredients)
  calories numeric(10, 2) not null default 0 check (calories >= 0),
  protein_g numeric(10, 2) not null default 0 check (protein_g >= 0),
  carbs_g numeric(10, 2) not null default 0 check (carbs_g >= 0),
  fat_g numeric(10, 2) not null default 0 check (fat_g >= 0),
  fiber_g numeric(10, 2) not null default 0 check (fiber_g >= 0),
  sugar_g numeric(10, 2) not null default 0 check (sugar_g >= 0),
  sat_fat_g numeric(10, 2) not null default 0 check (sat_fat_g >= 0),
  sodium_mg numeric(12, 2) not null default 0 check (sodium_mg >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index recipes_user_idx on public.recipes (user_id, server_updated_at);

create table public.recipe_ingredients (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  food_item_id uuid references public.food_items (id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  quantity numeric(10, 3) not null check (quantity > 0),
  unit text not null,
  base_quantity numeric(12, 3) check (base_quantity >= 0),
  calories numeric(10, 2) not null default 0 check (calories >= 0),
  protein_g numeric(10, 2) not null default 0 check (protein_g >= 0),
  carbs_g numeric(10, 2) not null default 0 check (carbs_g >= 0),
  fat_g numeric(10, 2) not null default 0 check (fat_g >= 0),
  fiber_g numeric(10, 2) check (fiber_g >= 0),
  sugar_g numeric(10, 2) check (sugar_g >= 0),
  sat_fat_g numeric(10, 2) check (sat_fat_g >= 0),
  sodium_mg numeric(12, 2) check (sodium_mg >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_id);
create index recipe_ingredients_user_idx on public.recipe_ingredients (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- food_entries (the diary). Nutrients are a snapshot of what was eaten,
-- so editing or deleting a food later never rewrites history.
-- ---------------------------------------------------------------------
create table public.food_entries (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snacks')),
  food_item_id uuid references public.food_items (id) on delete set null,
  recipe_id uuid references public.recipes (id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  brand text,
  quantity numeric(10, 3) not null check (quantity > 0 and quantity <= 100000),
  unit text not null,
  base_quantity numeric(12, 3) check (base_quantity >= 0),
  calories numeric(10, 2) not null check (calories >= 0 and calories <= 20000),
  protein_g numeric(10, 2) not null default 0 check (protein_g >= 0),
  carbs_g numeric(10, 2) not null default 0 check (carbs_g >= 0),
  fat_g numeric(10, 2) not null default 0 check (fat_g >= 0),
  fiber_g numeric(10, 2) check (fiber_g >= 0),
  sugar_g numeric(10, 2) check (sugar_g >= 0),
  sat_fat_g numeric(10, 2) check (sat_fat_g >= 0),
  sodium_mg numeric(12, 2) check (sodium_mg >= 0),
  source text not null check (source in ('user', 'usda', 'open_food_facts', 'recipe', 'quick_add')),
  is_verified boolean not null default false,
  is_estimated boolean not null default false,
  sort_order integer not null default 0,
  logged_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index food_entries_user_date_idx on public.food_entries (user_id, date);
create index food_entries_user_sync_idx on public.food_entries (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- meals (saved / favourite meals: a named group of foods logged in one tap)
-- ---------------------------------------------------------------------
create table public.meals (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  default_meal text check (default_meal in ('breakfast', 'lunch', 'dinner', 'snacks')),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index meals_user_idx on public.meals (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- exercise_library (user_id null => built-in library; otherwise custom)
-- ---------------------------------------------------------------------
create table public.exercise_library (
  id uuid primary key,
  user_id uuid references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  name_ar text,
  primary_muscle text not null check (primary_muscle in ('chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'abs')),
  secondary_muscles text[] not null default '{}',
  equipment text not null default 'other',
  exercise_type text not null check (exercise_type in ('weight_reps', 'bodyweight_reps', 'weighted_bodyweight', 'assisted_bodyweight', 'duration', 'distance_duration')),
  category text,
  level text,
  mechanic text,
  instructions text[] not null default '{}',
  images text[] not null default '{}',
  source text not null default 'user' check (source in ('free-exercise-db', 'user')),
  source_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index exercise_library_user_idx on public.exercise_library (user_id, server_updated_at);
create index exercise_library_muscle_idx on public.exercise_library (primary_muscle);

-- ---------------------------------------------------------------------
-- workout templates
-- ---------------------------------------------------------------------
create table public.workout_templates (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  split text not null default 'custom' check (split in ('upper_lower', 'push_pull_legs', 'full_body', 'custom')),
  notes text check (char_length(notes) <= 2000),
  sort_order integer not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index workout_templates_user_idx on public.workout_templates (user_id, server_updated_at);

create table public.workout_template_exercises (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  template_id uuid not null references public.workout_templates (id) on delete cascade,
  exercise_id uuid not null references public.exercise_library (id) on delete restrict,
  sort_order integer not null default 0,
  superset_group smallint,
  rest_seconds integer check (rest_seconds between 0 and 1800),
  -- planned sets: [{ "type": "working", "weight_kg": 60, "reps": 8 }]
  sets jsonb not null default '[]'::jsonb check (jsonb_typeof(sets) = 'array'),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index workout_template_exercises_template_idx on public.workout_template_exercises (template_id);
create index workout_template_exercises_user_idx on public.workout_template_exercises (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- workout sessions / exercises / sets
-- ---------------------------------------------------------------------
create table public.workout_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  template_id uuid references public.workout_templates (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  status text not null default 'active' check (status in ('active', 'completed')),
  started_at timestamptz not null,
  ended_at timestamptz,
  duration_seconds integer check (duration_seconds >= 0),
  notes text check (char_length(notes) <= 4000),
  total_volume_kg numeric(12, 2) check (total_volume_kg >= 0),
  total_sets integer check (total_sets >= 0),
  total_reps integer check (total_reps >= 0),
  healthkit_uuid text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  constraint workout_sessions_time_order check (ended_at is null or ended_at >= started_at)
);
create index workout_sessions_user_started_idx on public.workout_sessions (user_id, started_at desc);
create index workout_sessions_user_sync_idx on public.workout_sessions (user_id, server_updated_at);

create table public.workout_exercises (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null references public.workout_sessions (id) on delete cascade,
  exercise_id uuid not null references public.exercise_library (id) on delete restrict,
  sort_order integer not null default 0,
  superset_group smallint,
  rest_seconds integer check (rest_seconds between 0 and 1800),
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index workout_exercises_session_idx on public.workout_exercises (session_id);
create index workout_exercises_exercise_idx on public.workout_exercises (user_id, exercise_id);
create index workout_exercises_user_sync_idx on public.workout_exercises (user_id, server_updated_at);

create table public.workout_sets (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null references public.workout_sessions (id) on delete cascade,
  workout_exercise_id uuid not null references public.workout_exercises (id) on delete cascade,
  set_index smallint not null check (set_index >= 0),
  set_type text not null default 'working' check (set_type in ('warmup', 'working', 'drop', 'failure')),
  weight_kg numeric(7, 2) check (weight_kg between -500 and 1500),
  reps smallint check (reps between 0 and 1000),
  duration_seconds integer check (duration_seconds between 0 and 86400),
  distance_m numeric(9, 1) check (distance_m >= 0),
  rpe numeric(3, 1) check (rpe between 1 and 10),
  completed boolean not null default false,
  completed_at timestamptz,
  is_pr boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index workout_sets_exercise_idx on public.workout_sets (workout_exercise_id);
create index workout_sets_session_idx on public.workout_sets (session_id);
create index workout_sets_user_sync_idx on public.workout_sets (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- body measurements
-- ---------------------------------------------------------------------
create table public.body_measurements (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  measured_at timestamptz not null,
  weight_kg numeric(5, 2) check (weight_kg between 20 and 400),
  body_fat_pct numeric(4, 1) check (body_fat_pct between 2 and 75),
  waist_cm numeric(5, 1) check (waist_cm between 30 and 250),
  chest_cm numeric(5, 1) check (chest_cm between 30 and 250),
  arms_cm numeric(5, 1) check (arms_cm between 10 and 100),
  thighs_cm numeric(5, 1) check (thighs_cm between 20 and 150),
  hips_cm numeric(5, 1) check (hips_cm between 30 and 250),
  neck_cm numeric(5, 1) check (neck_cm between 15 and 80),
  source text not null default 'manual' check (source in ('manual', 'healthkit')),
  healthkit_uuid text,
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  constraint body_measurements_has_value check (
    coalesce(weight_kg, body_fat_pct, waist_cm, chest_cm, arms_cm, thighs_cm, hips_cm, neck_cm) is not null
  )
);
create index body_measurements_user_date_idx on public.body_measurements (user_id, date);
create index body_measurements_user_sync_idx on public.body_measurements (user_id, server_updated_at);
-- the same HealthKit sample can never be imported twice
create unique index body_measurements_healthkit_uniq on public.body_measurements (user_id, healthkit_uuid) where healthkit_uuid is not null;

-- ---------------------------------------------------------------------
-- progress photos (files live in the private "progress-photos" bucket)
-- ---------------------------------------------------------------------
create table public.progress_photos (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  pose text not null check (pose in ('front', 'side', 'back')),
  storage_path text check (storage_path is null or storage_path like (user_id::text || '/%')),
  width integer,
  height integer,
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index progress_photos_user_date_idx on public.progress_photos (user_id, date);
create index progress_photos_user_sync_idx on public.progress_photos (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- water
-- ---------------------------------------------------------------------
create table public.water_entries (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  amount_ml integer not null check (amount_ml between 1 and 5000),
  logged_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);
create index water_entries_user_date_idx on public.water_entries (user_id, date);
create index water_entries_user_sync_idx on public.water_entries (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- daily activity (one row per user per day; id is derived from user+date
-- on the device so two devices converge on the same row)
-- ---------------------------------------------------------------------
create table public.daily_activity (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  steps integer check (steps between 0 and 200000),
  active_energy_kcal numeric(7, 1) check (active_energy_kcal between 0 and 20000),
  exercise_minutes integer check (exercise_minutes between 0 and 1440),
  source text not null default 'manual' check (source in ('manual', 'healthkit')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  constraint daily_activity_user_date_uniq unique (user_id, date)
);
create index daily_activity_user_sync_idx on public.daily_activity (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- favourites (foods, saved meals, recipes, exercises)
-- ---------------------------------------------------------------------
create table public.user_favorites (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('food', 'meal', 'recipe', 'exercise')),
  ref_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  constraint user_favorites_uniq unique (user_id, kind, ref_id)
);
create index user_favorites_user_sync_idx on public.user_favorites (user_id, server_updated_at);

-- ---------------------------------------------------------------------
-- Sync triggers on every synced table
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'user_profiles', 'nutrition_goals', 'food_items', 'recipes', 'recipe_ingredients', 'food_entries',
    'meals', 'exercise_library', 'workout_templates', 'workout_template_exercises', 'workout_sessions',
    'workout_exercises', 'workout_sets', 'body_measurements', 'progress_photos', 'water_entries',
    'daily_activity', 'user_favorites'
  ] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.sync_row_stamp()', t || '_sync_stamp', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- New auth user => users row + empty profile
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, email) values (new.id, new.email) on conflict (id) do nothing;
  insert into public.user_profiles (id, user_id, updated_at) values (new.id, new.id, 'epoch') on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.users enable row level security;
alter table public.food_brands enable row level security;

create policy "users: read own" on public.users
  for select to authenticated using (id = (select auth.uid()));

create policy "food_brands: read" on public.food_brands
  for select to authenticated using (true);

-- Plain owner-only tables
do $$
declare
  t text;
begin
  foreach t in array array[
    'user_profiles', 'nutrition_goals', 'recipes', 'meals', 'workout_templates', 'workout_sessions',
    'body_measurements', 'progress_photos', 'water_entries', 'daily_activity', 'user_favorites'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || ': select own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || ': insert own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || ': update own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || ': delete own', t);
  end loop;
end;
$$;

-- Catalogue tables: everyone can read shared rows (user_id is null); users manage their own rows.
do $$
declare
  t text;
begin
  foreach t in array array['food_items', 'exercise_library'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id is null or user_id = (select auth.uid()))', t || ': select shared or own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || ': insert own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || ': update own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || ': delete own', t);
  end loop;
end;
$$;

-- Child tables: the row must be the user's AND its parent must be the user's too,
-- so nobody can attach rows to someone else's workout or recipe.
alter table public.recipe_ingredients enable row level security;
create policy "recipe_ingredients: select own" on public.recipe_ingredients for select to authenticated using (user_id = (select auth.uid()));
create policy "recipe_ingredients: delete own" on public.recipe_ingredients for delete to authenticated using (user_id = (select auth.uid()));
create policy "recipe_ingredients: insert own" on public.recipe_ingredients for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.recipes r where r.id = recipe_id and r.user_id = (select auth.uid()))
  and (food_item_id is null or exists (select 1 from public.food_items f where f.id = food_item_id and (f.user_id is null or f.user_id = (select auth.uid()))))
);
create policy "recipe_ingredients: update own" on public.recipe_ingredients for update to authenticated using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.recipes r where r.id = recipe_id and r.user_id = (select auth.uid()))
);

alter table public.food_entries enable row level security;
create policy "food_entries: select own" on public.food_entries for select to authenticated using (user_id = (select auth.uid()));
create policy "food_entries: delete own" on public.food_entries for delete to authenticated using (user_id = (select auth.uid()));
create policy "food_entries: insert own" on public.food_entries for insert to authenticated with check (
  user_id = (select auth.uid())
  and (food_item_id is null or exists (select 1 from public.food_items f where f.id = food_item_id and (f.user_id is null or f.user_id = (select auth.uid()))))
  and (recipe_id is null or exists (select 1 from public.recipes r where r.id = recipe_id and r.user_id = (select auth.uid())))
);
create policy "food_entries: update own" on public.food_entries for update to authenticated using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid())
  and (food_item_id is null or exists (select 1 from public.food_items f where f.id = food_item_id and (f.user_id is null or f.user_id = (select auth.uid()))))
  and (recipe_id is null or exists (select 1 from public.recipes r where r.id = recipe_id and r.user_id = (select auth.uid())))
);

alter table public.workout_template_exercises enable row level security;
create policy "workout_template_exercises: select own" on public.workout_template_exercises for select to authenticated using (user_id = (select auth.uid()));
create policy "workout_template_exercises: delete own" on public.workout_template_exercises for delete to authenticated using (user_id = (select auth.uid()));
create policy "workout_template_exercises: insert own" on public.workout_template_exercises for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.workout_templates t where t.id = template_id and t.user_id = (select auth.uid()))
  and exists (select 1 from public.exercise_library e where e.id = exercise_id and (e.user_id is null or e.user_id = (select auth.uid())))
);
create policy "workout_template_exercises: update own" on public.workout_template_exercises for update to authenticated using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.workout_templates t where t.id = template_id and t.user_id = (select auth.uid()))
  and exists (select 1 from public.exercise_library e where e.id = exercise_id and (e.user_id is null or e.user_id = (select auth.uid())))
);

alter table public.workout_exercises enable row level security;
create policy "workout_exercises: select own" on public.workout_exercises for select to authenticated using (user_id = (select auth.uid()));
create policy "workout_exercises: delete own" on public.workout_exercises for delete to authenticated using (user_id = (select auth.uid()));
create policy "workout_exercises: insert own" on public.workout_exercises for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.workout_sessions s where s.id = session_id and s.user_id = (select auth.uid()))
  and exists (select 1 from public.exercise_library e where e.id = exercise_id and (e.user_id is null or e.user_id = (select auth.uid())))
);
create policy "workout_exercises: update own" on public.workout_exercises for update to authenticated using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.workout_sessions s where s.id = session_id and s.user_id = (select auth.uid()))
  and exists (select 1 from public.exercise_library e where e.id = exercise_id and (e.user_id is null or e.user_id = (select auth.uid())))
);

alter table public.workout_sets enable row level security;
create policy "workout_sets: select own" on public.workout_sets for select to authenticated using (user_id = (select auth.uid()));
create policy "workout_sets: delete own" on public.workout_sets for delete to authenticated using (user_id = (select auth.uid()));
create policy "workout_sets: insert own" on public.workout_sets for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.workout_exercises we where we.id = workout_exercise_id and we.session_id = workout_sets.session_id and we.user_id = (select auth.uid()))
);
create policy "workout_sets: update own" on public.workout_sets for update to authenticated using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.workout_exercises we where we.id = workout_exercise_id and we.session_id = workout_sets.session_id and we.user_id = (select auth.uid()))
);

-- Table privileges (RLS still applies). anon gets nothing.
grant usage on schema public to authenticated;
grant select on public.users, public.food_brands to authenticated;
grant select, insert, update, delete on
  public.user_profiles, public.nutrition_goals, public.food_items, public.recipes, public.recipe_ingredients,
  public.food_entries, public.meals, public.exercise_library, public.workout_templates,
  public.workout_template_exercises, public.workout_sessions, public.workout_exercises, public.workout_sets,
  public.body_measurements, public.progress_photos, public.water_entries, public.daily_activity, public.user_favorites
to authenticated;
revoke all on all tables in schema public from anon;
