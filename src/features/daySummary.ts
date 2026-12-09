import { addDays, toDateKey } from '@/lib/dates';
import { summarizeWeight, type Point } from '@/lib/stats';
import { getRows } from '@/store/db';
import { MEALS, type FoodEntry, type ISODate, type NutritionGoal, type UserProfile } from '@/types/models';

import { goalForDate, summarizeDay } from './nutrition';
import { getExercise } from './workouts';

/**
 * "Copy my day for Claude": a plain-text summary of one day, built only from what the user
 * logged, so Claude can answer questions like "what should I eat for dinner?" with real numbers.
 * Written in English on purpose: it is read by Claude, which answers in the user's language.
 */

const r0 = (n: number) => Math.round(n).toLocaleString('en-US');
const r1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US');

export interface DaySummaryInput {
  date: ISODate;
  today: ISODate;
  profile: Pick<UserProfile, 'goal' | 'goal_pace_kg_per_week' | 'water_target_ml'>;
  entries: FoodEntry[];
  goal: NutritionGoal | null;
  workouts: { name: string; durationSeconds: number | null; volumeKg: number | null; exercises: string[] }[];
  waterMl: number;
  weights: Point[];
}

const GOAL_NAMES = { fat_loss: 'fat loss', muscle_gain: 'muscle gain', recomposition: 'recomposition', maintenance: 'maintenance' } as const;

export function buildDaySummary(i: DaySummaryInput): string {
  const day = new Date(`${i.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const when = i.date === i.today ? ' (today, so far)' : i.date === addDays(i.today, -1) ? ' (yesterday)' : '';
  const lines = [`My Forma day: ${day}${when}`];
  const { totals } = summarizeDay(i.entries);
  const macros = (n: { calories: number; protein_g: number; carbs_g: number; fat_g: number }) =>
    `${r0(n.calories)} kcal · protein ${r1(n.protein_g)} g · carbs ${r1(n.carbs_g)} g · fat ${r1(n.fat_g)} g`;
  if (i.goal) lines.push(`Targets: ${macros(i.goal)}`);
  else lines.push('Targets: none set');
  lines.push(`Eaten: ${macros(totals)}`);
  if (i.goal) {
    const left = (a: number, b: number) => (a - b >= 0 ? `${r1(a - b)}` : `${r1(b - a)} over`);
    lines.push(`Left: ${i.goal.calories - totals.calories >= 0 ? r0(i.goal.calories - totals.calories) : `${r0(totals.calories - i.goal.calories)} over`} kcal · protein ${left(i.goal.protein_g, totals.protein_g)} g · carbs ${left(i.goal.carbs_g, totals.carbs_g)} g · fat ${left(i.goal.fat_g, totals.fat_g)} g`);
  }
  if (i.entries.length) {
    lines.push('', 'Food:');
    const sorted = [...i.entries].sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.sort_order - b.sort_order);
    for (const e of sorted) {
      const amount = e.unit === 'serving' && e.quantity === 1 ? '' : `, ${r1(e.quantity)} ${e.unit}`;
      lines.push(`- ${e.meal}: ${e.name}${amount}: ${r0(e.calories)} kcal (P ${r1(e.protein_g)}, C ${r1(e.carbs_g)}, F ${r1(e.fat_g)})${e.is_estimated ? ' [estimate]' : ''}`);
    }
  } else {
    lines.push('', 'Food: nothing logged');
  }
  lines.push('');
  if (i.workouts.length) {
    for (const w of i.workouts) {
      const parts = [w.durationSeconds ? `${Math.round(w.durationSeconds / 60)} min` : null, w.volumeKg ? `${r0(w.volumeKg)} kg volume` : null].filter(Boolean);
      lines.push(`Training: ${w.name}${parts.length ? ` (${parts.join(', ')})` : ''}: ${w.exercises.join(', ')}`);
    }
  } else {
    lines.push('Training: none logged');
  }
  lines.push(`Water: ${r0(i.waterMl)} of ${r0(i.profile.water_target_ml)} ml`);
  const w = summarizeWeight(i.weights, i.date);
  if (w.latest) {
    const trend = w.trend && Math.abs(w.trend.value - w.latest.value) >= 0.05 ? `, 7-day average ${r1(w.trend.value)} kg` : '';
    const rate = w.ratePerWeek != null ? `, changing ${w.ratePerWeek >= 0 ? '+' : ''}${r1(w.ratePerWeek)} kg/week` : '';
    lines.push(`Weight: ${r1(w.latest.value)} kg on ${w.latest.date}${trend}${rate}`);
  }
  if (i.profile.goal) {
    const pace = i.profile.goal_pace_kg_per_week && (i.profile.goal === 'fat_loss' || i.profile.goal === 'muscle_gain') ? `, ${r1(i.profile.goal_pace_kg_per_week)} kg per week` : '';
    lines.push(`My goal: ${GOAL_NAMES[i.profile.goal]}${pace}`);
  }
  if (i.entries.some((e) => e.is_estimated)) lines.push('', 'Items marked [estimate] are estimated values, not from a food database.');
  return lines.join('\n');
}

/** Collects the day's data from the store. */
export function daySummaryFor(date: ISODate, today: ISODate, profile: DaySummaryInput['profile']): string {
  const sessions = getRows('workout_sessions').filter((s) => s.status === 'completed' && toDateKey(new Date(s.started_at)) === date);
  const wes = getRows('workout_exercises');
  return buildDaySummary({
    date,
    today,
    profile,
    entries: getRows('food_entries').filter((e) => e.date === date),
    goal: goalForDate(getRows('nutrition_goals'), date),
    workouts: sessions.map((s) => ({
      name: s.name,
      durationSeconds: s.duration_seconds,
      volumeKg: s.total_volume_kg,
      exercises: wes.filter((w) => w.session_id === s.id).sort((a, b) => a.sort_order - b.sort_order).map((w) => getExercise(w.exercise_id)?.name ?? 'exercise'),
    })),
    waterMl: getRows('water_entries').filter((w) => w.date === date).reduce((n, w) => n + w.amount_ml, 0),
    weights: getRows('body_measurements').filter((m) => m.weight_kg != null).map((m) => ({ date: m.date, value: m.weight_kg as number })),
  });
}
