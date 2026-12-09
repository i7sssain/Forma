/// <reference types="node" />
import fs from 'fs';
import path from 'path';

import ar from '@/i18n/ar';
import en from '@/i18n/en';
import exercises from '@/data/exercises.json';
import { SPLIT_PRESETS } from '@/features/workouts';
import { unitOptionsForFood } from '@/lib/nutrition';
import { MEALS, MUSCLE_GROUPS } from '@/types/models';

jest.mock('@/store/db', () => ({ useDb: Object.assign(() => undefined, { getState: () => ({}) }), useRows: () => [], getRows: () => [] }));

type Tree = { [k: string]: string | Tree };

function flatten(obj: Tree, prefix = '', out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else flatten(v, key, out);
  }
  return out;
}

const EN = flatten(en as unknown as Tree);
const AR = flatten(ar as unknown as Tree);
const PLURAL = /_(zero|one|two|few|many|other)$/;
const has = (dict: Record<string, string>, key: string) => key in dict || `${key}_other` in dict;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d: fs.Dirent) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return sourceFiles(p);
    return /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });
}

const SRC = path.join(__dirname, '..', 'src');
const files = sourceFiles(SRC).filter((f) => !f.includes(`${path.sep}i18n${path.sep}`));
const staticKeys = new Set<string>();
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/\b(?:t|i18n\.t)\(\s*(['"])([a-zA-Z0-9_.]+)\1/g)) staticKeys.add(m[2]);
  // translation keys passed around as values (errors, conditional greetings)
  for (const m of s.matchAll(/['"]((?:errors|auth\.errors|today)\.[a-zA-Z]+)['"]/g)) staticKeys.add(m[1]);
}

/** Every value a template key like t(`meals.${m}`) can take. */
const equipment = [...new Set((exercises as { equipment: string }[]).map((e) => e.equipment))];
const unitKeys = new Set<string>(['g', 'ml', 'kg', 'lb', 'cm', 'in', 'm', 'min', 'mg', 'kcal']);
for (const base of ['g', 'ml', 'serving'] as const) for (const u of unitOptionsForFood({ base_unit: base, servings: [] })) unitKeys.add(u.key);
const DYNAMIC: string[] = [
  ...MEALS.map((m) => `meals.${m}`),
  ...MUSCLE_GROUPS.map((m) => `muscles.${m}`),
  ...equipment.map((e) => `equipment.${e}`),
  ...[...unitKeys].map((u) => `units.${u}`),
  ...['usda', 'open_food_facts', 'user', 'recipe', 'quick_add', 'estimated', 'healthkit'].map((s) => `sources.${s}`),
  ...['warmup', 'working', 'drop', 'failure'].map((s) => `setTypes.${s}`),
  ...['weight_reps', 'bodyweight_reps', 'weighted_bodyweight', 'assisted_bodyweight', 'duration', 'distance_duration'].map((s) => `exerciseTypes.${s}`),
  ...['7d', '30d', '90d', '6m', '1y', 'all', 'custom'].map((r) => `ranges.${r}`),
  ...['front', 'side', 'back'].map((p) => `photos.${p}`),
  ...['disabled', 'idle', 'syncing', 'offline', 'error'].map((s) => `sync.states.${s}`),
  ...['sedentary', 'light', 'moderate', 'very', 'extra'].flatMap((a) => [`activityLevels.${a}`, `activityLevels.${a}Hint`]),
  ...['fat_loss', 'muscle_gain', 'recomposition', 'maintenance'].flatMap((g) => [`goals.types.${g}`, `goals.typeHints.${g}`]),
  ...['food', 'workouts', 'body', 'water', 'backup'].flatMap((k) => [`export.${k}`, `export.${k}Hint`]),
  ...Object.values(SPLIT_PRESETS).flat().map((d) => `splits.days.${d.key}`),
  ...Object.keys(SPLIT_PRESETS).map((s) => `splits.${s}`),
  ...['fruits', 'vegetables', 'meat', 'dairy', 'grains', 'snacks', 'beverages', 'restaurant', 'arabic'].map((c) => `food.category.${c}`),
  ...['weight_kg', 'body_fat_pct', 'waist_cm', 'chest_cm', 'arms_cm', 'thighs_cm', 'hips_cm', 'neck_cm'].map((m) => `measurements.${m}`),
  ...['protein', 'carbs', 'fat'].flatMap((k) => [`macros.${k}`, `macros.${k}Short`]),
  ...['empty', 'no_block', 'bad_json', 'nothing'].map((e) => `claude.errors.${e}`),
  ...['bad_json', 'not_forma', 'newer_version', 'empty', 'unreadable'].map((e) => `backup.errors.${e}`),
  ...['food', 'workouts', 'body', 'foods', 'meals', 'templates', 'water'].map((c) => `backup.counts.${c}`),
  'weekly.suggest', 'weekly.suggestMaintain',
];

const vars = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
  it('found the keys used in the source', () => {
    expect(staticKeys.size).toBeGreaterThan(500);
  });

  it.each([['en', EN], ['ar', AR]] as const)('%s has every key used in the source', (_lang, dict) => {
    const missing = [...staticKeys, ...DYNAMIC].filter((k) => !has(dict, k));
    expect(missing).toEqual([]);
  });

  it('Arabic covers every English string', () => {
    const missing = Object.keys(EN)
      .map((k) => k.replace(PLURAL, ''))
      .filter((k) => !has(AR, k));
    expect([...new Set(missing)]).toEqual([]);
  });

  it('Arabic plural keys provide all six forms', () => {
    const bases = new Set(Object.keys(AR).filter((k) => PLURAL.test(k)).map((k) => k.replace(PLURAL, '')));
    for (const b of bases) for (const f of ['zero', 'one', 'two', 'few', 'many', 'other']) expect(AR).toHaveProperty([`${b}_${f}`]);
  });

  it('placeholders match between languages', () => {
    const problems: string[] = [];
    for (const [k, v] of Object.entries(EN)) {
      const base = k.replace(PLURAL, '');
      const arKey = k in AR ? k : `${base}_other`;
      if (!(arKey in AR)) continue;
      const enVars = vars(v).filter((x) => x !== 'count');
      const arVars = vars(AR[arKey]).filter((x) => x !== 'count');
      if (JSON.stringify(enVars) !== JSON.stringify(arVars)) problems.push(`${k}: en ${enVars} / ar ${arVars}`);
    }
    expect(problems).toEqual([]);
  });

  it('has no unused English keys', () => {
    const used = new Set([...staticKeys, ...DYNAMIC]);
    const unused = Object.keys(EN)
      .map((k) => k.replace(PLURAL, ''))
      .filter((k) => !used.has(k));
    expect([...new Set(unused)].sort()).toEqual([]);
  });
});
