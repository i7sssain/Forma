import exercisesData from '@/data/exercises.json';
import { searchExercises } from '@/features/workouts';
import { mergeRemoteRows } from '@/store/sync';
import type { Exercise, SyncedRow } from '@/types/models';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => jest.fn()), fetch: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: null }));

const row = (id: string, updated_at: string, extra: object = {}) =>
  ({ id, user_id: 'u1', created_at: '2026-01-01T00:00:00.000Z', updated_at, deleted_at: null, ...extra }) as unknown as SyncedRow;

describe('mergeRemoteRows (last write wins)', () => {
  it('adds rows that only exist on the server and normalises timestamps to ISO Z', () => {
    const { merged, changed } = mergeRemoteRows({}, [row('a', '2026-12-08T10:00:00.123456+00:00')], 'food_entries', {});
    expect(changed).toBe(1);
    expect(merged.a.updated_at).toBe('2026-12-08T10:00:00.123Z');
  });

  it('keeps the newer local row and takes a newer server row', () => {
    const local = { a: row('a', '2026-12-08T10:00:05.000Z', { v: 'local' }), b: row('b', '2026-12-08T10:00:00.000Z', { v: 'local' }) };
    const remote = [row('a', '2026-12-08T10:00:00.5+00:00', { v: 'server' }), row('b', '2026-12-08T10:00:01+00:00', { v: 'server' })];
    const { merged, changed } = mergeRemoteRows(local, remote, 'food_entries', {});
    expect((merged.a as unknown as { v: string }).v).toBe('local');
    expect((merged.b as unknown as { v: string }).v).toBe('server');
    expect(changed).toBe(1);
  });

  it('compares instants, not strings ("+00:00" vs "Z", fractional digits)', () => {
    // As strings, ".5+00:00" sorts before ".400Z", but it is the later time.
    const local = { a: row('a', '2026-12-08T10:00:00.400Z', { v: 'local' }) };
    const { merged } = mergeRemoteRows(local, [row('a', '2026-12-08T10:00:00.5+00:00', { v: 'server' })], 'food_entries', {});
    expect((merged.a as unknown as { v: string }).v).toBe('server');
  });

  it('does not overwrite rows with unsent local edits', () => {
    const local = { a: row('a', '2026-12-08T10:00:00.000Z', { v: 'local' }) };
    const { merged, changed } = mergeRemoteRows(local, [row('a', '2026-12-09T00:00:00Z', { v: 'server' })], 'food_entries', { 'food_entries|a': 1 });
    expect((merged.a as unknown as { v: string }).v).toBe('local');
    expect(changed).toBe(0);
  });

  it('applies a server delete with the same timestamp', () => {
    const local = { a: row('a', '2026-12-08T10:00:00.000Z') };
    const { merged } = mergeRemoteRows(local, [row('a', '2026-12-08T10:00:00+00:00', { deleted_at: '2026-12-08T10:00:00+00:00' })], 'food_entries', {});
    expect(merged.a.deleted_at).toBe('2026-12-08T10:00:00.000Z');
  });
});

describe('exercise search', () => {
  const all = exercisesData as unknown as Exercise[];
  it('matches every word in any order', () => {
    const names = searchExercises(all, 'bench press medium', 'all', 'all').map((e) => e.name);
    expect(names).toContain('Barbell Bench Press - Medium Grip');
    expect(searchExercises(all, 'medium bench', 'all', 'all').map((e) => e.name)).toContain('Barbell Bench Press - Medium Grip');
  });
  it('still filters by muscle and equipment', () => {
    const res = searchExercises(all, 'press', 'chest', 'dumbbell');
    expect(res.length).toBeGreaterThan(0);
    expect(res.every((e) => e.primary_muscle === 'chest' && e.equipment === 'dumbbell')).toBe(true);
  });
  it('returns everything for an empty query', () => {
    expect(searchExercises(all, '  ', 'all', 'all')).toHaveLength(all.length);
  });
});

describe('auth email links', () => {
  // Imported lazily so the session store's other imports use the mocks above.
  const { parseAuthLink, AUTH_REDIRECT_URL } = require('@/store/session') as typeof import('@/store/session');
  it('reads tokens from the fragment (implicit flow) and type from either part', () => {
    const p = parseAuthLink(`${AUTH_REDIRECT_URL}#access_token=a.b.c&refresh_token=r1&type=recovery&expires_in=3600`);
    expect(p).toMatchObject({ access_token: 'a.b.c', refresh_token: 'r1', type: 'recovery' });
  });
  it('reads a PKCE code from the query string', () => {
    expect(parseAuthLink(`${AUTH_REDIRECT_URL}?code=xyz`).code).toBe('xyz');
  });
  it('surfaces errors from expired links', () => {
    const p = parseAuthLink(`${AUTH_REDIRECT_URL}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid`);
    expect(p.error_code).toBe('otp_expired');
  });
});
