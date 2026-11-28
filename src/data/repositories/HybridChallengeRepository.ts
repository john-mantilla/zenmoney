/**
 * ZenMoney — Repositorio Híbrido de Desafíos (HybridChallengeRepository)
 *
 * Maneja la persistencia y consulta de desafíos de 7 días (tanto predefinidos
 * como los generados dinámicamente por la IA) usando AsyncStorage multiplataforma
 * con fallback en memoria compartida.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Challenge } from '@/src/domain/entities/Challenge';

const STORAGE_KEY = '@zenmoney_active_challenges_v1';

// Caché compartida a nivel de módulo para entornos sin AsyncStorage disponible (ej. tests)
let sharedMemoryChallenges: Challenge[] = [];

export class HybridChallengeRepository {
  async getAll(): Promise<Challenge[]> {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed: Challenge[] = JSON.parse(stored);
        sharedMemoryChallenges = parsed;
        return parsed;
      }
    } catch {
      // Fallback a memoria compartida si AsyncStorage no está disponible
    }
    return sharedMemoryChallenges;
  }

  async saveAll(challenges: Challenge[]): Promise<void> {
    sharedMemoryChallenges = challenges;
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(challenges));
    } catch {
      // Fallback silencioso a memoria compartida
    }
  }

  async create(newChallenge: Challenge): Promise<Challenge> {
    const all = await this.getAll();
    const filtered = all.filter((c) => c.id !== newChallenge.id);
    const updated = [newChallenge, ...filtered];
    await this.saveAll(updated);
    return newChallenge;
  }

  async update(id: string, updates: Partial<Challenge>): Promise<Challenge | null> {
    const all = await this.getAll();
    const index = all.findIndex((c) => c.id === id);
    if (index === -1) return null;

    const updatedItem = { ...all[index], ...updates };
    all[index] = updatedItem;
    await this.saveAll(all);
    return updatedItem;
  }
}
