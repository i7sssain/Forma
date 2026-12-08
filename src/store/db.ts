import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { nowIso } from '@/lib/dates';
import { newId } from '@/lib/ids';
import { TABLES, type SyncedRow, type TableName, type Tables } from '@/types/models';

/**
 * Local-first data store.
 *  - Every write is applied to memory immediately (instant UI) and persisted to disk.
 *  - Each write adds "table|id" to the outbox; the sync engine uploads outbox rows with
 *    idempotent upserts, so retries after a network failure never create duplicates.
 *  - Deletes are soft (deleted_at) so they propagate to other devices.
 */

export type Collections = { [K in TableName]: Record<string, Tables[K]> };

export interface DbState extends Collections {
  userId: string | null;
  hydrated: boolean;
  /** key "table|id" → number of failed upload attempts */
  outbox: Record<string, number>;
  /** rows the server permanently rejected (validation) — kept for display, not retried */
  rejected: Record<string, string>;
  /** per-table pull cursor (server_updated_at of the newest pulled row) */
  cursors: Partial<Record<TableName, string>>;
}

const emptyCollections = (): Collections => Object.fromEntries(TABLES.map((t) => [t, {}])) as unknown as Collections;

export const useDb = create<DbState>()(() => ({
  ...emptyCollections(),
  userId: null,
  hydrated: false,
  outbox: {},
  rejected: {},
  cursors: {},
}));

export const outboxKey = (table: TableName, id: string) => `${table}|${id}`;

// ---------------------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------------------
const PREFIX = 'forma:v1';
const tableKey = (uid: string, t: TableName) => `${PREFIX}:${uid}:t:${t}`;
const metaKey = (uid: string) => `${PREFIX}:${uid}:meta`;

const dirty = new Set<TableName | 'meta'>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let savePromise: Promise<void> = Promise.resolve();

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flushToDisk();
  }, 250);
}

export async function flushToDisk(): Promise<void> {
  const s = useDb.getState();
  if (!s.userId || !s.hydrated || dirty.size === 0) return savePromise;
  const uid = s.userId;
  const items: [string, string][] = [];
  for (const d of dirty) {
    if (d === 'meta') items.push([metaKey(uid), JSON.stringify({ outbox: s.outbox, rejected: s.rejected, cursors: s.cursors })]);
    else items.push([tableKey(uid, d), JSON.stringify(s[d])]);
  }
  dirty.clear();
  savePromise = savePromise.then(() => AsyncStorage.multiSet(items)).catch((e) => {
    console.warn('[db] failed to persist', e);
  });
  return savePromise;
}

// Never lose a write when the app is backgrounded or killed.
AppState.addEventListener('change', (state) => {
  if (state !== 'active') {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    void flushToDisk();
  }
});

export function markDirty(...keys: (TableName | 'meta')[]) {
  keys.forEach((k) => dirty.add(k));
  scheduleSave();
}

export async function hydrate(userId: string): Promise<void> {
  await flushToDisk();
  const keys = [...TABLES.map((t) => tableKey(userId, t)), metaKey(userId)];
  const pairs = await AsyncStorage.multiGet(keys);
  const next: Partial<DbState> = { ...emptyCollections(), outbox: {}, rejected: {}, cursors: {} };
  pairs.forEach(([key, value], i) => {
    if (!value) return;
    try {
      const parsed = JSON.parse(value);
      if (i < TABLES.length) (next as Record<string, unknown>)[TABLES[i]] = parsed;
      else Object.assign(next, { outbox: parsed.outbox ?? {}, rejected: parsed.rejected ?? {}, cursors: parsed.cursors ?? {} });
    } catch {
      console.warn('[db] corrupt storage key', key);
    }
  });
  useDb.setState({ ...(next as DbState), userId, hydrated: true });
}

export function resetMemory() {
  useDb.setState({ ...emptyCollections(), userId: null, hydrated: false, outbox: {}, rejected: {}, cursors: {} });
}

export async function wipeUserData(userId: string) {
  const keys = [...TABLES.map((t) => tableKey(userId, t)), metaKey(userId)];
  await AsyncStorage.multiRemove(keys);
}

/** Moves data created in local-only mode into a newly signed-in account and queues it for upload. */
export async function adoptLocalData(fromUserId: string, toUserId: string): Promise<number> {
  const keys = TABLES.map((t) => tableKey(fromUserId, t));
  const pairs = await AsyncStorage.multiGet(keys);
  let moved = 0;
  const state = useDb.getState();
  if (state.userId !== toUserId) await hydrate(toUserId);
  const patch: Partial<Collections> = {};
  const outbox = { ...useDb.getState().outbox };
  pairs.forEach(([, value], i) => {
    if (!value) return;
    const table = TABLES[i];
    const rows = JSON.parse(value) as Record<string, SyncedRow>;
    const target = { ...(useDb.getState()[table] as Record<string, SyncedRow>) };
    for (const row of Object.values(rows)) {
      let id = row.id;
      if (table === 'user_profiles') id = toUserId; // profile id must equal the account id
      if (target[id] && target[id].updated_at >= row.updated_at) continue;
      target[id] = { ...row, id, user_id: toUserId, updated_at: nowIso() };
      outbox[outboxKey(table, id)] = 0;
      moved++;
    }
    (patch as Record<string, unknown>)[table] = target;
  });
  useDb.setState({ ...(patch as Partial<DbState>), outbox });
  markDirty(...TABLES, 'meta');
  await flushToDisk();
  await wipeUserData(fromUserId);
  return moved;
}

// ---------------------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------------------
type SyncListener = () => void;
let onLocalChange: SyncListener = () => {};
export function setLocalChangeListener(fn: SyncListener) {
  onLocalChange = fn;
}

type NewRow<T extends TableName> = Omit<Tables[T], 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'> & { id?: string };

export interface Change {
  table: TableName;
  row: SyncedRow;
}

/** Applies several row writes in one state update (one render, one save). */
export function commit(changes: Change[]) {
  if (!changes.length) return;
  const s = useDb.getState();
  const patch: Record<string, Record<string, SyncedRow>> = {};
  const outbox = { ...s.outbox };
  const rejected = { ...s.rejected };
  for (const { table, row } of changes) {
    patch[table] = patch[table] ?? { ...(s[table] as Record<string, SyncedRow>) };
    patch[table][row.id] = row;
    const key = outboxKey(table, row.id);
    outbox[key] = 0;
    delete rejected[key];
  }
  useDb.setState({ ...(patch as unknown as Partial<DbState>), outbox, rejected });
  markDirty(...(Object.keys(patch) as TableName[]), 'meta');
  onLocalChange();
}

function requireUser(): string {
  const uid = useDb.getState().userId;
  if (!uid) throw new Error('No active user');
  return uid;
}

export function buildInsert<T extends TableName>(table: T, data: NewRow<T>): Tables[T] {
  const now = nowIso();
  return {
    ...(data as object),
    id: data.id ?? newId(),
    user_id: requireUser(),
    created_at: now,
    updated_at: now,
    deleted_at: null,
  } as unknown as Tables[T];
}

export function insertRow<T extends TableName>(table: T, data: NewRow<T>): Tables[T] {
  const row = buildInsert(table, data);
  commit([{ table, row: row as unknown as SyncedRow }]);
  return row;
}

export function buildUpdate<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>): Tables[T] | null {
  const current = useDb.getState()[table][id] as Tables[T] | undefined;
  if (!current) return null;
  const { id: _i, user_id: _u, created_at: _c, ...rest } = patch as Record<string, unknown>;
  return { ...current, ...rest, updated_at: nextTimestamp(current.updated_at) } as Tables[T];
}

export function updateRow<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>): Tables[T] | null {
  const row = buildUpdate(table, id, patch);
  if (row) commit([{ table, row: row as unknown as SyncedRow }]);
  return row;
}

/** Creates the row if missing, otherwise updates it (for deterministic ids). */
export function upsertRow<T extends TableName>(table: T, id: string, data: Partial<Tables[T]>): Tables[T] {
  const existing = useDb.getState()[table][id];
  if (existing) return updateRow(table, id, { ...data, deleted_at: null } as Partial<Tables[T]>)!;
  return insertRow(table, { ...(data as NewRow<T>), id });
}

export function deleteRow(table: TableName, id: string) {
  updateRow(table, id, { deleted_at: nowIso() } as never);
}

/** Guarantees strictly increasing updated_at even for edits within the same millisecond. */
function nextTimestamp(previous: string): string {
  const now = Date.now();
  const prev = Date.parse(previous);
  return new Date(Number.isFinite(prev) && now <= prev ? prev + 1 : now).toISOString();
}

// ---------------------------------------------------------------------------------------
// Read hooks
// ---------------------------------------------------------------------------------------
export function useRows<T extends TableName>(table: T, filter?: (row: Tables[T]) => boolean, deps: unknown[] = []): Tables[T][] {
  const map = useDb((s) => s[table]) as Record<string, Tables[T]>;
  // `filter` is usually an inline closure; `deps` lists the values it reads.
  const depKey = JSON.stringify(deps);
  return useMemo(
    () => Object.values(map).filter((r) => !r.deleted_at && (!filter || filter(r))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, depKey],
  );
}

export function useRow<T extends TableName>(table: T, id: string | null | undefined): Tables[T] | undefined {
  return useDb((s) => (id ? (s[table][id] as Tables[T] | undefined) : undefined));
}

export function getRows<T extends TableName>(table: T): Tables[T][] {
  return Object.values(useDb.getState()[table] as Record<string, Tables[T]>).filter((r) => !r.deleted_at);
}
