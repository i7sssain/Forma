import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { supabase } from '@/lib/supabase';
import { TABLES, type SyncedRow, type TableName } from '@/types/models';
import { markDirty, outboxKey, setLocalChangeListener, useDb, type DbState } from './db';

export type SyncState = 'disabled' | 'idle' | 'syncing' | 'offline' | 'error';

export const useSyncStatus = create<{ state: SyncState; lastSyncedAt: string | null; error: string | null }>()(() => ({
  state: 'disabled',
  lastSyncedAt: null,
  error: null,
}));

const PUSH_CHUNK = 200;
const PULL_PAGE = 1000;
/** Pull overlap protects against rows committed slightly out of timestamp order. */
const CURSOR_OVERLAP_MS = 2 * 60 * 1000;
/** Postgres error classes that will never succeed on retry (constraint / RLS / type errors). */
const PERMANENT_CODES = new Set(['23502', '23503', '23505', '23514', '22P02', '22001', '22003', '42501']);

type ServerRow = SyncedRow & { server_updated_at?: string };

/**
 * Merges pulled rows into a local table (pure; unit-tested).
 * Rules: rows with pending local edits are left alone (they'll be pushed and the server
 * keeps whichever is newer); otherwise the newer updated_at wins.
 */
export function mergeRemoteRows(
  local: Record<string, SyncedRow>,
  remote: ServerRow[],
  table: TableName,
  outbox: Record<string, number>,
): { merged: Record<string, SyncedRow>; changed: number } {
  let changed = 0;
  const merged = { ...local };
  for (const r of remote) {
    if (outbox[outboxKey(table, r.id)] !== undefined) continue;
    const mine = merged[r.id];
    // Compare instants, not strings: the server sends "+00:00" with microseconds, local rows use "Z".
    const theirs = Date.parse(r.updated_at);
    const ours = mine ? Date.parse(mine.updated_at) : NaN;
    if (!mine || !(theirs <= ours) || (r.deleted_at && !mine.deleted_at && theirs >= ours)) {
      const { server_updated_at: _s, ...row } = r;
      merged[r.id] = normalizeNumbers(row as SyncedRow);
      changed++;
    }
  }
  return { merged, changed };
}

/** PostgREST returns numeric columns as numbers already, but timestamps with +00:00; normalise to ISO Z. */
function normalizeNumbers(row: SyncedRow): SyncedRow {
  const out: Record<string, unknown> = { ...row };
  for (const k of ['created_at', 'updated_at', 'deleted_at']) {
    const v = out[k];
    if (typeof v === 'string') out[k] = new Date(v).toISOString();
  }
  return out as unknown as SyncedRow;
}

let running: Promise<void> | null = null;
let rerun = false;
let backoffMs = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let online = true;

export function scheduleSync(delayMs = 1500) {
  if (!supabase) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, Math.max(delayMs, backoffMs));
}

export async function syncNow(): Promise<void> {
  if (!supabase) return;
  if (running) {
    rerun = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        rerun = false;
        await runOnce();
      } while (rerun);
      backoffMs = 0;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      backoffMs = Math.min(backoffMs ? backoffMs * 2 : 5000, 5 * 60 * 1000);
      useSyncStatus.setState({ state: online ? 'error' : 'offline', error: message });
      scheduleSync(backoffMs);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function runOnce() {
  const client = supabase!;
  const state = useDb.getState();
  if (!state.hydrated || !state.userId || state.userId === LOCAL_USER_ID) {
    useSyncStatus.setState({ state: 'disabled' });
    return;
  }
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session || sessionData.session.user.id !== state.userId) {
    useSyncStatus.setState({ state: 'disabled' });
    return;
  }
  if (!online) {
    useSyncStatus.setState({ state: 'offline' });
    return;
  }
  useSyncStatus.setState({ state: 'syncing', error: null });
  await push();
  await pull();
  useSyncStatus.setState({ state: 'idle', lastSyncedAt: new Date().toISOString(), error: null });
}

async function push() {
  const client = supabase!;
  for (const table of TABLES) {
    const s = useDb.getState();
    const keys = Object.keys(s.outbox).filter((k) => k.startsWith(table + '|'));
    if (!keys.length) continue;
    for (let i = 0; i < keys.length; i += PUSH_CHUNK) {
      const chunkKeys = keys.slice(i, i + PUSH_CHUNK);
      const snapshot = useDb.getState()[table] as Record<string, SyncedRow>;
      const rows = chunkKeys.map((k) => snapshot[k.split('|')[1]]).filter(Boolean);
      if (!rows.length) {
        clearOutbox(chunkKeys, {});
        continue;
      }
      const { error } = await client.from(table).upsert(rows as never[], { onConflict: 'id' });
      if (!error) {
        clearOutbox(chunkKeys, Object.fromEntries(rows.map((r) => [r.id, r.updated_at])));
        continue;
      }
      if (!PERMANENT_CODES.has(error.code ?? '')) throw new Error(error.message);
      // A row in this chunk is invalid: retry one by one so a single bad row can't block the rest.
      for (const row of rows) {
        const single = await client.from(table).upsert(row as never, { onConflict: 'id' });
        const key = outboxKey(table, row.id);
        if (!single.error) clearOutbox([key], { [row.id]: row.updated_at });
        else if (PERMANENT_CODES.has(single.error.code ?? '')) reject(key, single.error.message);
        else throw new Error(single.error.message);
      }
    }
  }
}

/** Removes keys from the outbox unless the row was edited again while uploading. */
function clearOutbox(keys: string[], uploadedVersions: Record<string, string>) {
  const s = useDb.getState();
  const outbox = { ...s.outbox };
  for (const key of keys) {
    const [table, id] = key.split('|') as [TableName, string];
    const current = (s[table] as Record<string, SyncedRow>)[id];
    if (!current || uploadedVersions[id] === undefined || current.updated_at === uploadedVersions[id]) delete outbox[key];
  }
  useDb.setState({ outbox });
  markDirty('meta');
}

function reject(key: string, message: string) {
  const s = useDb.getState();
  const outbox = { ...s.outbox };
  delete outbox[key];
  useDb.setState({ outbox, rejected: { ...s.rejected, [key]: message } });
  markDirty('meta');
  console.warn('[sync] server rejected', key, message);
}

async function pull() {
  const client = supabase!;
  for (const table of TABLES) {
    let cursor = useDb.getState().cursors[table];
    for (;;) {
      let q = client.from(table).select('*').order('server_updated_at', { ascending: true }).limit(PULL_PAGE);
      if (cursor) q = q.gt('server_updated_at', new Date(Date.parse(cursor) - CURSOR_OVERLAP_MS).toISOString());
      // Built-in exercises ship inside the app; only pull the user's custom ones.
      if (table === 'exercise_library' || table === 'food_items') q = q.not('user_id', 'is', null);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as ServerRow[];
      if (!rows.length) break;
      const s = useDb.getState();
      const { merged, changed } = mergeRemoteRows(s[table] as Record<string, SyncedRow>, rows, table, s.outbox);
      const newest = rows[rows.length - 1].server_updated_at ?? cursor;
      const advanced = newest && newest !== cursor;
      useDb.setState({ [table]: merged, cursors: { ...s.cursors, [table]: newest } } as unknown as Partial<DbState>);
      markDirty(table, 'meta');
      if (changed === 0 && !advanced) break;
      if (rows.length < PULL_PAGE) break;
      cursor = newest;
    }
  }
}

export const LOCAL_USER_ID = '00000000-0000-4000-8000-000000000000';

let started = false;
export function startSyncEngine() {
  if (started || !supabase) return;
  started = true;
  setLocalChangeListener(() => scheduleSync(1500));
  NetInfo.addEventListener((s) => {
    const wasOnline = online;
    online = s.isConnected !== false && s.isInternetReachable !== false;
    if (online && !wasOnline) {
      backoffMs = 0;
      scheduleSync(500);
    } else if (!online) useSyncStatus.setState({ state: 'offline' });
  });
  AppState.addEventListener('change', (st) => {
    if (st === 'active') scheduleSync(300);
  });
}

export function pendingCount(): number {
  return Object.keys(useDb.getState().outbox).length;
}
