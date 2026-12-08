/**
 * Row types. These mirror supabase/migrations/20261208000100_init_schema.sql exactly:
 * a row stored locally is uploaded as-is, so field names must match column names.
 */

export type ISODate = string; // YYYY-MM-DD (local calendar day)
export type ISODateTime = string; // full ISO timestamp

export interface SyncedRow {
  id: string;
  user_id: string;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  deleted_at: ISODateTime | null;
}

export type Sex = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'very' | 'extra';
export type FitnessGoal = 'fat_loss' | 'muscle_gain' | 'recomposition' | 'maintenance';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snacks';
export const MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snacks'];

export interface WorkoutPrefs {
  default_rest_seconds?: number;
  show_previous?: boolean;
  plate_increment_kg?: number;
}
export interface NotificationPrefs {
  meal_reminders?: boolean;
  meal_times?: Partial<Record<MealType, string>>; // "HH:MM"
  water_reminders?: boolean;
  weigh_in_reminder?: boolean;
  weigh_in_time?: string;
  rest_timer_alerts?: boolean;
}
export interface HealthPrefs {
  enabled?: boolean;
  read_weight?: boolean;
  read_steps?: boolean;
  read_active_energy?: boolean;
  read_workouts?: boolean;
  write_workouts?: boolean;
  write_weight?: boolean;
}
export interface PrivacyPrefs {
  sync_photos?: boolean;
}

export interface UserProfile extends SyncedRow {
  display_name: string | null;
  sex: Sex | null;
  birth_date: ISODate | null;
  height_cm: number | null;
  target_weight_kg: number | null;
  activity_level: ActivityLevel | null;
  goal: FitnessGoal | null;
  goal_pace_kg_per_week: number | null;
  weekly_training_days: number | null;
  unit_weight: 'kg' | 'lb';
  unit_length: 'cm' | 'in';
  language: 'en' | 'ar';
  theme: 'system' | 'light' | 'dark';
  water_target_ml: number;
  add_exercise_calories: boolean;
  onboarding_completed: boolean;
  workout_prefs: WorkoutPrefs;
  notification_prefs: NotificationPrefs;
  health_prefs: HealthPrefs;
  privacy_prefs: PrivacyPrefs;
}

export interface NutritionGoal extends SyncedRow {
  effective_date: ISODate;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  method: 'calculated' | 'custom';
  bmr: number | null;
  tdee: number | null;
  calorie_adjustment: number | null;
}

export interface Nutrients {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugar_g: number | null;
  sat_fat_g: number | null;
  sodium_mg: number | null;
}

export type FoodSource = 'user' | 'usda' | 'open_food_facts' | 'recipe';
export interface ServingOption {
  label: string;
  /** amount of the food's base unit in one of this serving */
  amount: number;
}

export interface FoodItem extends SyncedRow, Nutrients {
  user_id: string;
  name: string;
  name_ar: string | null;
  brand: string | null;
  brand_id: string | null;
  barcode: string | null;
  source: FoodSource;
  source_ref: string | null;
  is_verified: boolean;
  is_estimated: boolean;
  category: string | null;
  base_amount: number;
  base_unit: 'g' | 'ml' | 'serving';
  servings: ServingOption[];
  notes: string | null;
}

export interface FoodEntry extends SyncedRow, Nutrients {
  date: ISODate;
  meal: MealType;
  food_item_id: string | null;
  recipe_id: string | null;
  name: string;
  brand: string | null;
  quantity: number;
  unit: string;
  base_quantity: number | null;
  source: FoodSource | 'quick_add';
  is_verified: boolean;
  is_estimated: boolean;
  sort_order: number;
  logged_at: ISODateTime;
}

export interface SavedMealItem extends Nutrients {
  food_item_id: string | null;
  recipe_id: string | null;
  name: string;
  brand: string | null;
  quantity: number;
  unit: string;
  base_quantity: number | null;
  source: FoodEntry['source'];
  is_verified: boolean;
  is_estimated: boolean;
}

export interface SavedMeal extends SyncedRow {
  name: string;
  default_meal: MealType | null;
  items: SavedMealItem[];
}

export interface Recipe extends SyncedRow, Nutrients {
  name: string;
  servings: number;
  notes: string | null;
  fiber_g: number;
  sugar_g: number;
  sat_fat_g: number;
  sodium_mg: number;
}

export interface RecipeIngredient extends SyncedRow, Nutrients {
  recipe_id: string;
  food_item_id: string | null;
  name: string;
  quantity: number;
  unit: string;
  base_quantity: number | null;
  sort_order: number;
}

export type MuscleGroup =
  | 'chest' | 'back' | 'shoulders' | 'biceps' | 'triceps' | 'forearms'
  | 'quadriceps' | 'hamstrings' | 'glutes' | 'calves' | 'abs';
export const MUSCLE_GROUPS: MuscleGroup[] = [
  'chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'abs',
];
export type ExerciseType =
  | 'weight_reps' | 'bodyweight_reps' | 'weighted_bodyweight' | 'assisted_bodyweight' | 'duration' | 'distance_duration';

export interface Exercise {
  id: string;
  user_id: string | null;
  name: string;
  name_ar?: string | null;
  primary_muscle: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  equipment: string;
  exercise_type: ExerciseType;
  category?: string | null;
  level?: string | null;
  mechanic?: string | null;
  instructions: string[];
  images: string[];
  source: 'free-exercise-db' | 'user';
  source_ref?: string | null;
}
export interface CustomExercise extends SyncedRow, Exercise {
  user_id: string;
}

export type SplitType = 'upper_lower' | 'push_pull_legs' | 'full_body' | 'custom';
export type SetType = 'warmup' | 'working' | 'drop' | 'failure';

export interface TemplateSet {
  type: SetType;
  weight_kg: number | null;
  reps: number | null;
}
export interface WorkoutTemplate extends SyncedRow {
  name: string;
  split: SplitType;
  notes: string | null;
  sort_order: number;
  last_used_at: ISODateTime | null;
}
export interface WorkoutTemplateExercise extends SyncedRow {
  template_id: string;
  exercise_id: string;
  sort_order: number;
  superset_group: number | null;
  rest_seconds: number | null;
  sets: TemplateSet[];
  notes: string | null;
}

export interface WorkoutSession extends SyncedRow {
  template_id: string | null;
  name: string;
  status: 'active' | 'completed';
  started_at: ISODateTime;
  ended_at: ISODateTime | null;
  duration_seconds: number | null;
  notes: string | null;
  total_volume_kg: number | null;
  total_sets: number | null;
  total_reps: number | null;
  healthkit_uuid: string | null;
}
export interface WorkoutExercise extends SyncedRow {
  session_id: string;
  exercise_id: string;
  sort_order: number;
  superset_group: number | null;
  rest_seconds: number | null;
  notes: string | null;
}
export interface WorkoutSet extends SyncedRow {
  session_id: string;
  workout_exercise_id: string;
  set_index: number;
  set_type: SetType;
  weight_kg: number | null;
  reps: number | null;
  duration_seconds: number | null;
  distance_m: number | null;
  rpe: number | null;
  completed: boolean;
  completed_at: ISODateTime | null;
  is_pr: boolean;
}

export interface BodyMeasurement extends SyncedRow {
  date: ISODate;
  measured_at: ISODateTime;
  weight_kg: number | null;
  body_fat_pct: number | null;
  waist_cm: number | null;
  chest_cm: number | null;
  arms_cm: number | null;
  thighs_cm: number | null;
  hips_cm: number | null;
  neck_cm: number | null;
  source: 'manual' | 'healthkit';
  healthkit_uuid: string | null;
  notes: string | null;
}
export type MeasurementField = 'weight_kg' | 'body_fat_pct' | 'waist_cm' | 'chest_cm' | 'arms_cm' | 'thighs_cm' | 'hips_cm' | 'neck_cm';

export type PhotoPose = 'front' | 'side' | 'back';
export interface ProgressPhoto extends SyncedRow {
  date: ISODate;
  pose: PhotoPose;
  storage_path: string | null;
  width: number | null;
  height: number | null;
  notes: string | null;
}

export interface WaterEntry extends SyncedRow {
  date: ISODate;
  amount_ml: number;
  logged_at: ISODateTime;
}

export interface DailyActivity extends SyncedRow {
  date: ISODate;
  steps: number | null;
  active_energy_kcal: number | null;
  exercise_minutes: number | null;
  source: 'manual' | 'healthkit';
}

export type FavoriteKind = 'food' | 'meal' | 'recipe' | 'exercise';
export interface UserFavorite extends SyncedRow {
  kind: FavoriteKind;
  ref_id: string;
}

/** Map of synced table name → row type. Order matters: parents before children (upload order). */
export interface Tables {
  user_profiles: UserProfile;
  nutrition_goals: NutritionGoal;
  food_items: FoodItem;
  recipes: Recipe;
  recipe_ingredients: RecipeIngredient;
  food_entries: FoodEntry;
  meals: SavedMeal;
  exercise_library: CustomExercise;
  workout_templates: WorkoutTemplate;
  workout_template_exercises: WorkoutTemplateExercise;
  workout_sessions: WorkoutSession;
  workout_exercises: WorkoutExercise;
  workout_sets: WorkoutSet;
  body_measurements: BodyMeasurement;
  progress_photos: ProgressPhoto;
  water_entries: WaterEntry;
  daily_activity: DailyActivity;
  user_favorites: UserFavorite;
}
export type TableName = keyof Tables;
export const TABLES: TableName[] = [
  'user_profiles', 'nutrition_goals', 'food_items', 'recipes', 'recipe_ingredients', 'food_entries', 'meals',
  'exercise_library', 'workout_templates', 'workout_template_exercises', 'workout_sessions', 'workout_exercises',
  'workout_sets', 'body_measurements', 'progress_photos', 'water_entries', 'daily_activity', 'user_favorites',
];
