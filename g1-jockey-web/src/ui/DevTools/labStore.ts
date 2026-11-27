import { create } from 'zustand';
import type { Going } from '../../core/Types';

export interface LabPlan {
  id: number;
  cruise: number;
  kickAt: number;
}

interface LabState {
  horseId: string;
  courseId: string;
  distance: number;
  going: Going;
  plans: LabPlan[];
  set: (p: Partial<Omit<LabState, 'set' | 'updatePlan' | 'addPlan' | 'removePlan'>>) => void;
  updatePlan: (id: number, p: Partial<LabPlan>) => void;
  addPlan: () => void;
  removePlan: (id: number) => void;
}

let nextId = 4;

export const useLabStore = create<LabState>((set) => ({
  horseId: 'sample-balanced',
  courseId: 'sample-toto-turf',
  distance: 2000,
  going: 'firm',
  plans: [
    { id: 1, cruise: 1, kickAt: 0 },
    { id: 2, cruise: 0.94, kickAt: 400 },
    { id: 3, cruise: 0.86, kickAt: 200 },
  ],
  set: (p) => set(p),
  updatePlan: (id, p) => set((s) => ({ plans: s.plans.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
  addPlan: () => set((s) => ({ plans: [...s.plans, { id: nextId++, cruise: 0.9, kickAt: 600 }] })),
  removePlan: (id) => set((s) => ({ plans: s.plans.filter((x) => x.id !== id) })),
}));
