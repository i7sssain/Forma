import { create } from 'zustand';
import type { NormalizedFood } from '@/lib/foodApi';
import type { DraftIngredient } from './nutrition';

/** Search/scan results held in memory until the user logs one (then it is saved). */
export const useRemoteFoods = create<{ foods: Record<string, NormalizedFood> }>()(() => ({ foods: {} }));
export const remoteKey = (f: NormalizedFood) => `${f.source}:${f.source_ref}`;
export function rememberRemote(f: NormalizedFood): string {
  const key = remoteKey(f);
  useRemoteFoods.setState((s) => ({ foods: { ...s.foods, [key]: f } }));
  return key;
}

/** Recipe being edited (ingredients are picked through the normal food search). */
export interface RecipeDraft {
  id: string;
  name: string;
  servings: number;
  notes: string;
  ingredients: DraftIngredient[];
}
export const useRecipeDraft = create<{ draft: RecipeDraft | null; set: (d: RecipeDraft | null) => void; addIngredient: (i: DraftIngredient) => void }>()((set) => ({
  draft: null,
  set: (draft) => set({ draft }),
  addIngredient: (i) => set((s) => (s.draft ? { draft: { ...s.draft, ingredients: [...s.draft.ingredients, i] } } : s)),
}));
