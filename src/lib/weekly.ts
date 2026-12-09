import { addDays, dateRange } from './dates';
import { KCAL_PER_KG } from './goals';
import { dailyMeans, mean, slopePerDay, type Point } from './stats';
import type { FitnessGoal, ISODate, Nutrients, NutritionGoal, Sex } from '@/types/models';

/**
 * Weekly report and calorie check-in.
 *
 * Uses only logged data. A day counts toward averages when at least half of that day's
 * calorie target was logged (or 1,000 kcal without a target): a forgotten dinner should not
 * make it look like the user ate 900 kcal.
 *
 * The suggestion compares what the user ate with how their weight actually moved:
 *   estimated maintenance = average intake − (weight change per day × 7,700 kcal/kg)
 *   suggested target      = maintenance + goal pace × 7,700 / 7
 * It is only offered with enough data, and it is never applied without the user's tap.
 */

export interface DayTotals {
  date: ISODate;
  totals: Pick<Nutrients, 'calories' | 'protein_g'>;
  goal: Pick<NutritionGoal, 'calories' | 'protein_g'> | null;
}

export interface WeekSummary {
  from: ISODate;
  to: ISODate;
  loggedDays: number;
  countedDays: number;
  avgCalories: number | null;
  avgProtein: number | null;
  daysOnCalorieTarget: number;
  daysOnProteinTarget: number;
  workouts: number;
  workingSets: number;
  /** kg per week over the last 14 days (null with fewer than 3 weigh-ins) */
  weightRatePerWeek: number | null;
}

export const isCountedDay = (d: DayTotals) => d.totals.calories >= (d.goal ? d.goal.calories * 0.5 : 1000);

export function summarizeWeek(days: DayTotals[], weights: Point[], workouts: { date: ISODate; sets: number }[], to: ISODate): WeekSummary {
  const from = addDays(to, -6);
  const inRange = days.filter((d) => d.date >= from && d.date <= to);
  const counted = inRange.filter(isCountedDay);
  // Weight direction over the last two weeks (more readings → steadier than week-to-week).
  const w = dailyMeans(weights).filter((p) => p.date >= addDays(from, -7) && p.date <= to);
  const slope = w.length >= 3 ? slopePerDay(w) : null;
  const ws = workouts.filter((x) => x.date >= from && x.date <= to);
  return {
    from,
    to,
    loggedDays: inRange.filter((d) => d.totals.calories > 0).length,
    countedDays: counted.length,
    avgCalories: mean(counted.map((d) => d.totals.calories)),
    avgProtein: mean(counted.map((d) => d.totals.protein_g)),
    daysOnCalorieTarget: counted.filter((d) => d.goal && Math.abs(d.totals.calories - d.goal.calories) <= d.goal.calories * 0.1).length,
    daysOnProteinTarget: counted.filter((d) => d.goal && d.totals.protein_g >= d.goal.protein_g * 0.9).length,
    workouts: ws.length,
    workingSets: ws.reduce((n, x) => n + x.sets, 0),
    weightRatePerWeek: slope == null ? null : slope * 7,
  };
}

export type CheckIn =
  | { status: 'not_enough'; countedDays: number; neededDays: number; weighIns: number; neededWeighIns: number; spanDays: number; neededSpan: number }
  | {
      status: 'ok';
      avgIntake: number;
      ratePerWeek: number;
      maintenance: number;
      targetRate: number;
      currentTarget: number;
      suggested: number;
      change: number;
      floorApplied: boolean;
      /** true when the difference is too small to be worth changing */
      onTrack: boolean;
    };

export const CHECKIN_WINDOW = 21;
const NEEDED_DAYS = 10;
const NEEDED_WEIGH_INS = 4;
const NEEDED_SPAN = 10;
const MIN_CHANGE = 100;

export function targetRateFor(goal: FitnessGoal | null, pace: number | null): number {
  if (goal === 'fat_loss') return -(pace ?? 0.5);
  if (goal === 'muscle_gain') return pace ?? 0.25;
  return 0;
}

export function calorieCheckIn(opts: {
  days: DayTotals[];
  weights: Point[];
  asOf: ISODate; // last complete day (yesterday)
  goal: FitnessGoal | null;
  pace: number | null;
  sex: Sex | null;
  currentTarget: number;
}): CheckIn {
  const from = addDays(opts.asOf, -(CHECKIN_WINDOW - 1));
  const window = new Set(dateRange(from, opts.asOf));
  const counted = opts.days.filter((d) => window.has(d.date) && isCountedDay(d));
  const w = dailyMeans(opts.weights).filter((p) => window.has(p.date));
  const span = w.length >= 2 ? (Date.parse(w[w.length - 1].date) - Date.parse(w[0].date)) / 86_400_000 : 0;
  if (counted.length < NEEDED_DAYS || w.length < NEEDED_WEIGH_INS || span < NEEDED_SPAN) {
    return { status: 'not_enough', countedDays: counted.length, neededDays: NEEDED_DAYS, weighIns: w.length, neededWeighIns: NEEDED_WEIGH_INS, spanDays: Math.round(span), neededSpan: NEEDED_SPAN };
  }
  const slope = slopePerDay(w) ?? 0;
  const avgIntake = mean(counted.map((d) => d.totals.calories))!;
  const maintenance = avgIntake - slope * KCAL_PER_KG;
  const targetRate = targetRateFor(opts.goal, opts.pace);
  const minimum = opts.sex === 'male' ? 1500 : 1200;
  let suggested = Math.round((maintenance + (targetRate * KCAL_PER_KG) / 7) / 10) * 10;
  let floorApplied = false;
  if (suggested < minimum) {
    suggested = minimum;
    floorApplied = true;
  }
  const change = suggested - opts.currentTarget;
  return {
    status: 'ok',
    avgIntake: Math.round(avgIntake),
    ratePerWeek: slope * 7,
    maintenance: Math.round(maintenance),
    targetRate,
    currentTarget: opts.currentTarget,
    suggested,
    change,
    floorApplied,
    onTrack: Math.abs(change) < MIN_CHANGE,
  };
}

/** New macros for a changed calorie target: protein stays, the difference goes to carbs (fat if carbs would drop below 50 g). */
export function macrosForNewTarget(goal: Pick<NutritionGoal, 'protein_g' | 'carbs_g' | 'fat_g'>, change: number) {
  let carbs = goal.carbs_g + change / 4;
  let fat = goal.fat_g;
  if (carbs < 50) {
    fat = Math.max(20, fat - ((50 - carbs) * 4) / 9);
    carbs = 50;
  }
  return { protein_g: goal.protein_g, carbs_g: Math.round(carbs), fat_g: Math.round(fat) };
}
