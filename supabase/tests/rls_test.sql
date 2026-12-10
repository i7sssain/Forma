-- Security & integrity tests. Each block raises an exception (failing the run) if an expectation is not met.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), false);
  execute 'set role authenticated';
end $$;

create or replace function pg_temp.check(cond boolean, label text) returns void language plpgsql as $$
begin
  if not cond then raise exception 'FAIL: %', label; end if;
  raise notice 'PASS: %', label;
end $$;

-- Two users. The auth trigger must create users + user_profiles rows.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.com');

select pg_temp.check((select count(*) from public.users) = 2, 'auth trigger creates public.users rows');
select pg_temp.check((select count(*) from public.user_profiles) = 2, 'auth trigger creates user_profiles rows');

-- ---------- User A writes data ----------
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');

insert into public.food_items (id, user_id, name, source, calories, protein_g, carbs_g, fat_g)
values ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Chicken breast, roasted', 'user', 165, 31, 0, 3.6);

insert into public.food_entries (id, user_id, date, meal, food_item_id, name, quantity, unit, base_quantity, calories, protein_g, carbs_g, fat_g, source)
values ('a2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', 'lunch',
        'a1000000-0000-0000-0000-000000000001', 'Chicken breast, roasted', 150, 'g', 150, 247.5, 46.5, 0, 5.4, 'user');

insert into public.workout_sessions (id, user_id, name, status, started_at)
values ('a3000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Push', 'active', now());

insert into public.workout_exercises (id, user_id, session_id, exercise_id, sort_order)
select 'a4000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', id, 0
from public.exercise_library where source_ref = 'Barbell_Bench_Press_-_Medium_Grip';

insert into public.workout_sets (id, user_id, session_id, workout_exercise_id, set_index, weight_kg, reps, completed)
values ('a5000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', 0, 40, 12, true);

insert into public.body_measurements (id, user_id, date, measured_at, weight_kg)
values ('a6000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', now(), 82.4);

insert into storage.objects (bucket_id, name) values ('progress-photos', 'aaaaaaaa-0000-0000-0000-000000000001/p1.jpg');

select pg_temp.check((select count(*) from public.food_entries) = 1, 'owner can read own food entry');
select pg_temp.check((select count(*) from public.workout_sets) = 1, 'owner can read own workout set');
select pg_temp.check((select count(*) from public.exercise_library) = 757, 'built-in exercise library readable');
select pg_temp.check((select count(*) from public.user_profiles) = 1, 'user sees only own profile');

-- ---------- User B must not see or touch A's data ----------
reset role;
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');

select pg_temp.check((select count(*) from public.food_entries) = 0, 'B cannot read A food entries');
select pg_temp.check((select count(*) from public.food_items where user_id is not null) = 0, 'B cannot read A custom foods');
select pg_temp.check((select count(*) from public.workout_sessions) = 0, 'B cannot read A workouts');
select pg_temp.check((select count(*) from public.workout_sets) = 0, 'B cannot read A sets');
select pg_temp.check((select count(*) from public.body_measurements) = 0, 'B cannot read A body measurements');
select pg_temp.check((select count(*) from public.users) = 1, 'B sees only own users row');
select pg_temp.check((select count(*) from storage.objects) = 0, 'B cannot list A progress photos');
select pg_temp.check((select count(*) from public.exercise_library) = 757, 'B can read built-in exercise library');

do $$
declare n int;
begin
  update public.food_entries set calories = 0 where id = 'a2000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: B updated A entry'; end if;
  delete from public.workout_sessions where id = 'a3000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: B deleted A workout'; end if;
  delete from storage.objects where name like 'aaaaaaaa%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: B deleted A photo'; end if;
  raise notice 'PASS: B cannot update/delete A rows or photos';
end $$;

do $$
begin
  begin
    insert into public.food_entries (id, user_id, date, meal, name, quantity, unit, calories, source)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', 'lunch', 'spoof', 1, 'g', 1, 'user');
    raise exception 'FAIL: B inserted a row owned by A';
  exception when insufficient_privilege then raise notice 'PASS: B cannot insert rows owned by A';
  end;
  begin
    insert into public.workout_exercises (id, user_id, session_id, exercise_id)
    select gen_random_uuid(), 'bbbbbbbb-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000001', id
    from public.exercise_library limit 1;
    raise exception 'FAIL: B attached an exercise to A workout';
  exception when insufficient_privilege then raise notice 'PASS: B cannot attach children to A parent rows';
  end;
  begin
    insert into public.food_entries (id, user_id, date, meal, food_item_id, name, quantity, unit, calories, source)
    values (gen_random_uuid(), 'bbbbbbbb-0000-0000-0000-000000000002', '2026-12-08', 'lunch', 'a1000000-0000-0000-0000-000000000001', 'x', 1, 'g', 1, 'user');
    raise exception 'FAIL: B referenced A private food';
  exception when insufficient_privilege then raise notice 'PASS: B cannot reference A private food';
  end;
  begin
    insert into public.exercise_library (id, user_id, name, primary_muscle, exercise_type)
    values (gen_random_uuid(), null, 'Fake global', 'chest', 'weight_reps');
    raise exception 'FAIL: B created a shared library row';
  exception when insufficient_privilege then raise notice 'PASS: users cannot create shared catalogue rows';
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('progress-photos', 'aaaaaaaa-0000-0000-0000-000000000001/evil.jpg');
    raise exception 'FAIL: B uploaded into A photo folder';
  exception when insufficient_privilege then raise notice 'PASS: B cannot upload into A photo folder';
  end;
end $$;

-- ---------- anon sees nothing ----------
reset role;
set role anon;
do $$
begin
  begin
    perform 1 from public.food_entries;
    raise exception 'FAIL: anon read food_entries';
  exception when insufficient_privilege then raise notice 'PASS: anonymous clients have no table access';
  end;
end $$;

-- ---------- Sync semantics ----------
reset role;
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');

-- Upsert of the same id twice must not duplicate (offline retry).
insert into public.water_entries (id, user_id, date, amount_ml, updated_at)
values ('a7000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', 250, '2026-12-08T10:00:00Z')
on conflict (id) do update set amount_ml = excluded.amount_ml, updated_at = excluded.updated_at;
insert into public.water_entries (id, user_id, date, amount_ml, updated_at)
values ('a7000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', 250, '2026-12-08T10:00:00Z')
on conflict (id) do update set amount_ml = excluded.amount_ml, updated_at = excluded.updated_at;
select pg_temp.check((select count(*) from public.water_entries) = 1, 'retried upsert does not duplicate');

-- A newer edit followed by a late-arriving older edit: the newer one must win.
update public.water_entries set amount_ml = 500, updated_at = '2026-12-08T11:00:00Z' where id = 'a7000000-0000-0000-0000-000000000001';
update public.water_entries set amount_ml = 100, updated_at = '2026-12-08T10:30:00Z' where id = 'a7000000-0000-0000-0000-000000000001';
select pg_temp.check((select amount_ml from public.water_entries where id = 'a7000000-0000-0000-0000-000000000001') = 500, 'stale write is ignored (last-write-wins)');

-- Ownership cannot be changed via update (the trigger pins user_id to the original owner)
update public.water_entries set user_id = 'bbbbbbbb-0000-0000-0000-000000000002', updated_at = '2026-12-08T12:00:00Z'
where id = 'a7000000-0000-0000-0000-000000000001';
reset role;
select pg_temp.check((select user_id from public.water_entries where id = 'a7000000-0000-0000-0000-000000000001') = 'aaaaaaaa-0000-0000-0000-000000000001', 'ownership cannot be transferred');
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');

-- ---------- Validation ----------
do $$
begin
  begin
    insert into public.food_entries (id, user_id, date, meal, name, quantity, unit, calories, source)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', 'lunch', 'bad', 1, 'g', -5, 'user');
    raise exception 'FAIL: negative calories accepted';
  exception when check_violation then raise notice 'PASS: negative calories rejected';
  end;
  begin
    insert into public.food_entries (id, user_id, date, meal, name, quantity, unit, calories, source)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', 'brunch', 'bad', 1, 'g', 5, 'user');
    raise exception 'FAIL: invalid meal accepted';
  exception when check_violation then raise notice 'PASS: invalid meal rejected';
  end;
  begin
    insert into public.body_measurements (id, user_id, date, measured_at, weight_kg)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-08', now(), 5);
    raise exception 'FAIL: implausible weight accepted';
  exception when check_violation then raise notice 'PASS: implausible body weight rejected';
  end;
  begin
    insert into public.body_measurements (id, user_id, date, measured_at, weight_kg, source, healthkit_uuid)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-07', now(), 82, 'healthkit', 'HK-1');
    insert into public.body_measurements (id, user_id, date, measured_at, weight_kg, source, healthkit_uuid)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', '2026-12-07', now(), 82, 'healthkit', 'HK-1');
    raise exception 'FAIL: duplicate HealthKit sample accepted';
  exception when unique_violation then raise notice 'PASS: duplicate HealthKit import rejected';
  end;
end $$;

-- ---------- Claude connector keys ----------
reset role;
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.connector_tokens (token_hash, label, timezone) values (repeat('a', 64), 'Claude', 'Asia/Riyadh');
select pg_temp.check((select user_id from public.connector_tokens) = 'aaaaaaaa-0000-0000-0000-000000000001', 'connector key defaults to the signed-in owner');
do $$
begin
  begin
    insert into public.connector_tokens (user_id, token_hash) values ('bbbbbbbb-0000-0000-0000-000000000002', repeat('b', 64));
    raise exception 'FAIL: A made a key for B';
  exception when insufficient_privilege then raise notice 'PASS: nobody can make a connector key for another user';
  end;
  begin
    update public.connector_tokens set token_hash = repeat('c', 64);
    raise exception 'FAIL: A changed a key hash';
  exception when insufficient_privilege then raise notice 'PASS: a key hash can never be changed';
  end;
  begin
    insert into public.connector_tokens (token_hash) values ('not-a-hash');
    raise exception 'FAIL: stored a plain key';
  exception when check_violation then raise notice 'PASS: only SHA-256 hashes are stored';
  end;
end $$;
update public.connector_tokens set revoked_at = now();
select pg_temp.check((select revoked_at is not null from public.connector_tokens), 'owner can revoke a connector key');
insert into public.connector_tokens (token_hash) select lpad(to_hex(g), 64, '0') from generate_series(1, 5) g;
do $$
begin
  begin
    insert into public.connector_tokens (token_hash) values (repeat('d', 64));
    raise exception 'FAIL: sixth active key allowed';
  exception when check_violation then raise notice 'PASS: at most 5 active connector keys';
  end;
end $$;
reset role;
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.connector_tokens) = 0, 'B cannot see A connector keys');
do $$
declare n int;
begin
  update public.connector_tokens set revoked_at = null;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: B un-revoked A key'; end if;
  delete from public.connector_tokens;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: B deleted A keys'; end if;
  raise notice 'PASS: B cannot change or delete A connector keys';
end $$;
reset role;
set role anon;
do $$
begin
  begin
    perform 1 from public.connector_tokens;
    raise exception 'FAIL: anon read connector_tokens';
  exception when insufficient_privilege then raise notice 'PASS: anonymous clients cannot read connector keys';
  end;
end $$;

-- ---------- Cascades ----------
reset role;
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.check((select count(*) from public.food_entries where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0
  and (select count(*) from public.workout_sets where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0
  and (select count(*) from public.user_profiles where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0
  and (select count(*) from public.connector_tokens where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0,
  'deleting an account removes all of its data');

\echo 'ALL DATABASE TESTS PASSED'
