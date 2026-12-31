/**
 * ZenMoney — GenerateAnnualReviewUseCase
 *
 * Consolida el comportamiento financiero de un año completo (cierre de vigencia)
 * y genera lecciones aprendidas accionables para iniciar el siguiente año.
 */

import { Transaction } from '../entities/Transaction';
import { Category } from '../entities/Category';
import { Budget } from '../entities/Budget';
import { RecurringRule } from '../entities/RecurringRule';
import { ResolveEffectiveBudget } from './ResolveEffectiveBudget';

export interface MonthlyBreakdown {
  month: number; // 1-12
  label: string;
  income: number;
  expense: number;
  net: number;
}

export interface CategoryAnnualSummary {
  categoryId: string | null;
  name: string;
  color: string;
  icon: string;
  amount: number;
  percentage: number;
}

export interface AnnualLesson {
  id: string;
  type: 'positive' | 'warning' | 'tip';
  icon: string;
  title: string;
  description: string;
}

export interface AnnualReviewReport {
  year: number;
  totalIncome: number;
  totalExpense: number;
  netSavings: number;
  savingsRate: number; // 0-100 (puede ser negativo si gastó más de lo que ingresó)
  transactionCount: number;
  activeMonthsCount: number;
  monthlyAverageExpense: number;
  bestMonth: MonthlyBreakdown | null;
  peakExpenseMonth: MonthlyBreakdown | null;
  monthlyBreakdown: MonthlyBreakdown[];
  topCategories: CategoryAnnualSummary[];
  budgetAdherenceRate: number | null; // % de presupuestos mensuales cumplidos en el año
  lessons: AnnualLesson[];
}

const MONTH_LABELS_SHORT = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

export class GenerateAnnualReviewUseCase {
  static execute(params: {
    year: number;
    transactions: Transaction[];
    categories: Category[];
    budgets: Budget[];
  }): AnnualReviewReport {
    const { year, transactions, categories, budgets } = params;
    const yearPrefix = `${year}-`;

    const yearTxs = transactions.filter(
      (tx) => tx.status === 'confirmed' && tx.transactionDate.startsWith(yearPrefix)
    );

    const categoryMap = new Map(categories.map((c) => [c.id, c]));

    const monthlyMap = new Map<number, MonthlyBreakdown>();
    for (let m = 1; m <= 12; m++) {
      monthlyMap.set(m, {
        month: m,
        label: MONTH_LABELS_SHORT[m - 1],
        income: 0,
        expense: 0,
        net: 0,
      });
    }

    let totalIncome = 0;
    let totalExpense = 0;
    const categoryTotals = new Map<string, number>();

    for (const tx of yearTxs) {
      if (tx.type === 'transfer') continue;

      const monthNum = parseInt(tx.transactionDate.slice(5, 7), 10);
      const bucket = monthlyMap.get(monthNum);

      if (tx.type === 'income') {
        totalIncome += tx.amount;
        if (bucket) bucket.income += tx.amount;
      } else if (tx.type === 'expense') {
        totalExpense += tx.amount;
        if (bucket) bucket.expense += tx.amount;

        // Respetar splits si existen
        if (tx.aiMetadata?.splits && tx.aiMetadata.splits.length > 0) {
          for (const sp of tx.aiMetadata.splits) {
            const key = sp.categoryId || 'uncategorized';
            categoryTotals.set(key, (categoryTotals.get(key) || 0) + sp.amount);
          }
        } else {
          const key = tx.categoryId || 'uncategorized';
          categoryTotals.set(key, (categoryTotals.get(key) || 0) + tx.amount);
        }
      }
    }

    const monthlyBreakdown: MonthlyBreakdown[] = [];
    const activeMonths: MonthlyBreakdown[] = [];
    for (let m = 1; m <= 12; m++) {
      const entry = monthlyMap.get(m)!;
      entry.net = entry.income - entry.expense;
      monthlyBreakdown.push(entry);
      if (entry.income > 0 || entry.expense > 0) {
        activeMonths.push(entry);
      }
    }

    const netSavings = totalIncome - totalExpense;
    const savingsRate =
      totalIncome > 0 ? Math.round((netSavings / totalIncome) * 1000) / 10 : 0;

    const activeMonthsCount = activeMonths.length;
    const monthlyAverageExpense =
      activeMonthsCount > 0 ? Math.round(totalExpense / activeMonthsCount) : 0;

    const bestMonth =
      activeMonths.length > 0
        ? [...activeMonths].sort((a, b) => b.net - a.net)[0]
        : null;

    const peakExpenseMonth =
      activeMonths.length > 0
        ? [...activeMonths].filter((m) => m.expense > 0).sort((a, b) => b.expense - a.expense)[0] ||
          null
        : null;

    // Top 5 categorías de gasto
    const topCategories: CategoryAnnualSummary[] = Array.from(categoryTotals.entries())
      .map(([catKey, amount]) => {
        const cat = catKey === 'uncategorized' ? undefined : categoryMap.get(catKey);
        return {
          categoryId: cat ? cat.id : null,
          name: cat ? cat.name : 'Sin categoría',
          color: cat ? cat.color : '#6B7280',
          icon: cat ? cat.icon : 'tag-outline',
          amount,
          percentage: totalExpense > 0 ? Math.round((amount / totalExpense) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    // Cumplimiento anual de presupuestos en meses activos
    let budgetChecks = 0;
    let budgetMet = 0;
    for (const active of activeMonths) {
      const resolved = ResolveEffectiveBudget.resolveAll(budgets, year, active.month);
      if (resolved.length === 0) continue;

      const monthExpensesByCat = new Map<string, number>();
      for (const tx of yearTxs) {
        if (tx.type !== 'expense') continue;
        const txMonth = parseInt(tx.transactionDate.slice(5, 7), 10);
        if (txMonth !== active.month) continue;
        if (tx.categoryId) {
          monthExpensesByCat.set(
            tx.categoryId,
            (monthExpensesByCat.get(tx.categoryId) || 0) + tx.amount
          );
        }
      }

      for (const item of resolved) {
        const spent = monthExpensesByCat.get(item.budget.categoryId) || 0;
        budgetChecks++;
        if (spent <= item.budget.amountLimit) {
          budgetMet++;
        }
      }
    }

    const budgetAdherenceRate =
      budgetChecks > 0 ? Math.round((budgetMet / budgetChecks) * 100) : null;

    const lessons = this.buildLessons({
      year,
      totalIncome,
      totalExpense,
      netSavings,
      savingsRate,
      monthlyAverageExpense,
      bestMonth,
      peakExpenseMonth,
      topCategories,
      budgetAdherenceRate,
    });

    return {
      year,
      totalIncome,
      totalExpense,
      netSavings,
      savingsRate,
      transactionCount: yearTxs.length,
      activeMonthsCount,
      monthlyAverageExpense,
      bestMonth,
      peakExpenseMonth,
      monthlyBreakdown,
      topCategories,
      budgetAdherenceRate,
      lessons,
    };
  }

  private static buildLessons(ctx: {
    year: number;
    totalIncome: number;
    totalExpense: number;
    netSavings: number;
    savingsRate: number;
    monthlyAverageExpense: number;
    bestMonth: MonthlyBreakdown | null;
    peakExpenseMonth: MonthlyBreakdown | null;
    topCategories: CategoryAnnualSummary[];
    budgetAdherenceRate: number | null;
  }): AnnualLesson[] {
    const lessons: AnnualLesson[] = [];
    const nextYear = ctx.year + 1;

    if (ctx.totalIncome === 0 && ctx.totalExpense === 0) {
      return [
        {
          id: 'empty-year',
          type: 'tip',
          icon: 'calendar-plus',
          title: `Listo para registrar ${nextYear}`,
          description: `Aún no hay movimientos confirmados en ${ctx.year}. Empieza registrando tus cuentas y gastos diarios para construir tu historial.`,
        },
      ];
    }

    // 1. Lección de tasa de ahorro
    if (ctx.savingsRate >= 20) {
      lessons.push({
        id: 'savings-strong',
        type: 'positive',
        icon: 'trending-up',
        title: `Ahorraste el ${ctx.savingsRate}% de tus ingresos`,
        description: `Superaste la referencia saludable del 20%. En ${nextYear}, automatiza ese excedente hacia una meta de ahorro o inversión al inicio de cada mes.`,
      });
    } else if (ctx.netSavings >= 0) {
      lessons.push({
        id: 'savings-moderate',
        type: 'tip',
        icon: 'piggy-bank-outline',
        title: `Cerraste en positivo (${ctx.savingsRate}% de ahorro)`,
        description: `Tus ingresos cubrieron tus gastos, pero hay margen para acercarte al 20% en ${nextYear} definiendo un tope semanal en tu categoría principal.`,
      });
    } else {
      lessons.push({
        id: 'savings-deficit',
        type: 'warning',
        icon: 'alert-circle-outline',
        title: `Tus gastos superaron a tus ingresos`,
        description: `Para ${nextYear}, prioriza revisar tus gastos fijos y recortar temporalmente las categorías de deseos hasta recuperar balance positivo.`,
      });
    }

    // 2. Concentración en categoría principal
    const topCat = ctx.topCategories[0];
    if (topCat && topCat.percentage >= 30) {
      lessons.push({
        id: 'top-category',
        type: 'tip',
        icon: 'chart-pie',
        title: `${topCat.name} concentró el ${topCat.percentage}% del gasto`,
        description: `Es tu mayor palanca de optimización: reducir un 10% en ${topCat.name} liberaría un monto relevante cada mes de ${nextYear}.`,
      });
    }

    // 3. Estacionalidad (mes pico)
    if (
      ctx.peakExpenseMonth &&
      ctx.monthlyAverageExpense > 0 &&
      ctx.peakExpenseMonth.expense >= ctx.monthlyAverageExpense * 1.35
    ) {
      lessons.push({
        id: 'peak-season',
        type: 'warning',
        icon: 'calendar-alert',
        title: `${ctx.peakExpenseMonth.label} fue tu mes de mayor presión`,
        description: `Gastaste un ${Math.round(((ctx.peakExpenseMonth.expense - ctx.monthlyAverageExpense) / ctx.monthlyAverageExpense) * 100)}% más que tu promedio mensual. Crea un presupuesto puntual o fondo previo para esa época en ${nextYear}.`,
      });
    }

    // 4. Disciplina presupuestal
    if (ctx.budgetAdherenceRate !== null) {
      lessons.push({
        id: 'budget-adherence',
        type: ctx.budgetAdherenceRate >= 70 ? 'positive' : 'tip',
        icon: 'check-decagram-outline',
        title: `Cumpliste el ${ctx.budgetAdherenceRate}% de tus presupuestos`,
        description:
          ctx.budgetAdherenceRate >= 70
            ? `Tu planificación fue consistente durante el año. Mantén esos límites maestros como base para ${nextYear}.`
            : `Varios meses superaron el límite planeado. Recalibra tus presupuestos de ${nextYear} usando tu promedio real de ${ctx.year}.`,
      });
    }

    return lessons.slice(0, 4);
  }

  /**
   * Resume los compromisos recurrentes activos y la capacidad mensual sugerida de ahorro
   * para arrancar el nuevo año con claridad.
   */
  static summarizeYearStartReadiness(params: {
    report: AnnualReviewReport;
    recurringRules: RecurringRule[];
  }): {
    activeExpenseRecurrences: number;
    estimatedMonthlyFixedExpense: number;
    suggestedMonthlySavings: number;
  } {
    const activeExpenses = params.recurringRules.filter(
      (r) => r.isActive && r.type === 'expense'
    );

    const frequencyToMonthlyFactor: Record<RecurringRule['frequency'], number> = {
      daily: 30,
      weekly: 4.33,
      biweekly: 2.17,
      monthly: 1,
      yearly: 1 / 12,
    };

    const estimatedMonthlyFixedExpense = Math.round(
      activeExpenses.reduce(
        (sum, r) => sum + r.amount * (frequencyToMonthlyFactor[r.frequency] ?? 1),
        0
      )
    );

    const avgMonthlyNet =
      params.report.activeMonthsCount > 0
        ? Math.max(0, Math.round(params.report.netSavings / params.report.activeMonthsCount))
        : 0;
    const avgMonthlyIncome =
      params.report.activeMonthsCount > 0
        ? Math.round(params.report.totalIncome / params.report.activeMonthsCount)
        : 0;

    // Sugerir el ahorro mensual real promedio si fue positivo, o 10% del ingreso promedio
    const suggestedMonthlySavings =
      avgMonthlyNet > 0 ? avgMonthlyNet : Math.round(avgMonthlyIncome * 0.1);

    return {
      activeExpenseRecurrences: activeExpenses.length,
      estimatedMonthlyFixedExpense,
      suggestedMonthlySavings,
    };
  }
}
