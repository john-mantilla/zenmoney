import { describe, it, expect } from 'vitest';
import { BuildLiveBudgetMap } from '../../usecases/BuildLiveBudgetMap';
import { Budget } from '../../entities/Budget';
import { Category } from '../../entities/Category';
import { Transaction } from '../../entities/Transaction';

const categories: Category[] = [
  { id: 'cat-food', familyGroupId: 'fam-1', name: 'Alimentación', icon: 'food', color: '#10B981', parentCategoryId: null, budgetRole: 'needs', isSystem: false, isPrivate: false, createdAt: '2026-10-01T00:00:00Z' },
  { id: 'cat-rest', familyGroupId: 'fam-1', name: 'Restaurantes', icon: 'silverware', color: '#F59E0B', parentCategoryId: 'cat-food', budgetRole: 'wants', isSystem: false, isPrivate: false, createdAt: '2026-10-01T00:00:00Z' },
  { id: 'cat-mkt', familyGroupId: 'fam-1', name: 'Mercado', icon: 'cart', color: '#059669', parentCategoryId: 'cat-food', budgetRole: 'needs', isSystem: false, isPrivate: false, createdAt: '2026-10-01T00:00:00Z' },
];

const budgets: Budget[] = [
  // Heredados de octubre (maestros)
  { id: 'b-rest', familyGroupId: 'fam-1', categoryId: 'cat-rest', amountLimit: 400000, month: 10, year: 2026, scope: 'family', ownerUserId: null, hasRollover: false, isOverride: false, createdAt: '2026-10-01T00:00:00Z' },
  { id: 'b-mkt', familyGroupId: 'fam-1', categoryId: 'cat-mkt', amountLimit: 2500000, month: 10, year: 2026, scope: 'family', ownerUserId: null, hasRollover: false, isOverride: false, createdAt: '2026-10-01T00:00:00Z' },
  // Directo en diciembre sobre el padre
  { id: 'b-food', familyGroupId: 'fam-1', categoryId: 'cat-food', amountLimit: 100000, month: 12, year: 2026, scope: 'family', ownerUserId: null, hasRollover: false, isOverride: false, createdAt: '2026-12-01T00:00:00Z' },
];

const makeExpense = (id: string, categoryId: string, amount: number): Transaction => ({
  id,
  familyGroupId: 'fam-1',
  accountId: 'acc-1',
  categoryId,
  createdByUserId: 'u-1',
  type: 'expense',
  amount,
  currency: 'COP',
  description: null,
  merchantName: null,
  transactionDate: '2026-12-05',
  transferToAccountId: null,
  isRecurringInstance: false,
  recurringRuleId: null,
  status: 'confirmed',
  inputMethod: 'manual',
  aiMetadata: null,
  isPrivate: false,
  createdAt: '2026-12-05T00:00:00Z',
  updatedAt: '2026-12-05T00:00:00Z',
  syncedAt: null,
});

describe('BuildLiveBudgetMap', () => {
  it('resuelve subcategorías heredadas con su límite propio y consolida el límite del padre', () => {
    const expenses = [
      makeExpense('tx-1', 'cat-rest', 392500),
      makeExpense('tx-2', 'cat-mkt', 1595043),
      makeExpense('tx-3', 'cat-mkt', 35689),
      makeExpense('tx-4', 'cat-food', 21000),
    ];

    const map = BuildLiveBudgetMap.execute({
      allBudgets: budgets,
      categories,
      expenses,
      year: 2026,
      month: 12,
      currentUserId: 'u-1',
    });

    expect(map['cat-mkt']).toEqual({ limit: 2500000, spent: 1630732 });
    expect(map['cat-rest']).toEqual({ limit: 400000, spent: 392500 });
    expect(map['cat-food']).toEqual({ limit: 3000000, spent: 2044232 });
  });

  it('excluye la transacción en edición para no duplicar su monto en currentSpent', () => {
    const expenses = [
      makeExpense('tx-2', 'cat-mkt', 1595043),
      makeExpense('tx-3', 'cat-mkt', 35689),
    ];

    const map = BuildLiveBudgetMap.execute({
      allBudgets: budgets,
      categories,
      expenses,
      year: 2026,
      month: 12,
      currentUserId: 'u-1',
      excludeTransactionId: 'tx-3',
    });

    expect(map['cat-mkt']).toEqual({ limit: 2500000, spent: 1595043 });
  });
});
