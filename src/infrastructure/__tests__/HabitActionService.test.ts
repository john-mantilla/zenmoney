import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockCreateTx = vi.fn().mockResolvedValue({ id: 'tx-1' });
const mockGetAccounts = vi.fn().mockResolvedValue([
  { id: 'acc-cash', type: 'cash', isActive: true, name: 'Efectivo' },
]);
const mockScheduleHabitNudge = vi.fn().mockResolvedValue('notif-h-1');
const mockCancelHabitNudge = vi.fn().mockResolvedValue(undefined);

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(undefined),
    removeItem: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../data/repositories/HybridTransactionRepository', () => ({
  HybridTransactionRepository: class {
    create = mockCreateTx;
  },
}));

vi.mock('../../data/repositories/HybridAccountRepository', () => ({
  HybridAccountRepository: class {
    getAll = mockGetAccounts;
  },
}));

vi.mock('../auth/authStore', () => ({
  useAuthStore: {
    getState: () => ({ userProfile: { id: 'u-1', familyGroupId: 'fam-1' } }),
  },
}));

vi.mock('../services/HabitNotificationManager', () => ({
  HabitNotificationManager: {
    scheduleHabitNudge: (...args: any[]) => mockScheduleHabitNudge(...args),
    cancelHabitNudge: (...args: any[]) => mockCancelHabitNudge(...args),
  },
}));

vi.mock('../services/BudgetSyncHelper', () => ({
  BudgetSyncHelper: {
    syncMonthlyBudget: vi.fn().mockResolvedValue(undefined),
  },
}));

import { HabitActionService } from '../services/HabitActionService';
import { useAtomicHabitsStore } from '../state/atomicHabitsStore';
import { AtomicHabit, HabitSettings } from '../../domain/entities/AtomicHabit';

const makeHabit = (overrides: Partial<AtomicHabit> = {}): AtomicHabit => ({
  id: 'hab-1',
  budgetId: 'b-1',
  categoryId: 'cat-1',
  title: 'Café diario',
  type: 'cap_per_occasion',
  ruleConfig: { maxCapPerOccasion: 12000 },
  suggestedActionAmount: 10000,
  timeOfDayCue: 'morning',
  isEnabled: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const baseSettings: HabitSettings = {
  isGloballyEnabled: true,
  notificationsEnabled: true,
  weekendWeightEnabled: true,
  weekendWeightRatio: 1.5,
  microSweepEnabled: false,
  targetSavingsGoalId: null,
  categoryOverrides: {},
};

describe('HabitActionService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAtomicHabitsStore.setState({ habits: [], habitLogs: [] });
  });

  it('crea una transacción real y registra log al confirmar un hábito de gasto en 1 toque', async () => {
    const habit = makeHabit();
    useAtomicHabitsStore.getState().addHabit(habit);

    const res = await HabitActionService.registerHabitOneTap(habit);

    expect(res.transactionCreated).toBe(true);
    expect(mockCreateTx).toHaveBeenCalledTimes(1);
    expect(mockCreateTx.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        amount: 10000,
        categoryId: 'cat-1',
        accountId: 'acc-cash',
      })
    );
    expect(useAtomicHabitsStore.getState().isHabitHandledToday('hab-1')).toBe(true);
  });

  it('registra micro-victoria sin crear transacción para días de cero gasto', async () => {
    const habit = makeHabit({ id: 'hab-nospend', type: 'no_spend_day', suggestedActionAmount: undefined });
    const res = await HabitActionService.registerHabitOneTap(habit);

    expect(res.transactionCreated).toBe(false);
    expect(mockCreateTx).not.toHaveBeenCalled();
    expect(useAtomicHabitsStore.getState().isHabitHandledToday('hab-nospend')).toBe(true);
  });

  it('omite el hábito por hoy registrando log skipped', () => {
    HabitActionService.skipHabitToday('hab-1');
    expect(useAtomicHabitsStore.getState().isHabitHandledToday('hab-1')).toBe(true);
    expect(useAtomicHabitsStore.getState().habitLogs[0].status).toBe('skipped');
  });

  it('programa o cancela notificaciones nativas según HabitSettings', async () => {
    const habit = makeHabit();

    await HabitActionService.syncHabitNotifications([habit], baseSettings);
    expect(mockScheduleHabitNudge).toHaveBeenCalledWith(habit, baseSettings);

    await HabitActionService.syncHabitNotifications([habit], { ...baseSettings, notificationsEnabled: false });
    expect(mockCancelHabitNudge).toHaveBeenCalledWith('hab-1');
  });
});
