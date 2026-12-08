import { describe, it, expect } from 'vitest';
import { ApplyBudgetCalibration } from '../../usecases/ApplyBudgetCalibration';
import { Budget } from '../../entities/Budget';

const makeBudget = (overrides: Partial<Budget> = {}): Budget => ({
  id: 'b-1',
  familyGroupId: 'fam-1',
  categoryId: 'cat-ent',
  amountLimit: 100000,
  month: 12,
  year: 2026,
  scope: 'family',
  ownerUserId: null,
  hasRollover: false,
  isOverride: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

describe('ApplyBudgetCalibration', () => {
  it('actualiza directamente un presupuesto maestro del mes actual', () => {
    const current = makeBudget({ id: 'b-dec', year: 2026, month: 12, amountLimit: 100000 });
    const ops = ApplyBudgetCalibration.buildOperations({
      newAmount: 730000,
      budgetItem: {
        categoryId: 'cat-ent',
        hasDirectBudget: true,
        budget: current,
        parentDirectSpent: 1149041,
        children: [],
      },
      existingMonthBudgets: [current],
      year: 2026,
      month: 12,
    });

    expect(ops).toEqual([
      {
        type: 'update',
        id: 'b-dec',
        data: expect.objectContaining({
          amountLimit: 730000,
          scope: 'family',
          isOverride: false,
        }),
      },
    ]);
  });

  it('crea nueva regla maestra en el mes actual cuando el presupuesto era heredado de un mes anterior', () => {
    const inherited = makeBudget({ id: 'b-oct', year: 2026, month: 10, amountLimit: 100000, hasRollover: true });
    const ops = ApplyBudgetCalibration.buildOperations({
      newAmount: 730000,
      budgetItem: {
        categoryId: 'cat-ent',
        hasDirectBudget: true,
        budget: inherited,
        parentDirectSpent: 1149041,
        children: [],
      },
      existingMonthBudgets: [],
      year: 2026,
      month: 12,
    });

    expect(ops).toEqual([
      {
        type: 'create',
        data: {
          categoryId: 'cat-ent',
          amountLimit: 730000,
          year: 2026,
          month: 12,
          scope: 'family',
          ownerUserId: null,
          hasRollover: true,
          isOverride: false,
        },
      },
    ]);
  });

  it('actualiza un override existente si el mes actual tiene anulación puntual', () => {
    const overrideBudget = makeBudget({
      id: 'b-ovr',
      year: 2026,
      month: 12,
      isOverride: true,
      overrideReason: 'Navidad',
    });

    const ops = ApplyBudgetCalibration.buildOperations({
      newAmount: 730000,
      budgetItem: {
        categoryId: 'cat-ent',
        hasDirectBudget: true,
        budget: overrideBudget,
        parentDirectSpent: 900000,
        children: [],
      },
      existingMonthBudgets: [overrideBudget],
      year: 2026,
      month: 12,
    });

    expect(ops).toEqual([
      {
        type: 'update',
        id: 'b-ovr',
        data: expect.objectContaining({
          amountLimit: 730000,
          isOverride: true,
          overrideReason: 'Navidad',
        }),
      },
    ]);
  });

  it('distribuye proporcionalmente el nuevo límite entre subcategorías cuando es un presupuesto consolidado sin presupuesto directo en el padre', () => {
    const childCine = makeBudget({ id: 'b-cine', categoryId: 'cat-cine', year: 2026, month: 12, amountLimit: 50000 });
    const childStream = makeBudget({ id: 'b-stream', categoryId: 'cat-stream', year: 2026, month: 10, amountLimit: 50000 });

    const ops = ApplyBudgetCalibration.buildOperations({
      newAmount: 730000,
      budgetItem: {
        categoryId: 'cat-ent',
        hasDirectBudget: false,
        budget: undefined,
        parentDirectSpent: 0,
        children: [
          { categoryId: 'cat-cine', amountLimit: 50000, spent: 800000, budget: childCine },
          { categoryId: 'cat-stream', amountLimit: 50000, spent: 200000, budget: childStream },
        ],
      },
      existingMonthBudgets: [childCine],
      year: 2026,
      month: 12,
    });

    expect(ops).toHaveLength(2);
    expect(ops[0].type).toBe('update');
    expect(ops[1].type).toBe('create');
    const sum = ops.reduce((acc, op) => acc + (op.data.amountLimit ?? 0), 0);
    expect(sum).toBe(730000);
  });
});
