import { Platform } from 'react-native';
import * as HK from '@kingstinct/react-native-healthkit';

import { addDays, dateRange, fromDateKey, toDateKey, today } from '@/lib/dates';
import { getRows, insertRow, updateRow, useDb } from '@/store/db';
import type { BodyMeasurement, HealthPrefs, WorkoutSession } from '@/types/models';
import { activityId, setDailyActivity } from './body';
import { getProfile } from './profile';

/**
 * Apple Health integration (HealthKit). Requires a development/production build (not Expo Go)
 * and the HealthKit capability, which the config plugin in app.config.ts adds.
 * Every read/write type is requested only when the user enables it in Settings.
 */
export const healthAvailable = (): boolean => {
  if (Platform.OS !== 'ios') return false;
  try {
    return HK.isHealthDataAvailable();
  } catch {
    return false;
  }
};

const BODY_MASS = 'HKQuantityTypeIdentifierBodyMass' as const;
const STEPS = 'HKQuantityTypeIdentifierStepCount' as const;
const ACTIVE_ENERGY = 'HKQuantityTypeIdentifierActiveEnergyBurned' as const;
const WORKOUT = 'HKWorkoutTypeIdentifier' as const;

export async function requestHealthPermissions(prefs: HealthPrefs): Promise<boolean> {
  if (!healthAvailable()) return false;
  const toRead: string[] = [];
  const toShare: string[] = [];
  if (prefs.read_weight) toRead.push(BODY_MASS);
  if (prefs.read_steps) toRead.push(STEPS);
  if (prefs.read_active_energy) toRead.push(ACTIVE_ENERGY);
  if (prefs.read_workouts) toRead.push(WORKOUT);
  if (prefs.write_workouts) toShare.push(WORKOUT, ACTIVE_ENERGY);
  if (prefs.write_weight) toShare.push(BODY_MASS);
  if (!toRead.length && !toShare.length) return true;
  return HK.requestAuthorization({ toRead: toRead as never, toShare: toShare as never });
}

/** Imports body-mass samples, skipping ones already imported or written by Forma itself. */
export async function importWeights(days = 90): Promise<number> {
  const prefs = getProfile().health_prefs;
  if (!healthAvailable() || !prefs.enabled || !prefs.read_weight) return 0;
  const samples = await HK.queryQuantitySamples(BODY_MASS, {
    limit: 0,
    unit: 'kg',
    filter: { date: { startDate: fromDateKey(addDays(today(), -days)) } },
  });
  const existing = getRows('body_measurements');
  const known = new Set(existing.map((m) => m.healthkit_uuid).filter(Boolean));
  const ownIds = new Set(existing.map((m) => m.id));
  let imported = 0;
  for (const s of samples) {
    const meta = s.metadata as Record<string, unknown> | undefined;
    if (known.has(s.uuid) || (typeof meta?.HKExternalUUID === 'string' && ownIds.has(meta.HKExternalUUID))) continue;
    if (!(s.quantity >= 20 && s.quantity <= 400)) continue;
    insertRow('body_measurements', {
      date: toDateKey(s.startDate), measured_at: s.startDate.toISOString(), weight_kg: Math.round(s.quantity * 100) / 100,
      body_fat_pct: null, waist_cm: null, chest_cm: null, arms_cm: null, thighs_cm: null, hips_cm: null, neck_cm: null,
      source: 'healthkit', healthkit_uuid: s.uuid, notes: null,
    });
    known.add(s.uuid);
    imported++;
  }
  return imported;
}

/** Reads steps, active energy and workout minutes for the last `days` days into daily_activity. */
export async function syncActivity(days = 7, overrideDates: string[] = []): Promise<void> {
  const prefs = getProfile().health_prefs;
  if (!healthAvailable() || !prefs.enabled) return;
  const activity = useDb.getState().daily_activity;
  for (const date of dateRange(addDays(today(), -(days - 1)), today())) {
    // Values the user typed in are kept unless they ask to replace that day with Health data.
    const existing = activity[activityId(date)];
    if (existing && !existing.deleted_at && existing.source === 'manual' && !overrideDates.includes(date)) continue;
    const startDate = fromDateKey(date);
    const endDate = fromDateKey(addDays(date, 1));
    const filter = { date: { startDate, endDate } };
    const patch: { steps?: number | null; active_energy_kcal?: number | null; exercise_minutes?: number | null; source: 'healthkit' } = { source: 'healthkit' };
    if (prefs.read_steps) {
      const r = await HK.queryStatisticsForQuantity(STEPS, ['cumulativeSum'], { filter, unit: 'count' });
      patch.steps = r.sumQuantity ? Math.round(r.sumQuantity.quantity) : null;
    }
    if (prefs.read_active_energy) {
      const r = await HK.queryStatisticsForQuantity(ACTIVE_ENERGY, ['cumulativeSum'], { filter, unit: 'kcal' });
      patch.active_energy_kcal = r.sumQuantity ? Math.round(r.sumQuantity.quantity) : null;
    }
    if (prefs.read_workouts) {
      const workouts = await HK.queryWorkoutSamples({ limit: 0, filter });
      const minutes = workouts.reduce((sum, w) => sum + (w.endDate.getTime() - w.startDate.getTime()) / 60000, 0);
      patch.exercise_minutes = workouts.length ? Math.round(minutes) : null;
    }
    if (patch.steps != null || patch.active_energy_kcal != null || patch.exercise_minutes != null) setDailyActivity(date, patch);
  }
}

/** Writes a finished workout to Apple Health once (tracked via healthkit_uuid). */
export async function writeWorkout(session: WorkoutSession): Promise<void> {
  const prefs = getProfile().health_prefs;
  if (!healthAvailable() || !prefs.enabled || !prefs.write_workouts || session.healthkit_uuid || !session.ended_at) return;
  const w = await HK.saveWorkoutSample(
    HK.WorkoutActivityType.traditionalStrengthTraining,
    [],
    new Date(session.started_at),
    new Date(session.ended_at),
    undefined,
    { HKExternalUUID: session.id },
  );
  updateRow('workout_sessions', session.id, { healthkit_uuid: w.uuid });
}

export async function writeWeight(m: BodyMeasurement): Promise<void> {
  const prefs = getProfile().health_prefs;
  if (!healthAvailable() || !prefs.enabled || !prefs.write_weight || m.source !== 'manual' || m.weight_kg == null) return;
  const at = new Date(m.measured_at);
  await HK.saveQuantitySample(BODY_MASS, 'kg', m.weight_kg, at, at, { HKExternalUUID: m.id });
}

export async function refreshFromHealth(overrideDates: string[] = []) {
  try {
    await importWeights();
    await syncActivity(7, overrideDates);
  } catch (e) {
    console.warn('[health] refresh failed', e);
  }
}
