/**
 * ZenMoney — AtomicHabitsStore (Zustand + AsyncStorage)
 *
 * Persiste los hábitos atómicos creados por el usuario y su historial diario
 * de cumplimiento (completed, overspent, skipped) para alimentar las alertas
 * programadas y el banner de 1 toque en el Dashboard.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AtomicHabit, HabitLog } from '../../domain/entities/AtomicHabit';
import { getLocalDateString } from '../../domain/utils/dateUtils';

const memoryStorage = new Map<string, string>();
const safeStorage = {
  getItem: async (name: string) => {
    try {
      if (typeof window === 'undefined' && typeof process !== 'undefined') {
        return memoryStorage.get(name) ?? null;
      }
      return await AsyncStorage.getItem(name);
    } catch {
      return memoryStorage.get(name) ?? null;
    }
  },
  setItem: async (name: string, value: string) => {
    try {
      if (typeof window === 'undefined' && typeof process !== 'undefined') {
        memoryStorage.set(name, value);
        return;
      }
      await AsyncStorage.setItem(name, value);
    } catch {
      memoryStorage.set(name, value);
    }
  },
  removeItem: async (name: string) => {
    try {
      if (typeof window === 'undefined' && typeof process !== 'undefined') {
        memoryStorage.delete(name);
        return;
      }
      await AsyncStorage.removeItem(name);
    } catch {
      memoryStorage.delete(name);
    }
  },
};

export interface AtomicHabitsState {
  habits: AtomicHabit[];
  habitLogs: HabitLog[];
  addHabit: (habit: AtomicHabit) => void;
  toggleHabit: (habitId: string) => void;
  removeHabit: (habitId: string) => void;
  recordHabitLog: (log: HabitLog) => void;
  isHabitHandledToday: (habitId: string, date?: string) => boolean;
}

export const useAtomicHabitsStore = create<AtomicHabitsState>()(
  persist(
    (set, get) => ({
      habits: [],
      habitLogs: [],

      addHabit: (habit) => {
        set((state) => ({
          habits: [habit, ...state.habits.filter((h) => h.id !== habit.id)],
        }));
      },

      toggleHabit: (habitId) => {
        set((state) => ({
          habits: state.habits.map((h) =>
            h.id === habitId ? { ...h, isEnabled: !h.isEnabled } : h
          ),
        }));
      },

      removeHabit: (habitId) => {
        set((state) => ({
          habits: state.habits.filter((h) => h.id !== habitId),
        }));
      },

      recordHabitLog: (log) => {
        set((state) => ({
          habitLogs: [
            log,
            ...state.habitLogs.filter((l) => !(l.habitId === log.habitId && l.date === log.date)),
          ].slice(0, 200),
        }));
      },

      isHabitHandledToday: (habitId, date = getLocalDateString()) => {
        return get().habitLogs.some((l) => l.habitId === habitId && l.date === date);
      },
    }),
    {
      name: 'zenmoney:atomic_habits',
      storage: createJSONStorage(() => safeStorage),
    }
  )
);
