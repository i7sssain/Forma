export const KG_PER_LB = 0.45359237;
export const CM_PER_IN = 2.54;

export type WeightUnit = 'kg' | 'lb';
export type LengthUnit = 'cm' | 'in';

export const kgToDisplay = (kg: number, unit: WeightUnit) => (unit === 'kg' ? kg : kg / KG_PER_LB);
export const displayToKg = (v: number, unit: WeightUnit) => (unit === 'kg' ? v : v * KG_PER_LB);
export const cmToDisplay = (cm: number, unit: LengthUnit) => (unit === 'cm' ? cm : cm / CM_PER_IN);
export const displayToCm = (v: number, unit: LengthUnit) => (unit === 'cm' ? v : v * CM_PER_IN);

export function round(n: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Formats a number with locale digits; trims trailing zeros. */
export function fmt(n: number | null | undefined, digits = 0, locale = 'en'): string {
  if (n == null || !Number.isFinite(n)) return '–';
  return new Intl.NumberFormat(locale === 'ar' ? 'ar' : 'en', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(round(n, digits));
}

/** Parses user input; accepts Arabic-Indic digits and comma decimals. Returns null if invalid. */
export function parseNumber(input: string): number | null {
  const normalized = input
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٫,]/g, '.');
  if (normalized === '' || !/^-?\d*\.?\d+$|^-?\d+\.?$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}
