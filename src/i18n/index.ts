import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DevSettings, I18nManager, Platform } from 'react-native';
import * as Updates from 'expo-updates';

import ar from './ar';
import en from './en';

export type Language = 'en' | 'ar';

const i18n = createInstance();
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ar: { translation: ar } },
  lng: 'en', // English is the default; Arabic is chosen in Settings
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;

export const isRTL = () => (Platform.OS === 'web' ? i18n.language === 'ar' : I18nManager.isRTL);

/**
 * Switches language. Arabic also requires a right-to-left layout, which iOS can only
 * apply after a restart: returns true when the app is reloading to apply it.
 */
export async function applyLanguage(lang: Language, { reload = true } = {}): Promise<boolean> {
  if (i18n.language !== lang) await i18n.changeLanguage(lang);
  const wantRTL = lang === 'ar';
  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined') {
      document.documentElement.dir = wantRTL ? 'rtl' : 'ltr';
      document.documentElement.lang = lang;
    }
    return false;
  }
  if (I18nManager.isRTL === wantRTL) return false;
  I18nManager.allowRTL(wantRTL);
  I18nManager.forceRTL(wantRTL);
  if (!reload) return false;
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    if (__DEV__) {
      DevSettings.reload();
      return true;
    }
    return false; // caller tells the user to reopen the app
  }
}

export function localeTag(): string {
  return i18n.language === 'ar' ? 'ar' : 'en';
}

export function formatDateLabel(date: Date, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(i18n.language === 'ar' ? 'ar' : 'en', opts).format(date);
}

/** Short date for lists, from a YYYY-MM-DD key or an ISO timestamp (local calendar). */
export function shortDate(value: string, withYear = false): string {
  const d = value.length === 10 ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10))) : new Date(value);
  return formatDateLabel(d, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : { weekday: 'short' }) });
}
