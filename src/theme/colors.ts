/**
 * Forma colour system.
 * Brand: "Ember" orange-red for energy and calories, on calm neutral surfaces.
 * Every semantic colour has a light and a dark value tuned for text contrast on its surface.
 */
export const palette = {
  ember: { light: '#F2542D', dark: '#FF6A3D' },
  protein: { light: '#2F6FEB', dark: '#5B8CFF' },
  carbs: { light: '#E39A12', dark: '#F7B23B' },
  fat: { light: '#D63F7E', dark: '#F0619C' },
  water: { light: '#1AA3D9', dark: '#3CC2F2' },
  activity: { light: '#1FA855', dark: '#34D07A' },
  strength: { light: '#6A4CF5', dark: '#8C74FF' },
};

export interface ThemeColors {
  scheme: 'light' | 'dark';
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  separator: string;
  border: string;
  primary: string;
  primaryText: string;
  primarySoft: string;
  protein: string;
  carbs: string;
  fat: string;
  water: string;
  activity: string;
  strength: string;
  strengthSoft: string;
  success: string;
  warning: string;
  danger: string;
  dangerSoft: string;
  track: string;
  overlay: string;
  shadow: string;
}

const pick = (k: keyof typeof palette, s: 'light' | 'dark') => palette[k][s];

export const lightColors: ThemeColors = {
  scheme: 'light',
  background: '#F3F3F6',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#ECECF1',
  text: '#0C0C12',
  textSecondary: '#5F5F6B',
  textTertiary: '#8E8E99',
  separator: 'rgba(60,60,67,0.14)',
  border: 'rgba(60,60,67,0.18)',
  primary: pick('ember', 'light'),
  primaryText: '#FFFFFF',
  primarySoft: 'rgba(242,84,45,0.12)',
  protein: pick('protein', 'light'),
  carbs: pick('carbs', 'light'),
  fat: pick('fat', 'light'),
  water: pick('water', 'light'),
  activity: pick('activity', 'light'),
  strength: pick('strength', 'light'),
  strengthSoft: 'rgba(106,76,245,0.12)',
  success: '#1E9E52',
  warning: '#C98200',
  danger: '#D92D20',
  dangerSoft: 'rgba(217,45,32,0.10)',
  track: 'rgba(60,60,67,0.10)',
  overlay: 'rgba(0,0,0,0.4)',
  shadow: '#1A1A2E',
};

export const darkColors: ThemeColors = {
  scheme: 'dark',
  background: '#000000',
  surface: '#151518',
  surfaceElevated: '#1D1D21',
  surfaceMuted: '#232328',
  text: '#F4F4F7',
  textSecondary: '#A1A1AC',
  textTertiary: '#71717C',
  separator: 'rgba(84,84,88,0.45)',
  border: 'rgba(84,84,88,0.6)',
  primary: pick('ember', 'dark'),
  primaryText: '#FFFFFF',
  primarySoft: 'rgba(255,106,61,0.16)',
  protein: pick('protein', 'dark'),
  carbs: pick('carbs', 'dark'),
  fat: pick('fat', 'dark'),
  water: pick('water', 'dark'),
  activity: pick('activity', 'dark'),
  strength: pick('strength', 'dark'),
  strengthSoft: 'rgba(140,116,255,0.18)',
  success: '#34D07A',
  warning: '#F7B23B',
  danger: '#FF5A4F',
  dangerSoft: 'rgba(255,90,79,0.14)',
  track: 'rgba(255,255,255,0.10)',
  overlay: 'rgba(0,0,0,0.6)',
  shadow: '#000000',
};
