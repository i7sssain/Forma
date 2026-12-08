import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import i18n from '@/i18n';
import type { MealType, NotificationPrefs } from '@/types/models';

const isNative = Platform.OS !== 'web';

if (isNative) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!isNative) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const req = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  return req.granted;
}

const REMINDER_PREFIX = 'forma-reminder-';
const REST_ID = 'forma-rest-timer';

function parseTime(hhmm: string | undefined, fallback: [number, number]): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  if (!m) return fallback;
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

/** Re-creates all daily reminders from the user's preferences. */
export async function rescheduleReminders(prefs: NotificationPrefs): Promise<void> {
  if (!isNative) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((n) => n.identifier.startsWith(REMINDER_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  const daily = async (id: string, title: string, body: string, [hour, minute]: [number, number]) =>
    Notifications.scheduleNotificationAsync({
      identifier: REMINDER_PREFIX + id,
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
    });
  const t = i18n.t.bind(i18n);
  if (prefs.meal_reminders) {
    const defaults: Record<MealType, [number, number]> = { breakfast: [8, 30], lunch: [13, 0], dinner: [19, 30], snacks: [16, 30] };
    for (const meal of Object.keys(defaults) as MealType[]) {
      await daily(`meal-${meal}`, t('notifications.mealTitle', { meal: t(`meals.${meal}`) }), t('notifications.mealBody'), parseTime(prefs.meal_times?.[meal], defaults[meal]));
    }
  }
  if (prefs.water_reminders) {
    for (const hour of [10, 12, 14, 16, 18, 20]) await daily(`water-${hour}`, t('notifications.waterTitle'), t('notifications.waterBody'), [hour, 0]);
  }
  if (prefs.weigh_in_reminder) {
    await daily('weigh-in', t('notifications.weighTitle'), t('notifications.weighBody'), parseTime(prefs.weigh_in_time, [7, 30]));
  }
}

/** Alerts the user when a rest timer ends, even if the app is in the background. */
export async function scheduleRestTimerAlert(seconds: number) {
  if (!isNative) return;
  await cancelRestTimerAlert();
  await Notifications.scheduleNotificationAsync({
    identifier: REST_ID,
    content: { title: i18n.t('notifications.restTitle'), body: i18n.t('notifications.restBody'), sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.max(1, Math.round(seconds)) },
  });
}

export async function cancelRestTimerAlert() {
  if (!isNative) return;
  await Notifications.cancelScheduledNotificationAsync(REST_ID).catch(() => undefined);
}
