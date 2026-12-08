/**
 * ZenMoney — Caso de Uso: ApplyBudgetCalibration
 *
 * Calcula las operaciones reales (create / update) necesarias para aplicar una sugerencia
 * inteligente de presupuesto sobre una categoría, respetando:
 * 1. Presupuestos directos del mes actual (maestros o overrides).
 * 2. Presupuestos maestros heredados de meses anteriores (crea nueva regla desde el mes objetivo sin mutar el pasado).
 * 3. Presupuestos padre consolidados por subcategorías (distribuye el nuevo límite proporcionalmente entre las subcategorías).
 */

import { Budget, CreateBudgetInput } from '../entities/Budget';

export interface CalibrationTargetChild {
  categoryId: string;
  amountLimit: number;
  spent: number;
  budget: Budget;
}

export interface CalibrationBudgetItem {
  categoryId: string;
  hasDirectBudget: boolean;
  budget?: Budget;
  parentDirectSpent: number;
  children: CalibrationTargetChild[];
}

export type BudgetCalibrationOperation =
  | {
      type: 'update';
      id: string;
      data: Partial<CreateBudgetInput>;
    }
  | {
      type: 'create';
      data: CreateBudgetInput;
    };

export interface ApplyBudgetCalibrationParams {
  newAmount: number;
  budgetItem: CalibrationBudgetItem;
  existingMonthBudgets: Budget[];
  year: number;
  month: number;
  currentUserId?: string | null;
}

export class ApplyBudgetCalibration {
  static buildOperations(params: ApplyBudgetCalibrationParams): BudgetCalibrationOperation[] {
    const { newAmount, budgetItem, existingMonthBudgets, year, month, currentUserId } = params;
    const targetTotal = Math.round(newAmount);

    if (targetTotal <= 0) {
      return [];
    }

    // Caso 1: Categoría padre consolidada por subcategorías
    if (budgetItem.children.length > 0) {
      const targets: { categoryId: string; budget: Budget; weight: number }[] = budgetItem.children.map((c) => ({
        categoryId: c.categoryId,
        budget: c.budget,
        weight: Math.max(c.spent, c.amountLimit, 1),
      }));

      // Si además tiene presupuesto directo con gastos directos, participa en la consolidación
      if (budgetItem.hasDirectBudget && budgetItem.budget && budgetItem.parentDirectSpent > 0) {
        targets.push({
          categoryId: budgetItem.categoryId,
          budget: budgetItem.budget,
          weight: Math.max(budgetItem.parentDirectSpent, budgetItem.budget.amountLimit, 1),
        });
      }

      const amounts = this.distributeProportionally(
        targetTotal,
        targets.map((t) => t.weight)
      );

      return targets.map((target, index) =>
        this.buildSingleOperation(
          target.budget,
          target.categoryId,
          amounts[index],
          existingMonthBudgets,
          year,
          month,
          currentUserId
        )
      );
    }

    // Caso 2: Presupuesto directo sin subcategorías consolidadas
    return [
      this.buildSingleOperation(
        budgetItem.budget,
        budgetItem.categoryId,
        targetTotal,
        existingMonthBudgets,
        year,
        month,
        currentUserId
      ),
    ];
  }

  private static buildSingleOperation(
    resolvedBudget: Budget | undefined,
    categoryId: string,
    amountLimit: number,
    existingMonthBudgets: Budget[],
    year: number,
    month: number,
    currentUserId?: string | null
  ): BudgetCalibrationOperation {
    const scope = resolvedBudget?.scope || 'family';
    const ownerUserId = scope === 'individual' ? (resolvedBudget?.ownerUserId || currentUserId || null) : null;
    const isOverride = Boolean(resolvedBudget?.isOverride);

    // Si el presupuesto resuelto pertenece exactamente al mes actual, actualizarlo directamente
    if (resolvedBudget && resolvedBudget.year === year && resolvedBudget.month === month) {
      return {
        type: 'update',
        id: resolvedBudget.id,
        data: {
          amountLimit,
          scope,
          ownerUserId,
          hasRollover: resolvedBudget.hasRollover,
          isOverride: resolvedBudget.isOverride,
          overrideReason: resolvedBudget.overrideReason,
        },
      };
    }

    // Buscar si ya existe un registro explícito en (year, month) para esa categoría y ámbito
    const existingInMonth = existingMonthBudgets.find(
      (b) =>
        b.categoryId === categoryId &&
        (b.scope || 'family') === scope &&
        (scope === 'family' || b.ownerUserId === ownerUserId) &&
        Boolean(b.isOverride) === isOverride
    );

    if (existingInMonth) {
      return {
        type: 'update',
        id: existingInMonth.id,
        data: {
          amountLimit,
          scope,
          ownerUserId,
          hasRollover: existingInMonth.hasRollover,
          isOverride: existingInMonth.isOverride,
          overrideReason: existingInMonth.overrideReason,
        },
      };
    }

    // Presupuesto heredado de un mes anterior (maestro) o inexistente en este mes:
    // crear nueva regla maestra a partir de (year, month) sin alterar el historial pasado.
    return {
      type: 'create',
      data: {
        categoryId,
        amountLimit,
        year,
        month,
        scope,
        ownerUserId,
        hasRollover: resolvedBudget?.hasRollover ?? false,
        isOverride: false,
      },
    };
  }

  private static distributeProportionally(total: number, weights: number[]): number[] {
    if (weights.length === 0) return [];
    if (weights.length === 1) return [total];

    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    const allocated = weights.map((w) => {
      const raw = (total * w) / totalWeight;
      const rounded = Math.round(raw / 1000) * 1000;
      return Math.max(1, rounded);
    });

    const currentSum = allocated.reduce((acc, val) => acc + val, 0);
    const diff = total - currentSum;

    // Ajustar el residuo sobre el elemento con mayor peso para que la suma sea exacta
    let maxIdx = 0;
    for (let i = 1; i < weights.length; i++) {
      if (weights[i] > weights[maxIdx]) maxIdx = i;
    }
    allocated[maxIdx] = Math.max(1, allocated[maxIdx] + diff);

    return allocated;
  }
}
