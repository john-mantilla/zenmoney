import { Platform } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../supabase/client';
import { SyncService } from './SyncService';

const REALTIME_TABLES = [
  'transactions',
  'accounts',
  'categories',
  'budgets',
  'tags',
  'recurring_rules',
  'auto_categorization_rules',
] as const;

/**
 * Mantiene la base de datos SQLite local permanentemente sincronizada con Supabase
 * mediante suscripciones Realtime (`postgres_changes`) filtradas por `family_group_id`.
 */
export class SyncRealtimeService {
  private static channel: RealtimeChannel | null = null;
  private static activeFamilyGroupId: string | null = null;
  private static debounceTimer: ReturnType<typeof setTimeout> | null = null;

  static start(familyGroupId: string): void {
    if (Platform.OS === 'web' || !familyGroupId) return;
    if (this.activeFamilyGroupId === familyGroupId && this.channel) return;

    this.stop();
    this.activeFamilyGroupId = familyGroupId;

    const channel = supabase.channel(`zenmoney-realtime-${familyGroupId}`);

    for (const table of REALTIME_TABLES) {
      channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          filter: `family_group_id=eq.${familyGroupId}`,
        },
        () => {
          this.scheduleSync();
        }
      );
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        console.log(`[SyncRealtimeService] Subscribed to family ${familyGroupId}`);
      }
    });

    this.channel = channel;
  }

  private static scheduleSync(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      SyncService.fullSync().catch((err) => {
        console.warn('[SyncRealtimeService] Debounced fullSync warning:', err);
      });
    }, 600);
  }

  static stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.channel) {
      supabase.removeChannel(this.channel).catch(() => {});
      this.channel = null;
    }
    this.activeFamilyGroupId = null;
  }
}
