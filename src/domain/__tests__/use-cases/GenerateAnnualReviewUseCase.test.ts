import { describe, it, expect } from 'vitest';
import { GenerateAnnualReviewUseCase } from '../../usecases/GenerateAnnualReviewUseCase';
import { Transaction } from '../../entities/Transaction';
import { Category } from '../../entities/Category';
import { Budget } from '../../entities/Budget';

const makeTx = (overrides: Partial<Transaction>): Transaction => ({
  id: 'tx-1',
  familyGroupId: 'fam-1',
  accountId: 'acc-1',
  categoryId: 'cat-food',
  createdByUserId: 'usr-1',
  type: 'expense',
  amount: 100000,
  currency: 'COP',
  description: 'Test',
  merchantName: null,
  transactionDate: '2026-06-15',
  transferToAccountId: null,
  isRecurringInstance: false,
  recurringRuleId: null,
  status: 'confirmed',
  inputMethod: 'manual',
  aiMetadata: null,
  isPrivate: false,
  createdAt: '2026-06-15T10:00:00.000Z',
  updatedAt: '2026-06-15T10:00:00.000Z',
  syncedAt: null,
  ...overrides,
});

const categories: Category[] = [
  {
    id: 'cat-food',
    familyGroupId: 'fam-1',
    name: 'Alimentación',
    icon: 'food',
    color: '#27AE60',
    parentCategoryId: null,
    budgetRole: 'needs',
    isSystem: false,
    isPrivate: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat-home',
    familyGroupId: 'fam-1',
    name: 'Hogar',
    icon: 'home',
    color: '#3B82F6',
    parentCategoryId: null,
    budgetRole: 'needs',
    isSystem: false,
    isPrivate: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const budgets: Budget[] = [
  {
    id: 'bud-1',
    familyGroupId: 'fam-1',
    categoryId: 'cat-food',
    amountLimit: 500000,
    year: 2026,
    month: 1,
    scope: 'family',
    ownerUserId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('GenerateAnnualReviewUseCase', () => {
  it('consolida ingresos, gastos, tasa de ahorro, top categorías y lecciones de un año', () => {
    const txs: Transaction[] = [
      makeTx({ id: 'inc-1', type: 'income', categoryId: null, amount: 5000000, transactionDate: '2026-03-01' }),
      makeTx({ id: 'inc-2', type: 'income', categoryId: null, amount: 5000000, transactionDate: '2026-12-01' }),
      makeTx({ id: 'exp-1', type: 'expense', categoryId: 'cat-food', amount: 400000, transactionDate: '2026-03-10' }),
      makeTx({ id: 'exp-2', type: 'expense', categoryId: 'cat-home', amount: 1200000, transactionDate: '2026-03-12' }),
      makeTx({ id: 'exp-3', type: 'expense', categoryId: 'cat-food', amount: 3000000, transactionDate: '2026-12-20' }),
      // Transferencia y transacción de otro año deben excluirse
      makeTx({ id: 'tr-1', type: 'transfer', categoryId: null, amount: 900000, transactionDate: '2026-03-15' }),
      makeTx({ id: 'old-1', type: 'expense', categoryId: 'cat-food', amount: 999999, transactionDate: '2025-12-31' }),
    ];

    const report = GenerateAnnualReviewUseCase.execute({
      year: 2026,
      transactions: txs,
      categories,
      budgets,
    });

    expect(report.totalIncome).toBe(10000000);
    expect(report.totalExpense).toBe(4600000);
    expect(report.netSavings).toBe(5400000);
    expect(report.savingsRate).toBe(54);
    expect(report.activeMonthsCount).toBe(2);
    expect(report.bestMonth?.month).toBe(3); // Marzo neto: 5M - 1.6M = 3.4M
    expect(report.peakExpenseMonth?.month).toBe(12); // Diciembre gasto: 3M
    expect(report.topCategories[0].name).toBe('Alimentación');
    expect(report.topCategories[0].amount).toBe(3400000);
    // Presupuesto Alimentación ($500k): cumplido en marzo ($400k), excedido en dic ($3M) => 50%
    expect(report.budgetAdherenceRate).toBe(50);
    expect(report.lessons.some((l) => l.id === 'savings-strong')).toBe(true);
    expect(report.lessons.some((l) => l.id === 'top-category')).toBe(true);
  });

  it('maneja un año sin movimientos devolviendo métricas en cero y guía inicial', () => {
    const report = GenerateAnnualReviewUseCase.execute({
      year: 2027,
      transactions: [],
      categories,
      budgets: [],
    });

    expect(report.totalIncome).toBe(0);
    expect(report.totalExpense).toBe(0);
    expect(report.netSavings).toBe(0);
    expect(report.activeMonthsCount).toBe(0);
    expect(report.bestMonth).toBeNull();
    expect(report.lessons).toHaveLength(1);
    expect(report.lessons[0].id).toBe('empty-year');
  });

  it('resume compromisos recurrentes activos y capacidad mensual de ahorro para el nuevo año', () => {
    const txs: Transaction[] = [
      makeTx({ id: 'inc-1', type: 'income', categoryId: null, amount: 4000000, transactionDate: '2026-06-01' }),
      makeTx({ id: 'exp-1', type: 'expense', categoryId: 'cat-food', amount: 3000000, transactionDate: '2026-06-10' }),
    ];
    const report = GenerateAnnualReviewUseCase.execute({
      year: 2026,
      transactions: txs,
      categories,
      budgets,
    });

    const readiness = GenerateAnnualReviewUseCase.summarizeYearStartReadiness({
      report,
      recurringRules: [
        {
          id: 'r-1',
          familyGroupId: 'fam-1',
          accountId: 'acc-1',
          categoryId: 'cat-home',
          type: 'expense',
          amount: 100000,
          description: 'Internet',
          frequency: 'monthly',
          dayOfMonth: 5,
          startDate: '2026-01-05',
          endDate: null,
          isActive: true,
          createdAt: '2026-01-01',
        },
        {
          id: 'r-2',
          familyGroupId: 'fam-1',
          accountId: 'acc-1',
          categoryId: 'cat-home',
          type: 'expense',
          amount: 120000,
          description: 'Suscripción anual',
          frequency: 'yearly',
          dayOfMonth: 1,
          startDate: '2026-01-01',
          endDate: null,
          isActive: true,
          createdAt: '2026-01-01',
        },
        {
          id: 'r-3',
          familyGroupId: 'fam-1',
          accountId: 'acc-1',
          categoryId: null,
          type: 'expense',
          amount: 50000,
          description: 'Inactiva',
          frequency: 'monthly',
          dayOfMonth: 1,
          startDate: '2026-01-01',
          endDate: null,
          isActive: false,
          createdAt: '2026-01-01',
        },
      ],
    });

    expect(readiness.activeExpenseRecurrences).toBe(2);
    expect(readiness.estimatedMonthlyFixedExpense).toBe(110000); // 100k + 120k/12
    expect(readiness.suggestedMonthlySavings).toBe(1000000); // 4M - 3M en 1 mes activo
  });
});
