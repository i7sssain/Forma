import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { getRows } from '@/store/db';
import { TABLES } from '@/types/models';
import { getExercise } from './workouts';

function csvCell(v: unknown): string {
  if (v == null) return '';
  const s = Array.isArray(v) || typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
}

export function foodDiaryCsv(): string {
  const rows = getRows('food_entries').sort((a, b) => (a.date + a.meal + a.sort_order < b.date + b.meal + b.sort_order ? -1 : 1));
  return toCsv(
    ['date', 'meal', 'food', 'brand', 'quantity', 'unit', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg', 'source', 'verified', 'estimated'],
    rows.map((e) => [e.date, e.meal, e.name, e.brand, e.quantity, e.unit, e.calories, e.protein_g, e.carbs_g, e.fat_g, e.fiber_g, e.sugar_g, e.sat_fat_g, e.sodium_mg, e.source, e.is_verified, e.is_estimated]),
  );
}

export function workoutsCsv(): string {
  const sessions = Object.fromEntries(getRows('workout_sessions').filter((s) => s.status === 'completed').map((s) => [s.id, s]));
  const wes = Object.fromEntries(getRows('workout_exercises').map((w) => [w.id, w]));
  const sets = getRows('workout_sets').filter((s) => s.completed && sessions[s.session_id] && wes[s.workout_exercise_id]);
  sets.sort((a, b) => {
    const sa = sessions[a.session_id].started_at;
    const sb = sessions[b.session_id].started_at;
    return sa === sb ? wes[a.workout_exercise_id].sort_order - wes[b.workout_exercise_id].sort_order || a.set_index - b.set_index : sa < sb ? -1 : 1;
  });
  return toCsv(
    ['workout_date', 'workout', 'duration_min', 'exercise', 'set', 'set_type', 'weight_kg', 'reps', 'duration_s', 'personal_record'],
    sets.map((s) => {
      const session = sessions[s.session_id];
      return [session.started_at, session.name, session.duration_seconds ? Math.round(session.duration_seconds / 60) : '', getExercise(wes[s.workout_exercise_id].exercise_id)?.name ?? '', s.set_index + 1, s.set_type, s.weight_kg, s.reps, s.duration_seconds, s.is_pr];
    }),
  );
}

export function bodyCsv(): string {
  const rows = getRows('body_measurements').sort((a, b) => (a.measured_at < b.measured_at ? -1 : 1));
  return toCsv(
    ['date', 'weight_kg', 'body_fat_pct', 'waist_cm', 'chest_cm', 'arms_cm', 'thighs_cm', 'hips_cm', 'neck_cm', 'source'],
    rows.map((m) => [m.date, m.weight_kg, m.body_fat_pct, m.waist_cm, m.chest_cm, m.arms_cm, m.thighs_cm, m.hips_cm, m.neck_cm, m.source]),
  );
}

export function waterCsv(): string {
  const rows = getRows('water_entries').sort((a, b) => (a.logged_at < b.logged_at ? -1 : 1));
  return toCsv(['date', 'logged_at', 'amount_ml'], rows.map((w) => [w.date, w.logged_at, w.amount_ml]));
}

export function fullBackupJson(): string {
  return JSON.stringify({ app: 'Forma', version: 1, exported_at: new Date().toISOString(), tables: Object.fromEntries(TABLES.map((t) => [t, getRows(t)])) }, null, 2);
}

export type ExportKind = 'food' | 'workouts' | 'body' | 'water' | 'backup';

/**
 * Hands a text file to the system: the share sheet on iPhone (Save to Files, AirDrop, Mail…);
 * on the web the share sheet when the browser supports sharing files, else a download.
 * Returns false only when the user cancelled the share sheet.
 */
export async function shareTextFile(name: string, content: string, mime: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const file = new window.File([content], name, { type: mime });
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: name });
        return true;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return false;
        // Sharing refused (e.g. no user gesture): fall back to a download.
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    return true;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType: mime, UTI: mime === 'text/csv' ? 'public.comma-separated-values-text' : 'public.json', dialogTitle: name });
  return true;
}

export async function exportAndShare(kind: ExportKind): Promise<boolean> {
  const stamp = new Date().toISOString().slice(0, 10);
  const map: Record<ExportKind, [string, () => string, string]> = {
    food: [`forma-food-diary-${stamp}.csv`, foodDiaryCsv, 'text/csv'],
    workouts: [`forma-workouts-${stamp}.csv`, workoutsCsv, 'text/csv'],
    body: [`forma-body-${stamp}.csv`, bodyCsv, 'text/csv'],
    water: [`forma-water-${stamp}.csv`, waterCsv, 'text/csv'],
    backup: [`forma-backup-${stamp}.json`, fullBackupJson, 'application/json'],
  };
  const [name, build, mime] = map[kind];
  return shareTextFile(name, build(), mime);
}
