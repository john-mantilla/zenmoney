import { describe, it, expect } from 'vitest';
import { EvaluateBadges } from '../../usecases/EvaluateBadges';
import { Transaction } from '../../entities/Transaction';
import { Category } from '../../entities/Category';
import { Account } from '../../entities/Account';

const makeTx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: `tx-${Math.random().toString(36).slice(2, 8)}`,
  familyGroupId: 'fam-1',
  accountId: 'acc-1',
  categoryId: 'cat-needs',
  createdByUserId: 'user-1',
  type: 'expense',
  amount: 50000,
  currency: 'COP',
  description: 'Gasto general',
  merchantName: null,
  transactionDate: '2026-11-28',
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
  ...overrides,
});

const categories: Category[] = [
  {
    id: 'cat-needs',
    familyGroupId: 'fam-1',
    name: 'Alimentación',
    icon: 'food',
    color: '#2E7D5F',
    budgetRole: 'needs',
    parentCategoryId: null,
    isSystem: false,
    isPrivate: false,
    createdAt: '',
  },
  {
    id: 'cat-savings',
    familyGroupId: 'fam-1',
    name: 'Fondo de Ahorro',
    icon: 'piggy-bank',
    color: '#059669',
    budgetRole: 'savings',
    parentCategoryId: null,
    isSystem: false,
    isPrivate: false,
    createdAt: '',
  },
];

const accounts: Account[] = [
  {
    id: 'acc-1',
    familyGroupId: 'fam-1',
    ownerUserId: 'user-1',
    name: 'Nequi',
    type: 'bank',
    currency: 'COP',
    initialBalance: 1000000,
    icon: 'wallet',
    color: '#2E7D5F',
    isPrivate: false,
    isActive: true,
    createdAt: '',
  },
  {
    id: 'acc-inv',
    familyGroupId: 'fam-1',
    ownerUserId: 'user-1',
    name: 'CDT Inversión',
    type: 'investment',
    currency: 'COP',
    initialBalance: 500000,
    icon: 'trending-up',
    color: '#059669',
    isPrivate: false,
    isActive: true,
    createdAt: '',
  },
];

describe('EvaluateBadges', () => {
  it('desbloquea todas las insignias cuando se cumplen los criterios reales', () => {
    const streakDates = [
      '2026-11-22',
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
    ];

    const userTxs: Transaction[] = [
      ...streakDates.map((d) => makeTx({ transactionDate: d, amount: 45000 })),
      makeTx({
        id: 'tx-income',
        type: 'income',
        amount: 2000000,
        transactionDate: '2026-11-01',
      }),
      makeTx({
        id: 'tx-inv',
        type: 'transfer',
        accountId: 'acc-1',
        transferToAccountId: 'acc-inv',
        amount: 300000,
        transactionDate: '2026-11-28',
      }),
    ];

    const partnerTx = makeTx({
      id: 'tx-partner',
      createdByUserId: 'user-2',
      transactionDate: '2026-11-27',
      amount: 30000,
    });

    const badges = EvaluateBadges.execute(userTxs, null, {
      allTxs: [...userTxs, partnerTx],
      categories,
      accounts,
      budgetsCount: 2,
      referenceDateStr: '2026-11-28',
    });

    const byId = Object.fromEntries(badges.map((b) => [b.id, b]));

    expect(byId['badge-streak-7d'].unlocked).toBe(true);
    expect(byId['badge-investment'].unlocked).toBe(true);
    expect(byId['badge-realistic-budget'].unlocked).toBe(true);
    expect(byId['badge-frugal-7d'].unlocked).toBe(true);
    expect(byId['badge-family-team'].unlocked).toBe(true);
    expect(byId['badge-clean-month'].unlocked).toBe(true);
  });

  it('no desbloquea Escudo Fugas Hormiga con un solo gasto ni Familia Implacable con un solo usuario', () => {
    const userTxs = [makeTx({ transactionDate: '2026-11-28', amount: 50000 })];

    const badges = EvaluateBadges.execute(userTxs, null, {
      allTxs: userTxs,
      categories,
      accounts,
      budgetsCount: 0,
      referenceDateStr: '2026-11-28',
    });

    const byId = Object.fromEntries(badges.map((b) => [b.id, b]));

    expect(byId['badge-frugal-7d'].unlocked).toBe(false);
    expect(byId['badge-family-team'].unlocked).toBe(false);
    expect(byId['badge-realistic-budget'].unlocked).toBe(false);
    expect(byId['badge-clean-month'].unlocked).toBe(false);
  });

  it('recuerda insignias desbloqueadas dentro de los últimos 90 días y las expira después', () => {
    const rememberedWithin90 = EvaluateBadges.execute([], null, {
      allTxs: [],
      categories,
      accounts,
      budgetsCount: 0,
      referenceDateStr: '2026-11-28',
      persistedUnlocks: {
        'badge-clean-month': {
          unlockedDate: '2026-09-30',
          lastEarnedDate: '2026-09-30', // 59 días atrás
        },
      },
    });
    const cleanWithin = rememberedWithin90.find((b) => b.id === 'badge-clean-month');
    expect(cleanWithin?.unlocked).toBe(true);
    expect(cleanWithin?.unlockedDate).toBe('2026-09-30');

    const expiredAfter90 = EvaluateBadges.execute([], null, {
      allTxs: [],
      categories,
      accounts,
      budgetsCount: 0,
      referenceDateStr: '2026-11-28',
      persistedUnlocks: {
        'badge-clean-month': {
          unlockedDate: '2026-08-01',
          lastEarnedDate: '2026-08-01', // 119 días atrás (> 90)
        },
      },
    });
    const cleanExpired = expiredAfter90.find((b) => b.id === 'badge-clean-month');
    expect(cleanExpired?.unlocked).toBe(false);
  });
});
