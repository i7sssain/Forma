import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { useDb } from '@/store/db';

/**
 * The current meal plan from Claude. Its meals are ordinary saved meals (synced like any
 * other); this small record only remembers which saved meals belong to the plan, in order,
 * and the shopping list with its ticks. It stays on this device.
 */
export interface StoredMealPlan {
  name: string;
  createdAt: string;
  mealIds: string[];
  shopping: { text: string; done: boolean }[];
}

const key = () => `forma:v1:${useDb.getState().userId}:meal-plan`;

export const useMealPlan = create<{ loadedFor: string | null; plan: StoredMealPlan | null }>()(() => ({ loadedFor: null, plan: null }));

export async function loadMealPlan(): Promise<void> {
  const uid = useDb.getState().userId;
  if (!uid || useMealPlan.getState().loadedFor === uid) return;
  let plan: StoredMealPlan | null = null;
  try {
    const raw = await AsyncStorage.getItem(key());
    plan = raw ? (JSON.parse(raw) as StoredMealPlan) : null;
  } catch {
    plan = null;
  }
  useMealPlan.setState({ loadedFor: uid, plan });
}

async function persist(plan: StoredMealPlan | null) {
  useMealPlan.setState({ loadedFor: useDb.getState().userId, plan });
  try {
    if (plan) await AsyncStorage.setItem(key(), JSON.stringify(plan));
    else await AsyncStorage.removeItem(key());
  } catch {
    // Shown from memory for this session; nothing else depends on it.
  }
}

/** Reads the stored plan straight from storage (used when a new plan replaces it). */
export async function currentMealPlan(): Promise<StoredMealPlan | null> {
  await loadMealPlan();
  return useMealPlan.getState().plan;
}

export function saveMealPlan(name: string, mealIds: string[], shopping: string[]) {
  return persist({ name, createdAt: new Date().toISOString(), mealIds, shopping: shopping.map((text) => ({ text, done: false })) });
}

export function toggleShoppingItem(index: number) {
  const plan = useMealPlan.getState().plan;
  if (!plan) return;
  return persist({ ...plan, shopping: plan.shopping.map((s, i) => (i === index ? { ...s, done: !s.done } : s)) });
}

export function clearMealPlan() {
  return persist(null);
}
