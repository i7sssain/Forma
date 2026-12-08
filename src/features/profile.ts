import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { upsertRow, useDb } from '@/store/db';
import { cmToDisplay, fmt, kgToDisplay } from '@/lib/units';
import type { UserProfile } from '@/types/models';

export const DEFAULT_PROFILE: Omit<UserProfile, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'> = {
  display_name: null,
  sex: null,
  birth_date: null,
  height_cm: null,
  target_weight_kg: null,
  activity_level: null,
  goal: null,
  goal_pace_kg_per_week: null,
  weekly_training_days: null,
  unit_weight: 'kg',
  unit_length: 'cm',
  language: 'en',
  theme: 'system',
  water_target_ml: 2500,
  add_exercise_calories: false,
  onboarding_completed: false,
  workout_prefs: { default_rest_seconds: 90, show_previous: true, plate_increment_kg: 2.5 },
  notification_prefs: {
    meal_reminders: false,
    meal_times: { breakfast: '08:30', lunch: '13:00', dinner: '19:30', snacks: '16:30' },
    water_reminders: false,
    weigh_in_reminder: false,
    weigh_in_time: '07:30',
    rest_timer_alerts: true,
  },
  health_prefs: { enabled: false, read_weight: true, read_steps: true, read_active_energy: true, read_workouts: true, write_workouts: true, write_weight: false },
  privacy_prefs: { sync_photos: true },
};

export function useProfile(): UserProfile {
  const uid = useDb((s) => s.userId);
  const row = useDb((s) => (s.userId ? s.user_profiles[s.userId] : undefined));
  return (row ?? { ...DEFAULT_PROFILE, id: uid ?? '', user_id: uid ?? '', created_at: '', updated_at: '', deleted_at: null }) as UserProfile;
}

export function getProfile(): UserProfile {
  const s = useDb.getState();
  const row = s.userId ? s.user_profiles[s.userId] : undefined;
  return (row ?? { ...DEFAULT_PROFILE, id: s.userId ?? '', user_id: s.userId ?? '' }) as UserProfile;
}

export function saveProfile(patch: Partial<UserProfile>) {
  const uid = useDb.getState().userId;
  if (!uid) return;
  const existing = useDb.getState().user_profiles[uid];
  // Merge JSON preference objects so a partial patch never wipes sibling settings.
  const merged: Partial<UserProfile> = { ...patch };
  for (const k of ['workout_prefs', 'notification_prefs', 'health_prefs', 'privacy_prefs'] as const) {
    if (patch[k]) merged[k] = { ...(existing?.[k] ?? DEFAULT_PROFILE[k]), ...patch[k] } as never;
  }
  upsertRow('user_profiles', uid, existing ? merged : { ...DEFAULT_PROFILE, ...merged });
}

/** Unit-aware formatters bound to the user's preferences and language. */
export function useUnits() {
  const p = useProfile();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const w = p.unit_weight;
  const l = p.unit_length;
  return {
    weightUnit: w,
    lengthUnit: l,
    weightLabel: t(`units.${w}`),
    lengthLabel: t(`units.${l}`),
    weight: useCallback((kg: number | null | undefined, digits = 1) => (kg == null ? '–' : `${fmt(kgToDisplay(kg, w), digits, lang)} ${t(`units.${w}`)}`), [w, lang, t]),
    weightValue: useCallback((kg: number) => kgToDisplay(kg, w), [w]),
    length: useCallback((cm: number | null | undefined, digits = 1) => (cm == null ? '–' : `${fmt(cmToDisplay(cm, l), digits, lang)} ${t(`units.${l}`)}`), [l, lang, t]),
    lengthValue: useCallback((cm: number) => cmToDisplay(cm, l), [l]),
    num: useCallback((n: number | null | undefined, digits = 0) => fmt(n, digits, lang), [lang]),
    kcal: useCallback((n: number | null | undefined) => fmt(n, 0, lang), [lang]),
    grams: useCallback((n: number | null | undefined, digits = 0) => (n == null ? '–' : `${fmt(n, digits, lang)} ${t('units.g')}`), [lang, t]),
  };
}
