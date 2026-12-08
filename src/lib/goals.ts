import type { ActivityLevel, FitnessGoal, Sex } from '@/types/models';

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very: 1.725,
  extra: 1.9,
};

/** Energy content of body-mass change used for pace → daily calorie conversion (≈7700 kcal/kg). */
export const KCAL_PER_KG = 7700;

/** Mifflin-St Jeor (1990). weight kg, height cm, age years. */
export function bmrMifflinStJeor(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

export interface GoalInputs {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg?: number | null;
  activity: ActivityLevel;
  goal: FitnessGoal;
  /** kg per week, for fat loss (loss) or muscle gain (gain) */
  paceKgPerWeek?: number | null;
}

export interface GoalResult {
  bmr: number;
  tdee: number;
  activityFactor: number;
  adjustment: number;
  calories: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  proteinPerKg: number;
  proteinReferenceKg: number;
  fatPct: number;
  /** true when the calorie target was raised to the safety minimum */
  floorApplied: boolean;
  minimumCalories: number;
  macroCalories: number;
}

export const PROTEIN_G_PER_KG: Record<FitnessGoal, number> = {
  fat_loss: 2.0,
  recomposition: 2.0,
  muscle_gain: 1.8,
  maintenance: 1.6,
};

export const DEFAULT_PACE: Record<FitnessGoal, number> = {
  fat_loss: 0.5,
  muscle_gain: 0.25,
  recomposition: 0,
  maintenance: 0,
};

export const FAT_SHARE = 0.25;

/**
 * Transparent target calculation:
 *  BMR (Mifflin-St Jeor) × activity factor = TDEE
 *  fat loss:     TDEE − pace × 7700 / 7
 *  muscle gain:  TDEE + pace × 7700 / 7
 *  recomposition: TDEE × 0.9 ; maintenance: TDEE
 *  protein = g/kg × reference weight; fat = 25 % of calories (≥ 0.6 g/kg); carbs = remainder.
 */
export function calculateTargets(i: GoalInputs): GoalResult {
  const bmr = bmrMifflinStJeor(i.sex, i.weightKg, i.heightCm, i.age);
  const activityFactor = ACTIVITY_FACTORS[i.activity];
  const tdee = bmr * activityFactor;
  const pace = i.paceKgPerWeek ?? DEFAULT_PACE[i.goal];
  let adjustment = 0;
  if (i.goal === 'fat_loss') adjustment = -(pace * KCAL_PER_KG) / 7;
  else if (i.goal === 'muscle_gain') adjustment = (pace * KCAL_PER_KG) / 7;
  else if (i.goal === 'recomposition') adjustment = -tdee * 0.1;

  const minimumCalories = i.sex === 'male' ? 1500 : 1200;
  let calories = Math.round((tdee + adjustment) / 10) * 10;
  let floorApplied = false;
  if (calories < minimumCalories) {
    calories = minimumCalories;
    floorApplied = true;
  }

  const proteinReferenceKg =
    i.goal === 'fat_loss' && i.targetWeightKg && i.targetWeightKg < i.weightKg ? i.targetWeightKg : i.weightKg;
  const proteinPerKg = PROTEIN_G_PER_KG[i.goal];
  let protein_g = Math.round(proteinPerKg * proteinReferenceKg);
  let fat_g = Math.round(Math.max((calories * FAT_SHARE) / 9, 0.6 * i.weightKg));
  // Keep protein + fat within the budget so carbs never go negative.
  if (protein_g * 4 + fat_g * 9 > calories) {
    fat_g = Math.round(Math.max(0, (calories - protein_g * 4) / 9));
    if (protein_g * 4 > calories) protein_g = Math.floor(calories / 4);
  }
  const carbs_g = Math.max(0, Math.round((calories - protein_g * 4 - fat_g * 9) / 4));
  return {
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    activityFactor,
    adjustment: Math.round(adjustment),
    calories,
    protein_g,
    fat_g,
    carbs_g,
    proteinPerKg,
    proteinReferenceKg,
    fatPct: Math.round(((fat_g * 9) / calories) * 100),
    floorApplied,
    minimumCalories,
    macroCalories: protein_g * 4 + carbs_g * 4 + fat_g * 9,
  };
}

/** Builds macro grams from a calorie target and percentage split (percentages must total 100). */
export function macrosFromPercent(calories: number, proteinPct: number, carbsPct: number, fatPct: number) {
  const protein_g = Math.round((calories * proteinPct) / 100 / 4);
  const fat_g = Math.round((calories * fatPct) / 100 / 9);
  const carbs_g = Math.round((calories * carbsPct) / 100 / 4);
  return { protein_g, carbs_g, fat_g };
}

export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  return weightKg / (m * m);
}
