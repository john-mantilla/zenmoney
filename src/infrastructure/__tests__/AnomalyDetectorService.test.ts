import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AnomalyDetectorService } from '../services/AnomalyDetectorService';
import { Transaction } from '../../domain/entities/Transaction';

const mockGetAllTx = vi.fn();
const mockGetAllCat = vi.fn();
const mockGetAllActiveRules = vi.fn();
const mockHabits: any[] = [];

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    fetch: vi.fn().mockResolvedValue({ isConnected: true, isInternetReachable: true }),
  },
}));

vi.mock('@/src/infrastructure/state/habitStore', () => ({
  useHabitStore: {
    getState: () => ({ habits: mockHabits }),
  },
}));

vi.mock('@/src/data/repositories/HybridTransactionRepository', () => ({
  HybridTransactionRepository: class {
    getAll = mockGetAllTx;
  },
}));

vi.mock('@/src/data/repositories/HybridCategoryRepository', () => ({
  HybridCategoryRepository: class {
    getAll = mockGetAllCat;
  },
}));

vi.mock('@/src/data/repositories/HybridRecurringRuleRepository', () => ({
  HybridRecurringRuleRepository: class {
    getAllActive = mockGetAllActiveRules;
  },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('@/src/infrastructure/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
      updateUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
    },
  },
}));

const makeExpense = (merchantName: string, amount: number, transactionDate: string): Transaction => ({
  id: `tx-${merchantName}-${transactionDate}`,
  familyGroupId: 'fam-1',
  accountId: 'acc-1',
  categoryId: 'cat-1',
  createdByUserId: 'user-1',
  type: 'expense',
  amount,
  currency: 'COP',
  description: merchantName,
  merchantName,
  transactionDate,
  transferToAccountId: null,
  isRecurringInstance: false,
  recurringRuleId: null,
  status: 'confirmed',
  inputMethod: 'manual',
  aiMetadata: null,
  isPrivate: false,
  createdAt: '',
  updatedAt: '',
  syncedAt: null,
});

describe('AnomalyDetectorService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHabits.length = 0;
    mockGetAllCat.mockResolvedValue([]);
    mockGetAllActiveRules.mockResolvedValue([]);
  });

  it('omite Patrón Recurrente Detectado si ya existe un hábito activo en useHabitStore', async () => {
    mockGetAllTx.mockResolvedValue([
      makeExpense('Travel Moustache SAS', 2131214, '2026-09-15'),
      makeExpense('Travel Moustache SAS', 2131214, '2026-10-15'),
      makeExpense('Travel Moustache SAS', 2131214, '2026-11-15'),
    ]);

    mockHabits.push({
      id: 'hab-1',
      title: 'Travel Moustache SAS',
      merchantName: 'Travel Moustache SAS',
      dayOfWeek: 3,
      timePrompt: '21:00',
      estimatedAmount: 2131214,
      isActive: true,
      streakCount: 0,
      createdAt: '',
    });

    const service = new AnomalyDetectorService();
    const alerts = await service.scanForAnomalies(true);
    expect(alerts.some((a) => a.type === 'subscription')).toBe(false);
  });

  it('omite Patrón Recurrente Detectado si ya existe una regla recurrente activa', async () => {
    mockGetAllTx.mockResolvedValue([
      makeExpense('Netflix', 44900, '2026-09-10'),
      makeExpense('Netflix', 44900, '2026-10-10'),
      makeExpense('Netflix', 44900, '2026-11-10'),
    ]);
    mockGetAllActiveRules.mockResolvedValue([
      {
        id: 'rule-1',
        description: 'Netflix',
        amount: 44900,
        isActive: true,
      },
    ]);

    const service = new AnomalyDetectorService();
    const alerts = await service.scanForAnomalies(true);
    expect(alerts.some((a) => a.type === 'subscription')).toBe(false);
  });

  it('no vuelve a mostrar una alerta después de llamar a dismissAlert (registro en memoria de sesión)', async () => {
    mockGetAllTx.mockResolvedValue([
      makeExpense('Spotify', 16900, '2026-09-10'),
      makeExpense('Spotify', 16900, '2026-10-10'),
      makeExpense('Spotify', 16900, '2026-11-10'),
    ]);

    const service = new AnomalyDetectorService();
    const initialAlerts = await service.scanForAnomalies(true);
    const spotifyAlert = initialAlerts.find((a) => a.id === 'subscription:spotify:16900');
    expect(spotifyAlert).toBeDefined();

    await AnomalyDetectorService.dismissAlert(spotifyAlert!.id);
    const afterDismiss = await service.scanForAnomalies(true);
    expect(afterDismiss.find((a) => a.id === 'subscription:spotify:16900')).toBeUndefined();
  });
});
