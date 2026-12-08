/**
 * ZenMoney — Servicio de Navegación por Notificaciones
 *
 * Centraliza la resolución de rutas y la suscripción a respuestas de notificaciones
 * locales/push (expo-notifications) para que tocar una alerta navegue a la pantalla
 * correspondiente incluso si la app se abrió desde estado cerrado (cold start).
 */

import { Platform } from 'react-native';
import {
  ACTION_ADJUST_AMOUNT,
  ACTION_REGISTER_DEFAULT,
  ACTION_SKIP_TODAY,
} from './HabitNotificationManager';
import { useAtomicHabitsStore } from '../state/atomicHabitsStore';
import { HabitActionService } from './HabitActionService';

export interface NotificationPayloadData {
  screen?: string;
  type?: string;
  categoryId?: string;
  suggestedAmount?: number;
  [key: string]: unknown;
}

/**
 * Resuelve la ruta de Expo Router a la que debe navegar la app según el payload
 * y la acción seleccionada en la notificación.
 */
export function resolveNotificationRoute(
  data?: NotificationPayloadData | null,
  actionIdentifier?: string
): string | null {
  if (actionIdentifier === ACTION_SKIP_TODAY) {
    return null;
  }

  if (actionIdentifier === ACTION_ADJUST_AMOUNT) {
    return '/transaction/new';
  }

  if (!data) return null;

  if (data.type === 'inactivity_reminder') {
    return '/transaction/new';
  }

  switch (data.screen) {
    case 'budgets':
      return '/(tabs)/budgets';
    case 'bills':
      return '/(tabs)/bills';
    case 'index':
      return '/(tabs)';
    case 'transaction/new':
    case '/transaction/new':
      return '/transaction/new';
    default:
      return null;
  }
}

export class NotificationNavigationService {
  private static handledIds = new Set<string>();

  /**
   * Suscribe el router global a respuestas de notificaciones (toque o acción)
   * y procesa la última notificación si la app arrancó desde ella.
   */
  static subscribe(onNavigate: (route: string) => void): () => void {
    if (Platform.OS === 'web') {
      return () => {};
    }

    let Notifications: typeof import('expo-notifications') | null = null;
    try {
      Notifications = require('expo-notifications');
    } catch {
      return () => {};
    }

    if (!Notifications) return () => {};

    const handleResponse = (response: any) => {
      if (!response) return;
      const identifier: string | undefined = response?.notification?.request?.identifier;
      if (identifier && this.handledIds.has(identifier)) {
        return;
      }

      const data = response?.notification?.request?.content?.data as NotificationPayloadData | undefined;
      const actionIdentifier = response?.actionIdentifier as string | undefined;

      // Acciones directas desde pantalla de bloqueo para Hábitos Atómicos
      const habitId = typeof data?.habitId === 'string' ? data.habitId : null;
      if (habitId && actionIdentifier === ACTION_REGISTER_DEFAULT) {
        if (identifier) this.handledIds.add(identifier);
        const habit = useAtomicHabitsStore.getState().habits.find((h) => h.id === habitId);
        if (habit) {
          HabitActionService.registerHabitOneTap(habit).catch((err) => {
            console.warn('[NotificationNavigationService] Error al registrar hábito en 1 toque:', err);
          });
        }
        return;
      }

      if (habitId && actionIdentifier === ACTION_SKIP_TODAY) {
        if (identifier) this.handledIds.add(identifier);
        HabitActionService.skipHabitToday(habitId);
        return;
      }

      const route = resolveNotificationRoute(data, actionIdentifier);

      if (route) {
        if (identifier) {
          this.handledIds.add(identifier);
        }
        onNavigate(route);
      }
    };

    if (typeof Notifications.getLastNotificationResponseAsync === 'function') {
      Notifications.getLastNotificationResponseAsync()
        .then((lastResponse) => {
          if (lastResponse) {
            handleResponse(lastResponse);
          }
        })
        .catch(() => {});
    }

    const subscription =
      typeof Notifications.addNotificationResponseReceivedListener === 'function'
        ? Notifications.addNotificationResponseReceivedListener(handleResponse)
        : null;

    return () => {
      subscription?.remove?.();
    };
  }
}
