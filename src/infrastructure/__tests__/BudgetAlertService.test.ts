import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

import { BudgetAlertService } from '../services/BudgetAlertService';
import { BudgetProgress } from '@domain/entities/Budget';
import { Transaction } from '@domain/entities/Transaction';

const makeProgress = (spent: number, amountLimit = 100000): BudgetProgress => ({
  budget: {
    id: 'b-1',
    familyGroupId: 'fam-1',
    categoryId: 'cat-1',
    amountLimit,
    month: 12,
    year: 2026,
    scope: 'family',
    ownerUserId: null,
    hasRollover: false,
    isOverride: false,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  spent,
  remaining: amountLimit - spent,
  percentage: Math.round((spent / amountLimit) * 100),
  status: spent >= amountLimit ? 'exceeded' : spent >= amountLimit * 0.8 ? 'warning' : 'ok',
});

const makeTx = (amount: number): Transaction => ({
  id: 'tx-1',
  familyGroupId: 'fam-1',
  accountId: 'acc-1',
  categoryId: 'cat-1',
  createdByUserId: 'user-1',
  amount,
  currency: 'COP',
  description: null,
  merchantName: null,
  type: 'expense',
  status: 'confirmed',
  transactionDate: '2026-12-07',
  transferToAccountId: null,
  isRecurringInstance: false,
  recurringRuleId: null,
  inputMethod: 'manual',
  aiMetadata: null,
  isPrivate: false,
  createdAt: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
  syncedAt: null,
});

describe('BudgetAlertService.checkAndAlert', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('envía alerta crítica una sola vez al cruzar el 100%', async () => {
    const sendSpy = vi.spyOn(BudgetAlertService as any, 'sendNotification').mockResolvedValue(undefined);
    vi.spyOn(BudgetAlertService, 'requestPermissions').mockResolvedValue(true);

    // Cruzó de 90.000 (90%) a 110.000 (110%)
    await BudgetAlertService.checkAndAlert(makeProgress(110000, 100000), 'Entretenimiento', makeTx(20000));
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy.mock.calls[0][0]).toContain('Presupuesto Excedido');
  });

  it('no repite la alerta crítica si el presupuesto ya estaba excedido antes de la transacción', async () => {
    const sendSpy = vi.spyOn(BudgetAlertService as any, 'sendNotification').mockResolvedValue(undefined);
    vi.spyOn(BudgetAlertService, 'requestPermissions').mockResolvedValue(true);

    // Ya estaba en 110.000 (110%) y suma otro gasto de 15.000 -> 125.000 (125%)
    await BudgetAlertService.checkAndAlert(makeProgress(125000, 100000), 'Entretenimiento', makeTx(15000));
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('envía alerta preventiva solo al cruzar el 80%', async () => {
    const sendSpy = vi.spyOn(BudgetAlertService as any, 'sendNotification').mockResolvedValue(undefined);
    vi.spyOn(BudgetAlertService, 'requestPermissions').mockResolvedValue(true);

    // Cruzó de 70.000 (70%) a 85.000 (85%)
    await BudgetAlertService.checkAndAlert(makeProgress(85000, 100000), 'Entretenimiento', makeTx(15000));
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy.mock.calls[0][0]).toContain('80%');

    // Ya estaba en 85% y suma otro gasto llegando a 95% -> no repite
    sendSpy.mockClear();
    await BudgetAlertService.checkAndAlert(makeProgress(95000, 100000), 'Entretenimiento', makeTx(10000));
    expect(sendSpy).not.toHaveBeenCalled();
  });
});
