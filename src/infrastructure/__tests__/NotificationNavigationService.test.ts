import { describe, it, expect, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  },
}));

vi.mock('../services/HabitActionService', () => ({
  HabitActionService: {
    registerHabitOneTap: vi.fn(),
    skipHabitToday: vi.fn(),
  },
}));

import { resolveNotificationRoute } from '../services/NotificationNavigationService';
import {
  ACTION_ADJUST_AMOUNT,
  ACTION_SKIP_TODAY,
} from '../services/HabitNotificationManager';

describe('resolveNotificationRoute', () => {
  it('navega a Presupuestos cuando screen es budgets', () => {
    expect(resolveNotificationRoute({ screen: 'budgets' })).toBe('/(tabs)/budgets');
  });

  it('navega a Facturas cuando screen es bills', () => {
    expect(resolveNotificationRoute({ screen: 'bills' })).toBe('/(tabs)/bills');
  });

  it('navega a Registro Rápido cuando el recordatorio es de inactividad', () => {
    expect(resolveNotificationRoute({ screen: 'index', type: 'inactivity_reminder' })).toBe('/transaction/new');
  });

  it('navega a Registro Rápido cuando la acción de hábito es ajustar monto', () => {
    expect(resolveNotificationRoute({ screen: 'budgets' }, ACTION_ADJUST_AMOUNT)).toBe('/transaction/new');
  });

  it('no navega cuando la acción es omitir por hoy o no hay payload', () => {
    expect(resolveNotificationRoute({ screen: 'budgets' }, ACTION_SKIP_TODAY)).toBeNull();
    expect(resolveNotificationRoute(undefined)).toBeNull();
  });
});
