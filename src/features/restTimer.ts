import { create } from 'zustand';

import { cancelRestTimerAlert, scheduleRestTimerAlert } from './notifications';
import { getProfile } from './profile';

/**
 * Rest timer based on an absolute end time, so it stays correct while the app is
 * backgrounded or the screen re-renders. A local notification fires when it ends.
 */
interface RestTimerState {
  endsAt: number | null;
  duration: number;
  start: (seconds: number) => void;
  adjust: (delta: number) => void;
  stop: () => void;
}

const alertsEnabled = () => getProfile().notification_prefs.rest_timer_alerts !== false;

export const useRestTimer = create<RestTimerState>()((set, get) => ({
  endsAt: null,
  duration: 0,
  start: (seconds) => {
    if (seconds <= 0) return;
    set({ endsAt: Date.now() + seconds * 1000, duration: seconds });
    if (alertsEnabled()) void scheduleRestTimerAlert(seconds).catch(() => undefined);
  },
  adjust: (delta) => {
    const { endsAt, duration } = get();
    if (!endsAt) return;
    const next = endsAt + delta * 1000;
    const remaining = (next - Date.now()) / 1000;
    if (remaining <= 0) return get().stop();
    set({ endsAt: next, duration: Math.max(1, duration + delta) });
    if (alertsEnabled()) void scheduleRestTimerAlert(remaining).catch(() => undefined);
  },
  stop: () => {
    set({ endsAt: null, duration: 0 });
    void cancelRestTimerAlert().catch(() => undefined);
  },
}));

export const DEFAULT_REST_SECONDS = 90;
export const restFor = (exerciseRest: number | null | undefined) => exerciseRest ?? getProfile().workout_prefs.default_rest_seconds ?? DEFAULT_REST_SECONDS;
