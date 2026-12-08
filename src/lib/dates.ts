import type { ISODate } from '@/types/models';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar day for a Date, as YYYY-MM-DD (never UTC-shifted). */
export function toDateKey(d: Date = new Date()): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateKey(key: ISODate): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function today(): ISODate {
  return toDateKey(new Date());
}

export function addDays(key: ISODate, days: number): ISODate {
  const d = fromDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((fromDateKey(b).getTime() - fromDateKey(a).getTime()) / 86400000);
}

export function dateRange(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}

/** Monday-based week start. */
export function startOfWeek(key: ISODate): ISODate {
  const d = fromDateKey(key);
  const dow = (d.getDay() + 6) % 7;
  return addDays(key, -dow);
}

export function isValidDateKey(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return toDateKey(fromDateKey(s)) === s;
}

export function ageFromBirthDate(birth: ISODate, on: ISODate = today()): number {
  const b = fromDateKey(birth);
  const t = fromDateKey(on);
  let age = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) age--;
  return age;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

export type RangeKey = '7d' | '30d' | '90d' | '6m' | '1y' | 'all';
export const RANGE_KEYS: RangeKey[] = ['7d', '30d', '90d', '6m', '1y', 'all'];
export function rangeStart(range: RangeKey, end: ISODate = today(), earliest?: ISODate): ISODate {
  switch (range) {
    case '7d': return addDays(end, -6);
    case '30d': return addDays(end, -29);
    case '90d': return addDays(end, -89);
    case '6m': return addDays(end, -182);
    case '1y': return addDays(end, -364);
    case 'all': return earliest && earliest < end ? earliest : addDays(end, -29);
  }
}
