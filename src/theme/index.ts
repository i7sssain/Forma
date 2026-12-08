import { useColorScheme } from 'react-native';
import { useDb } from '@/store/db';
import { darkColors, lightColors, type ThemeColors } from './colors';

export * from './colors';
export * from './typography';

/** The user's theme preference (system / light / dark). */
export function useThemePreference(): 'system' | 'light' | 'dark' {
  return useDb((s) => (s.userId ? s.user_profiles[s.userId]?.theme : undefined) ?? 'system');
}

export function useTheme(): ThemeColors {
  const system = useColorScheme();
  const pref = useThemePreference();
  const scheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  return scheme === 'dark' ? darkColors : lightColors;
}
