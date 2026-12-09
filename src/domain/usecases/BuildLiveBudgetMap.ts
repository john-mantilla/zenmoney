/**
 * ZenMoney — Caso de Uso: BuildLiveBudgetMap
 *
 * Construye el mapa de límites y gastos acumulados por categoría para el LiveBudgetMeter
 * en el formulario de transacciones, respetando:
 * 1. Presupuestos maestros heredados y overrides mensuales (ResolveEffectiveBudget).
 * 2. Consolidación jerárquica padre + subcategorías (igual que Presupuestos).
 * 3. Exclusión de la transacción en edición para no duplicar su propio monto.
 */

import { Budget } from '../entities/Budget';
import { Category } from '../entities/Category';
import { Transaction } from '../entities/Transaction';
import { getImputedAmountForCategoryInMonth } from '../utils/budgetUtils';
import { ResolveEffectiveBudget } from './ResolveEffectiveBudget';

export interface LiveBudgetEntry {
  limit: number;
  spent: number;
}

export interface BuildLiveBudgetMapParams {
  allBudgets: Budget[];
  categories: Category[];
  expenses: Transaction[];
  year: number;
  month: number; // 1 - 12
  currentUserId?: string | null;
  excludeTransactionId?: string | null;
}

export class BuildLiveBudgetMap {
  static execute(params: BuildLiveBudgetMapParams): Record<string, LiveBudgetEntry> {
    const {
      allBudgets,
      categories,
      expenses,
      year,
      month,
      currentUserId,
      excludeTransactionId,
    } = params;

    const privacyBudgets = allBudgets.filter(
      (b) => b.scope === 'family' || !b.ownerUserId || b.ownerUserId === currentUserId
    );

    const resolved = ResolveEffectiveBudget.resolveAll(privacyBudgets, year, month);
    const effectiveBudgets = resolved.map((r) => r.budget);

    const targetYearMonth = `${year}-${String(month).padStart(2, '0')}`;
    const validExpenses = expenses.filter(
      (tx) =>
        tx.type === 'expense' &&
        tx.status === 'confirmed' &&
        (!excludeTransactionId || tx.id !== excludeTransactionId)
    );

    const getSpent = (categoryIds: string[], budget?: Budget): number => {
      return validExpenses
        .filter((tx) => {
          if (budget && budget.scope === 'individual' && budget.ownerUserId) {
            return tx.createdByUserId === budget.ownerUserId;
          }
          return true;
        })
        .reduce((sum, tx) => sum + getImputedAmountForCategoryInMonth(tx, categoryIds, targetYearMonth), 0);
    };

    const parentGroups: Record<string, { parentBudget?: Budget; subBudgets: Budget[] }> = {};

    for (const budget of effectiveBudgets) {
      const cat = categories.find((c) => c.id === budget.categoryId);
      const isSubcategory = Boolean(cat?.parentCategoryId);
      const parentId = isSubcategory ? cat!.parentCategoryId! : budget.categoryId;

      if (!parentGroups[parentId]) {
        parentGroups[parentId] = { subBudgets: [] };
      }

      if (isSubcategory) {
        parentGroups[parentId].subBudgets.push(budget);
      } else {
        parentGroups[parentId].parentBudget = budget;
      }
    }

    const map: Record<string, LiveBudgetEntry> = {};

    for (const [parentId, group] of Object.entries(parentGroups)) {
      // 1. Entradas individuales para cada subcategoría con presupuesto propio
      for (const sub of group.subBudgets) {
        map[sub.categoryId] = {
          limit: Number(sub.amountLimit) || 0,
          spent: getSpent([sub.categoryId], sub),
        };
      }

      // 2. Entrada consolidada para la categoría padre (hijos + presupuesto directo si existe)
      const allSubIds = categories.filter((c) => c.parentCategoryId === parentId).map((c) => c.id);
      const consolidatedCategoryIds = [parentId, ...allSubIds];
      const childrenLimit = group.subBudgets.reduce((sum, s) => sum + (Number(s.amountLimit) || 0), 0);
      const parentDirectLimit = group.parentBudget ? Number(group.parentBudget.amountLimit) || 0 : 0;

      map[parentId] = {
        limit: childrenLimit + parentDirectLimit,
        spent: getSpent(consolidatedCategoryIds, group.parentBudget || group.subBudgets[0]),
      };
    }

    return map;
  }
}
