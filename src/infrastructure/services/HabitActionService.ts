/**
 * ZenMoney — HabitActionService
 *
 * Orquesta las acciones reales de Hábitos Atómicos (tanto desde el OneTapHabitBanner
 * como desde los botones de notificación en pantalla de bloqueo) y sincroniza la
 * programación/cancelación de recordatorios con HabitNotificationManager.
 */

import { AtomicHabit, HabitLog, HabitSettings } from '../../domain/entities/AtomicHabit';
import { ConfirmHabitExpense } from '../../domain/usecases/ConfirmHabitExpense';
import { getLocalDateString } from '../../domain/utils/dateUtils';
import { HybridAccountRepository } from '../../data/repositories/HybridAccountRepository';
import { HybridTransactionRepository } from '../../data/repositories/HybridTransactionRepository';
import { useAuthStore } from '../auth/authStore';
import { useAtomicHabitsStore } from '../state/atomicHabitsStore';
import { HabitNotificationManager } from './HabitNotificationManager';
import { BudgetSyncHelper } from './BudgetSyncHelper';

export class HabitActionService {
  /**
   * Registra en 1 toque el cumplimiento del hábito:
   * - Si es `no_spend_day`, guarda el log diario de micro-victoria.
   * - Si es de gasto (`cap_per_occasion` / `daily_allowance`), crea la transacción real + log.
   */
  static async registerHabitOneTap(
    habit: AtomicHabit,
    accountIdOverride?: string
  ): Promise<{ transactionCreated: boolean }> {
    const today = getLocalDateString();

    if (habit.type === 'no_spend_day') {
      const log: HabitLog = {
        id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        habitId: habit.id,
        date: today,
        status: 'completed',
        amountSpent: 0,
        createdAt: new Date().toISOString(),
      };
      useAtomicHabitsStore.getState().recordHabitLog(log);
      return { transactionCreated: false };
    }

    const { userProfile } = useAuthStore.getState();
    const userId = userProfile?.id || 'local-user';
    const familyGroupId = userProfile?.familyGroupId || 'offline-family';

    let accountId = accountIdOverride || habit.defaultAccountId;
    if (!accountId) {
      const accountRepo = new HybridAccountRepository();
      const accounts = await accountRepo.getAll(true);
      const preferred =
        accounts.find((a) => a.isActive && (a.type === 'cash' || a.type === 'bank')) ||
        accounts.find((a) => a.isActive);
      accountId = preferred?.id;
    }

    if (!accountId) {
      throw new Error('No hay una cuenta activa disponible para registrar el hábito.');
    }

    const { transaction, habitLog } = ConfirmHabitExpense.execute({
      habit,
      accountId,
      familyGroupId,
      userId,
      date: today,
    });

    const txRepo = new HybridTransactionRepository();
    await txRepo.create({
      id: transaction.id,
      accountId: transaction.accountId,
      categoryId: transaction.categoryId ?? undefined,
      type: transaction.type,
      amount: transaction.amount,
      currency: transaction.currency,
      description: transaction.description ?? undefined,
      merchantName: transaction.merchantName ?? undefined,
      transactionDate: transaction.transactionDate,
      status: transaction.status,
      inputMethod: transaction.inputMethod,
      isPrivate: transaction.isPrivate,
    });
    useAtomicHabitsStore.getState().recordHabitLog(habitLog);
    BudgetSyncHelper.syncMonthlyBudget().catch(() => {});

    return { transactionCreated: true };
  }

  /**
   * Marca un hábito como omitido por hoy para descartar el banner/notificación del día.
   */
  static skipHabitToday(habitId: string): void {
    const log: HabitLog = {
      id: `log-skip-${Date.now()}`,
      habitId,
      date: getLocalDateString(),
      status: 'skipped',
      amountSpent: 0,
      createdAt: new Date().toISOString(),
    };
    useAtomicHabitsStore.getState().recordHabitLog(log);
  }

  /**
   * Sincroniza la programación o cancelación de notificaciones nativas para todos los hábitos
   * cuando cambian los ajustes globales o de notificaciones en Configuración.
   */
  static async syncHabitNotifications(
    habits: AtomicHabit[],
    settings: HabitSettings
  ): Promise<void> {
    const shouldSchedule = settings.isGloballyEnabled && settings.notificationsEnabled;

    for (const habit of habits) {
      const isCatEnabled = settings.categoryOverrides[habit.categoryId] ?? true;
      if (shouldSchedule && habit.isEnabled && isCatEnabled) {
        await HabitNotificationManager.scheduleHabitNudge(habit, settings);
      } else {
        await HabitNotificationManager.cancelHabitNudge(habit.id);
      }
    }
  }
}
