import { useMemo } from 'react';
import { nowIso, today, toDateKey } from '@/lib/dates';
import { idFromName } from '@/lib/ids';
import type { Point } from '@/lib/stats';
import { deleteRow, insertRow, updateRow, upsertRow, useDb, useRows } from '@/store/db';
import type { BodyMeasurement, DailyActivity, ISODate, MeasurementField } from '@/types/models';

export const MEASUREMENT_FIELDS: MeasurementField[] = ['weight_kg', 'body_fat_pct', 'waist_cm', 'chest_cm', 'arms_cm', 'thighs_cm', 'hips_cm', 'neck_cm'];

/** Plausible ranges, identical to the database CHECK constraints. */
export const MEASUREMENT_LIMITS: Record<MeasurementField, [number, number]> = {
  weight_kg: [20, 400], body_fat_pct: [2, 75], waist_cm: [30, 250], chest_cm: [30, 250], arms_cm: [10, 100],
  thighs_cm: [20, 150], hips_cm: [30, 250], neck_cm: [15, 80],
};

export type MeasurementInput = Partial<Record<MeasurementField, number | null>> & { date?: ISODate; notes?: string | null };

export function validateMeasurement(m: MeasurementInput): MeasurementField[] {
  return MEASUREMENT_FIELDS.filter((f) => {
    const v = m[f];
    return v != null && (v < MEASUREMENT_LIMITS[f][0] || v > MEASUREMENT_LIMITS[f][1]);
  });
}

export function addMeasurement(m: MeasurementInput): BodyMeasurement {
  const date = m.date ?? today();
  const measured_at = date === today() ? nowIso() : new Date(`${date}T12:00:00`).toISOString();
  return insertRow('body_measurements', {
    date, measured_at,
    weight_kg: m.weight_kg ?? null, body_fat_pct: m.body_fat_pct ?? null, waist_cm: m.waist_cm ?? null, chest_cm: m.chest_cm ?? null,
    arms_cm: m.arms_cm ?? null, thighs_cm: m.thighs_cm ?? null, hips_cm: m.hips_cm ?? null, neck_cm: m.neck_cm ?? null,
    source: 'manual', healthkit_uuid: null, notes: m.notes ?? null,
  });
}

export function updateMeasurement(id: string, m: MeasurementInput) {
  updateRow('body_measurements', id, m as Partial<BodyMeasurement>);
}

export function deleteMeasurement(id: string) {
  deleteRow('body_measurements', id);
}

export function useMeasurements(): BodyMeasurement[] {
  const rows = useRows('body_measurements');
  return useMemo(() => [...rows].sort((a, b) => (a.measured_at < b.measured_at ? -1 : 1)), [rows]);
}

export function seriesFor(rows: BodyMeasurement[], field: MeasurementField): Point[] {
  return rows.filter((r) => r[field] != null).map((r) => ({ date: r.date, value: r[field] as number }));
}

export function useWeightSeries(): Point[] {
  const rows = useMeasurements();
  return useMemo(() => seriesFor(rows, 'weight_kg'), [rows]);
}

export function latestValue(rows: BodyMeasurement[], field: MeasurementField): number | null {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i][field] != null) return rows[i][field] as number;
  return null;
}

// ---------------------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------------------
export function addWater(amountMl: number, date: ISODate = today()) {
  return insertRow('water_entries', { date, amount_ml: Math.round(amountMl), logged_at: nowIso() });
}

export function deleteWater(id: string) {
  deleteRow('water_entries', id);
}

export function useWaterForDate(date: ISODate) {
  const rows = useRows('water_entries', (w) => w.date === date, [date]);
  return useMemo(() => ({ entries: [...rows].sort((a, b) => (a.logged_at < b.logged_at ? 1 : -1)), total: rows.reduce((s, r) => s + r.amount_ml, 0) }), [rows]);
}

// ---------------------------------------------------------------------------------------
// Daily activity (one row per day; id derived from user + date so devices converge)
// ---------------------------------------------------------------------------------------
export function activityId(date: ISODate) {
  return idFromName(`${useDb.getState().userId}:activity:${date}`);
}

export function setDailyActivity(date: ISODate, patch: Partial<Pick<DailyActivity, 'steps' | 'active_energy_kcal' | 'exercise_minutes' | 'source'>>) {
  const id = activityId(date);
  const existing = useDb.getState().daily_activity[id];
  if (existing && !existing.deleted_at) {
    const changed = Object.entries(patch).some(([k, v]) => (existing as unknown as Record<string, unknown>)[k] !== v);
    if (!changed) return existing;
  }
  const base: Partial<DailyActivity> = existing ?? { date, steps: null, active_energy_kcal: null, exercise_minutes: null, source: 'manual' };
  return upsertRow('daily_activity', id, { ...base, ...patch });
}

export function useDailyActivity(date: ISODate): DailyActivity | undefined {
  return useDb((s) => {
    const r = s.daily_activity[idFromName(`${s.userId}:activity:${date}`)];
    return r && !r.deleted_at ? r : undefined;
  });
}

export const dateOf = (iso: string) => toDateKey(new Date(iso));
