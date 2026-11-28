import { Transaction } from '../entities/Transaction';
import { Challenge } from '../entities/Challenge';
import { Category } from '../entities/Category';
import { Account } from '../entities/Account';
import { FinancialMethodology } from '../entities/FinancialMethodology';
import { CalculateRegistrationStreak } from './CalculateRegistrationStreak';
import { CalculateFinancialHealth } from './CalculateFinancialHealth';
import { getLocalDateString } from '../utils/dateUtils';

export interface BadgeItem {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  category: 'habit' | 'savings' | 'budget';
  unlocked: boolean;
  unlockedDate?: string;
  color: string;
}

export interface PersistedUnlockInfo {
  unlockedDate: string;
  lastEarnedDate: string;
}

export interface EvaluateBadgesContext {
  allTxs?: Transaction[];
  categories?: Category[];
  accounts?: Account[];
  budgetsCount?: number;
  referenceDateStr?: string;
  persistedUnlocks?: Record<string, PersistedUnlockInfo>;
}

const DEFAULT_50_30_20: FinancialMethodology = {
  id: 'default-50-30-20',
  familyGroupId: null,
  name: '50/30/20',
  code: 'rule_50_30_20',
  description: '50% Necesidades / 30% Deseos / 20% Ahorros',
  isPreset: true,
  targets: { needs: 50, wants: 30, savings: 20 },
  isActive: true,
  createdAt: '',
};

export class EvaluateBadges {
  static execute(
    userTxs: Transaction[],
    challenge: Challenge | null,
    context: EvaluateBadgesContext = {}
  ): BadgeItem[] {
    const todayStr = context.referenceDateStr || getLocalDateString();
    const categories = context.categories || [];
    const accounts = context.accounts || [];
    const allTxs = context.allTxs || userTxs;

    const categoryMap = new Map<string, Category>();
    categories.forEach((c) => categoryMap.set(c.id, c));

    const accountMap = new Map<string, Account>();
    accounts.forEach((a) => accountMap.set(a.id, a));

    // 1. Constancia de Acero (Racha de 7 días o desafío de 7 días completado)
    const dates = userTxs.map((tx) => tx.transactionDate);
    const streak = new CalculateRegistrationStreak().execute(dates, todayStr);
    const constanciaUnlocked = streak >= 7 || challenge?.status === 'completed';

    // 2. Constructor de Capital (Aporte a Inversión o Ahorro por descripción, categoría o transferencia)
    const constructorUnlocked = userTxs.some((tx) => {
      if (tx.status !== 'confirmed') return false;
      if (tx.type === 'transfer' && tx.transferToAccountId) {
        const targetAcc = accountMap.get(tx.transferToAccountId);
        const targetName = (targetAcc?.name || '').toLowerCase();
        if (targetAcc?.type === 'investment' || targetName.includes('ahorro')) {
          return true;
        }
      }
      if (tx.type === 'expense') {
        const desc = (tx.description || '').toLowerCase();
        if (desc.includes('ahorro') || desc.includes('inversion') || desc.includes('inversión')) {
          return true;
        }
        if (tx.categoryId) {
          const cat = categoryMap.get(tx.categoryId);
          const catName = (cat?.name || '').toLowerCase();
          if (
            cat?.budgetRole === 'savings' ||
            catName.includes('ahorro') ||
            catName.includes('inversion') ||
            catName.includes('inversión')
          ) {
            return true;
          }
        }
      }
      return false;
    });

    // 3. Mente Realista (Presupuesto configurado y activo)
    const menteUnlocked =
      context.budgetsCount !== undefined ? context.budgetsCount > 0 : userTxs.length >= 20;

    // 4. Escudo Fugas Hormiga (Control real durante los últimos 7 días con al menos 3 días activos)
    const refDate = new Date(`${todayStr}T12:00:00`);
    const sevenDaysAgo = new Date(refDate);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    const sevenDaysAgoStr = getLocalDateString(sevenDaysAgo);

    const recentUserTxs = userTxs.filter(
      (tx) =>
        tx.status === 'confirmed' &&
        tx.transactionDate >= sevenDaysAgoStr &&
        tx.transactionDate <= todayStr
    );
    const activeDaysLast7 = new Set(recentUserTxs.map((tx) => tx.transactionDate)).size;
    const recentExpenses = recentUserTxs.filter((tx) => tx.type === 'expense');
    const hormigas = recentExpenses.filter((tx) => {
      const threshold = tx.currency === 'USD' || tx.currency === 'EUR' ? 10 : 20000;
      return tx.amount < threshold;
    });
    const escudoUnlocked = activeDaysLast7 >= 3 && recentExpenses.length > 0 && hormigas.length <= 2;

    // 5. Familia Implacable (Al menos 2 miembros de la familia registrando en los últimos 7 días)
    const recentFamilyMembers = new Set(
      allTxs
        .filter(
          (tx) =>
            tx.status === 'confirmed' &&
            tx.transactionDate >= sevenDaysAgoStr &&
            tx.transactionDate <= todayStr &&
            Boolean(tx.createdByUserId)
        )
        .map((tx) => tx.createdByUserId)
    );
    const familiaUnlocked = recentFamilyMembers.size >= 2;

    // 6. Cierre de Mes Dorado (Necesidades dentro del 50% en el mes actual o el mes anterior cerrado)
    const monthPrefix = todayStr.slice(0, 7);
    const prevMonthRef = new Date(`${todayStr}T12:00:00`);
    prevMonthRef.setDate(1);
    prevMonthRef.setMonth(prevMonthRef.getMonth() - 1);
    const prevMonthPrefix = getLocalDateString(prevMonthRef).slice(0, 7);

    const checkMonthNeeds = (prefix: string): boolean => {
      const mTxs = allTxs.filter(
        (tx) => tx.status === 'confirmed' && tx.transactionDate.startsWith(prefix)
      );
      if (mTxs.length === 0 || categories.length === 0) return false;
      const health = CalculateFinancialHealth.execute(
        mTxs,
        categories,
        DEFAULT_50_30_20,
        accounts
      );
      return (
        health.totalIncome > 0 &&
        health.actualAmounts.needs > 0 &&
        health.actualPercentages.needs <= 50
      );
    };

    const cleanMonthUnlocked = checkMonthNeeds(monthPrefix) || checkMonthNeeds(prevMonthPrefix);

    const persistedUnlocks = context.persistedUnlocks || {};
    const daysBetween = (older: string, newer: string): number => {
      const a = new Date(`${older}T12:00:00`).getTime();
      const b = new Date(`${newer}T12:00:00`).getTime();
      return Math.floor((b - a) / 86400000);
    };

    const rawBadges: BadgeItem[] = [
      {
        id: 'badge-streak-7d',
        title: 'Constancia de Acero',
        subtitle: '7 días seguidos registrando movimientos',
        icon: 'fire',
        category: 'habit',
        unlocked: constanciaUnlocked,
        unlockedDate: constanciaUnlocked ? todayStr : undefined,
        color: '#F97316',
      },
      {
        id: 'badge-investment',
        title: 'Constructor de Capital',
        subtitle: 'Primer aporte a Inversión o Ahorro activo',
        icon: 'rocket-launch',
        category: 'savings',
        unlocked: constructorUnlocked,
        unlockedDate: constructorUnlocked ? todayStr : undefined,
        color: '#059669',
      },
      {
        id: 'badge-realistic-budget',
        title: 'Mente Realista',
        subtitle: 'Configuraste tu presupuesto mensual inteligente',
        icon: 'lightning-bolt',
        category: 'budget',
        unlocked: menteUnlocked,
        unlockedDate: menteUnlocked ? todayStr : undefined,
        color: '#2563EB',
      },
      {
        id: 'badge-frugal-7d',
        title: 'Escudo Fugas Hormiga',
        subtitle: 'Semana activa con gastos de antojitos bajo control',
        icon: 'shield-check',
        category: 'savings',
        unlocked: escudoUnlocked,
        unlockedDate: escudoUnlocked ? todayStr : undefined,
        color: '#8B5CF6',
      },
      {
        id: 'badge-family-team',
        title: 'Familia Implacable',
        subtitle: '2+ miembros registrando movimientos esta semana',
        icon: 'account-group',
        category: 'habit',
        unlocked: familiaUnlocked,
        unlockedDate: familiaUnlocked ? todayStr : undefined,
        color: '#EC4899',
      },
      {
        id: 'badge-clean-month',
        title: 'Cierre de Mes Dorado',
        subtitle: 'Mantuviste las Necesidades dentro del 50%',
        icon: 'crown',
        category: 'budget',
        unlocked: cleanMonthUnlocked,
        unlockedDate: cleanMonthUnlocked ? todayStr : undefined,
        color: '#EAB308',
      },
    ];

    return rawBadges.map((badge) => {
      const remembered = persistedUnlocks[badge.id];
      const isRememberedValid =
        remembered !== undefined && daysBetween(remembered.lastEarnedDate, todayStr) <= 90;

      if (badge.unlocked) {
        return {
          ...badge,
          unlockedDate: isRememberedValid ? remembered.unlockedDate : badge.unlockedDate || todayStr,
        };
      }

      if (isRememberedValid) {
        return {
          ...badge,
          unlocked: true,
          unlockedDate: remembered.unlockedDate,
        };
      }

      return badge;
    });
  }
}
