import { addDays, daysBetween } from './dates';
import type { ISODate } from '@/types/models';

export interface Point {
  date: ISODate;
  value: number;
}

/** Averages multiple readings on the same day (e.g. two weigh-ins) into one point per day. */
export function dailyMeans(points: Point[]): Point[] {
  const map = new Map<string, { sum: number; n: number }>();
  for (const p of points) {
    const m = map.get(p.date) ?? { sum: 0, n: 0 };
    m.sum += p.value;
    m.n++;
    map.set(p.date, m);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, { sum, n }]) => ({ date, value: sum / n }));
}

/**
 * Trailing rolling mean: for each day with a reading, the mean of all readings in the
 * `windowDays` days ending that day. Smooths day-to-day water-weight noise.
 */
export function rollingAverage(points: Point[], windowDays = 7): Point[] {
  const daily = dailyMeans(points);
  const out: Point[] = [];
  let start = 0;
  let sum = 0;
  for (let i = 0; i < daily.length; i++) {
    sum += daily[i].value;
    const minDate = addDays(daily[i].date, -(windowDays - 1));
    while (daily[start].date < minDate) {
      sum -= daily[start].value;
      start++;
    }
    out.push({ date: daily[i].date, value: sum / (i - start + 1) });
  }
  return out;
}

/** Least-squares slope in value-units per day (x = days since first point). */
export function slopePerDay(points: Point[]): number | null {
  if (points.length < 2) return null;
  const x0 = points[0].date;
  const xs = points.map((p) => daysBetween(x0, p.date));
  const ys = points.map((p) => p.value);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den === 0 ? null : num / den;
}

export function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export interface WeightSummary {
  latest: Point | null;
  trend: Point | null;
  start: Point | null;
  weeklyAvg: number | null;
  monthlyAvg: number | null;
  /** change of the 7-day trend over the last 7 / 30 days (null if not enough data) */
  change7d: number | null;
  change30d: number | null;
  /** kg per week from regression over the last 28 days; null unless ≥14 days span and ≥5 readings */
  ratePerWeek: number | null;
}

export function summarizeWeight(points: Point[], asOf: ISODate): WeightSummary {
  const daily = dailyMeans(points).filter((p) => p.date <= asOf);
  if (!daily.length) {
    return { latest: null, trend: null, start: null, weeklyAvg: null, monthlyAvg: null, change7d: null, change30d: null, ratePerWeek: null };
  }
  const trend = rollingAverage(daily, 7);
  const trendAt = (date: ISODate): number | null => {
    const candidates = trend.filter((p) => p.date <= date);
    if (!candidates.length) return null;
    const last = candidates[candidates.length - 1];
    return daysBetween(last.date, date) <= 3 ? last.value : null;
  };
  const latestTrend = trend[trend.length - 1];
  const inLast = (days: number) => daily.filter((p) => p.date > addDays(asOf, -days)).map((p) => p.value);
  const t7 = trendAt(addDays(asOf, -7));
  const t30 = trendAt(addDays(asOf, -30));
  const recent = trend.filter((p) => p.date > addDays(asOf, -28));
  const rawRecent = daily.filter((p) => p.date > addDays(asOf, -28));
  let ratePerWeek: number | null = null;
  if (rawRecent.length >= 5 && daysBetween(rawRecent[0].date, rawRecent[rawRecent.length - 1].date) >= 14) {
    const s = slopePerDay(recent);
    ratePerWeek = s == null ? null : s * 7;
  }
  return {
    latest: daily[daily.length - 1],
    trend: latestTrend,
    start: daily[0],
    weeklyAvg: mean(inLast(7)),
    monthlyAvg: mean(inLast(30)),
    change7d: t7 == null ? null : latestTrend.value - t7,
    change30d: t30 == null ? null : latestTrend.value - t30,
    ratePerWeek,
  };
}

/** Coefficient of variation based consistency score 0–100 (higher = steadier). */
export function consistencyScore(values: number[]): number | null {
  const m = mean(values);
  if (m == null || values.length < 3 || m === 0) return null;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / values.length);
  return Math.max(0, Math.round(100 - (sd / m) * 100));
}
