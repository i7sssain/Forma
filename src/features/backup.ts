import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { commit, useDb, type Change } from '@/store/db';
import { TABLES, type SyncedRow, type TableName } from '@/types/models';

import { exportAndShare } from './exportData';

/**
 * Backup and restore of everything the user logged (one JSON file).
 *  - Backup: the same file as Export → Full backup, handed to the share sheet so it can be
 *    saved to Files / iCloud Drive.
 *  - Restore: merges the file into the current data. Nothing is deleted; for a record that
 *    exists in both, the more recently edited version wins (the same rule sync uses).
 * Progress photos are not in the file (they are images, kept separately).
 */

export type BackupTables = Partial<Record<TableName, SyncedRow[]>>;
export interface ParsedBackup {
  exportedAt: string | null;
  tables: BackupTables;
  counts: Partial<Record<TableName, number>>;
  total: number;
}
export type BackupError = 'bad_json' | 'not_forma' | 'newer_version' | 'empty';

const isRow = (r: unknown): r is SyncedRow =>
  !!r && typeof r === 'object' && typeof (r as SyncedRow).id === 'string' && typeof (r as SyncedRow).updated_at === 'string' && !Number.isNaN(Date.parse((r as SyncedRow).updated_at));

export function parseBackup(text: string): ParsedBackup | { error: BackupError } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: 'bad_json' };
  }
  const obj = data as { app?: unknown; version?: unknown; exported_at?: unknown; tables?: unknown };
  if (!obj || obj.app !== 'Forma' || !obj.tables || typeof obj.tables !== 'object') return { error: 'not_forma' };
  if (typeof obj.version === 'number' && obj.version > 1) return { error: 'newer_version' };
  const tables: BackupTables = {};
  const counts: Partial<Record<TableName, number>> = {};
  let total = 0;
  for (const t of TABLES) {
    const rows = (obj.tables as Record<string, unknown>)[t];
    if (!Array.isArray(rows)) continue;
    const valid = rows.filter(isRow).filter((r) => !r.deleted_at);
    if (!valid.length) continue;
    tables[t] = valid;
    counts[t] = valid.length;
    total += valid.length;
  }
  if (!total) return { error: 'empty' };
  return { exportedAt: typeof obj.exported_at === 'string' ? obj.exported_at : null, tables, counts, total };
}

export interface RestoreResult {
  added: number;
  updated: number;
  unchanged: number;
}

export function restoreBackup(backup: ParsedBackup): RestoreResult {
  const state = useDb.getState();
  const uid = state.userId;
  if (!uid) throw new Error('No active user');
  const changes: Change[] = [];
  const result: RestoreResult = { added: 0, updated: 0, unchanged: 0 };
  for (const table of TABLES) {
    const rows = backup.tables[table];
    if (!rows) continue;
    const current = state[table] as Record<string, SyncedRow>;
    for (const r of rows) {
      const id = table === 'user_profiles' ? uid : r.id; // the profile's id is the account id
      const mine = current[id];
      if (mine && !mine.deleted_at && Date.parse(mine.updated_at) >= Date.parse(r.updated_at)) {
        result.unchanged++;
        continue;
      }
      if (mine && !mine.deleted_at) result.updated++;
      else result.added++;
      changes.push({ table, row: { ...r, id, user_id: uid, deleted_at: null } });
    }
  }
  commit(changes);
  return result;
}

/** Opens the file picker and returns the chosen file's text, or null if cancelled. */
export async function pickBackupFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  if (Platform.OS === 'web') {
    if (asset.file) return asset.file.text();
    return (await fetch(asset.uri)).text();
  }
  return new File(asset.uri).text();
}

// ---------------------------------------------------------------------------------------
// Last backup date (shown on Profile, with a reminder after a week)
// ---------------------------------------------------------------------------------------
const lastKey = () => `forma:v1:${useDb.getState().userId}:last-backup`;

export const useBackupInfo = create<{ loadedFor: string | null; lastBackupAt: string | null }>()(() => ({ loadedFor: null, lastBackupAt: null }));

export async function loadBackupInfo(): Promise<void> {
  const uid = useDb.getState().userId;
  if (!uid || useBackupInfo.getState().loadedFor === uid) return;
  const at = await AsyncStorage.getItem(lastKey()).catch(() => null);
  useBackupInfo.setState({ loadedFor: uid, lastBackupAt: at });
}

export async function backupNow(): Promise<boolean> {
  const done = await exportAndShare('backup');
  if (done) {
    const at = new Date().toISOString();
    useBackupInfo.setState({ loadedFor: useDb.getState().userId, lastBackupAt: at });
    await AsyncStorage.setItem(lastKey(), at).catch(() => undefined);
  }
  return done;
}

export const BACKUP_REMINDER_DAYS = 7;
