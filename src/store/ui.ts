import { create } from 'zustand';
import { today } from '@/lib/dates';
import type { ISODate } from '@/types/models';

/** The diary day shown on Today and Food (shared so both tabs stay in step). */
export const useSelectedDate = create<{ date: ISODate; setDate: (d: ISODate) => void }>()((set) => ({
  date: today(),
  setDate: (date) => set({ date }),
}));
