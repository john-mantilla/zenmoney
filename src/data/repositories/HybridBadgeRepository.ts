/**
 * ZenMoney — Repositorio Híbrido de Insignias (HybridBadgeRepository)
 *
 * Persiste localmente las insignias desbloqueadas con una ventana de retención
 * de 90 días para evitar que los logros periódicos (ej. Cierre de Mes Dorado,
 * Constancia de Acero o Escudo Fugas Hormiga) se olviden al cambiar de día,
 * semana o mes.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { BadgeItem } from '@/src/domain/usecases/EvaluateBadges';
import { getLocalDateString } from '@/src/domain/utils/dateUtils';

const STORAGE_KEY = '@zenmoney_unlocked_badges_v1';
export const BADGE_RETENTION_DAYS = 90;

export interface PersistedBadgeRecord {
  badgeId: string;
  unlockedDate: string; // YYYY-MM-DD en que se ganó
  lastEarnedDate: string; // YYYY-MM-DD última vez que cumplió el criterio
}

export type PersistedBadgeMap = Record<string, PersistedBadgeRecord>;

// Caché compartida a nivel de módulo para entornos sin AsyncStorage disponible (ej. tests)
let sharedMemoryBadges: PersistedBadgeMap = {};

function daysBetween(olderDateStr: string, newerDateStr: string): number {
  const older = new Date(`${olderDateStr}T12:00:00`).getTime();
  const newer = new Date(`${newerDateStr}T12:00:00`).getTime();
  return Math.floor((newer - older) / 86400000);
}

export class HybridBadgeRepository {
  async getAllMap(): Promise<PersistedBadgeMap> {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed: PersistedBadgeMap = JSON.parse(stored);
        sharedMemoryBadges = parsed;
        return parsed;
      }
    } catch {
      // Fallback a memoria compartida
    }
    return sharedMemoryBadges;
  }

  private async saveMap(map: PersistedBadgeMap): Promise<void> {
    sharedMemoryBadges = map;
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Fallback silencioso a memoria compartida
    }
  }

  /**
   * Devuelve únicamente los logros cuya última obtención está dentro de los
   * últimos 90 días (por defecto), purgando registros expirados.
   */
  async getValidUnlocks(
    referenceDateStr: string = getLocalDateString(),
    retentionDays: number = BADGE_RETENTION_DAYS
  ): Promise<PersistedBadgeMap> {
    const current = await this.getAllMap();
    const valid: PersistedBadgeMap = {};
    let changed = false;

    for (const [badgeId, record] of Object.entries(current)) {
      const age = daysBetween(record.lastEarnedDate, referenceDateStr);
      if (age <= retentionDays) {
        valid[badgeId] = record;
      } else {
        changed = true;
      }
    }

    if (changed) {
      await this.saveMap(valid);
    }

    return valid;
  }

  /**
   * Registra o actualiza la fecha de obtención de las insignias actualmente desbloqueadas.
   */
  async syncUnlockedBadges(
    badges: BadgeItem[],
    referenceDateStr: string = getLocalDateString()
  ): Promise<PersistedBadgeMap> {
    const current = await this.getValidUnlocks(referenceDateStr);
    const updated: PersistedBadgeMap = { ...current };
    let changed = false;

    for (const badge of badges) {
      if (!badge.unlocked) continue;
      const existing = updated[badge.id];
      if (!existing) {
        updated[badge.id] = {
          badgeId: badge.id,
          unlockedDate: badge.unlockedDate && /^\d{4}-\d{2}-\d{2}$/.test(badge.unlockedDate)
            ? badge.unlockedDate
            : referenceDateStr,
          lastEarnedDate: referenceDateStr,
        };
        changed = true;
      } else if (existing.lastEarnedDate !== referenceDateStr) {
        updated[badge.id] = {
          ...existing,
          lastEarnedDate: referenceDateStr,
        };
        changed = true;
      }
    }

    if (changed) {
      await this.saveMap(updated);
    }

    return updated;
  }
}
