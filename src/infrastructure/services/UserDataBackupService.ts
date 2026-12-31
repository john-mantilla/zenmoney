/**
 * ZenMoney — UserDataBackupService
 *
 * Servicio integral para exportar e importar toda la información de un usuario:
 * - Cuentas, Categorías, Etiquetas, Transacciones, Presupuestos,
 *   Reglas Recurrentes, Reglas de Autocategorización, Metas de Ahorro,
 *   Hábitos Atómicos y Configuración Conductual.
 * - Exportación lossless en JSON (`zenmoney-backup` v1) y exportación tabular en Excel (.xlsx).
 * - Importación idempotente con remapeo seguro de llaves foráneas y validación Zod.
 */

import * as XLSX from 'xlsx';
import { Platform } from 'react-native';
import { Account, CreateAccountInput } from '@domain/entities/Account';
import { Category, CreateCategoryInput } from '@domain/entities/Category';
import { Tag, CreateTagInput } from '@domain/entities/Tag';
import { Transaction, CreateTransactionInput } from '@domain/entities/Transaction';
import { Budget, CreateBudgetInput } from '@domain/entities/Budget';
import { RecurringRule, CreateRecurringRuleInput } from '@domain/entities/RecurringRule';
import { CategorizationRule, CreateCategorizationRuleInput } from '@domain/entities/CategorizationRule';
import { SavingsGoal, CreateSavingsGoalInput } from '@domain/entities/SavingsGoal';
import { AtomicHabit, HabitLog, HabitSettings } from '@domain/entities/AtomicHabit';
import {
  BACKUP_FORMAT_ID,
  BACKUP_SCHEMA_VERSION,
  ImportMode,
  ImportResult,
  UserBackupPayload,
} from '@domain/schemas/UserBackupSchema';
import { BUILD_CONFIG } from '@/src/config/buildInfo';

export interface BackupRepositories {
  accounts: {
    getAll: (preferCache?: boolean) => Promise<Account[]>;
    create: (input: CreateAccountInput) => Promise<Account>;
    delete?: (id: string) => Promise<void>;
  };
  categories: {
    getAll: (includeSystem?: boolean, preferCache?: boolean) => Promise<Category[]>;
    create: (input: CreateCategoryInput) => Promise<Category>;
    delete?: (id: string) => Promise<void>;
  };
  tags: {
    getAll: (preferCache?: boolean) => Promise<Tag[]>;
    create: (input: CreateTagInput & { id?: string }) => Promise<Tag>;
    delete?: (id: string) => Promise<void>;
  };
  transactions: {
    getAll: (filters?: any, preferCache?: boolean) => Promise<Transaction[]>;
    create: (input: CreateTransactionInput) => Promise<Transaction>;
    delete?: (id: string) => Promise<void>;
  };
  budgets: {
    getAll: (preferCache?: boolean) => Promise<Budget[]>;
    create: (input: CreateBudgetInput) => Promise<Budget>;
    delete?: (id: string) => Promise<void>;
  };
  recurringRules: {
    getAll: (preferCache?: boolean) => Promise<RecurringRule[]>;
    create: (input: CreateRecurringRuleInput) => Promise<RecurringRule>;
    delete?: (id: string) => Promise<void>;
  };
  categorizationRules: {
    getAll: () => Promise<CategorizationRule[]>;
    create: (input: CreateCategorizationRuleInput) => Promise<CategorizationRule>;
  };
  savingsGoals: {
    getAll: () => Promise<SavingsGoal[]>;
    create: (input: CreateSavingsGoalInput) => Promise<SavingsGoal>;
    delete?: (id: string) => Promise<void>;
  };
  habitsStore: {
    getState: () => {
      habits: AtomicHabit[];
      habitLogs: HabitLog[];
      restoreAll?: (habits: AtomicHabit[], habitLogs: HabitLog[]) => void;
      addHabit: (habit: AtomicHabit) => void;
      recordHabitLog: (log: HabitLog) => void;
    };
  };
  habitSettingsStore: {
    getState: () => {
      settings: HabitSettings;
      updateSettings: (partial: Partial<HabitSettings>) => void;
    };
  };
  userMeta?: {
    id?: string;
    displayName?: string;
    email?: string;
    familyGroupId?: string;
    familyGroupName?: string;
  };
  clearLocalBeforeReplace?: () => Promise<void>;
  onProgress?: (step: string, progress: number) => void;
}

/**
 * Construye el payload completo de respaldo JSON del usuario.
 */
export async function buildUserBackupPayload(deps: BackupRepositories): Promise<UserBackupPayload> {
  deps.onProgress?.('Recopilando cuentas y categorías...', 0.15);
  const [accounts, categories, tags] = await Promise.all([
    deps.accounts.getAll(false),
    deps.categories.getAll(true, false),
    deps.tags.getAll(false),
  ]);

  deps.onProgress?.('Recopilando movimientos financieros...', 0.45);
  const [transactions, budgets, recurringRules] = await Promise.all([
    deps.transactions.getAll(undefined, false),
    deps.budgets.getAll(false),
    deps.recurringRules.getAll(false),
  ]);

  deps.onProgress?.('Recopilando metas, reglas y hábitos...', 0.75);
  const [categorizationRules, savingsGoals] = await Promise.all([
    deps.categorizationRules.getAll(),
    deps.savingsGoals.getAll().catch(() => [] as SavingsGoal[]),
  ]);

  const habitsState = deps.habitsStore.getState();
  const habitSettingsState = deps.habitSettingsStore.getState();

  deps.onProgress?.('Generando archivo de respaldo...', 0.95);

  return {
    format: BACKUP_FORMAT_ID,
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: BUILD_CONFIG.version,
    user: deps.userMeta
      ? {
          id: deps.userMeta.id,
          displayName: deps.userMeta.displayName,
          email: deps.userMeta.email,
          familyGroupId: deps.userMeta.familyGroupId,
          familyGroupName: deps.userMeta.familyGroupName,
        }
      : undefined,
    data: {
      accounts,
      categories,
      tags,
      transactions: transactions.map((tx) => ({
        ...tx,
        tags: tx.tags ?? [],
      })),
      budgets,
      recurringRules,
      categorizationRules,
      savingsGoals,
      atomicHabits: {
        habits: habitsState.habits ?? [],
        habitLogs: habitsState.habitLogs ?? [],
      },
      habitSettings: habitSettingsState.settings as Record<string, any>,
    },
  };
}

/**
 * Genera un libro Excel (.xlsx) en Uint8Array a partir del respaldo del usuario
 * con hojas legibles para análisis externo.
 */
export function buildExcelWorkbookBytes(payload: UserBackupPayload): Uint8Array {
  const wb = XLSX.utils.book_new();

  const accountNameById = new Map(payload.data.accounts.map((a) => [a.id, a.name]));
  const categoryNameById = new Map(payload.data.categories.map((c) => [c.id, c.name]));

  // Hoja 1: Transacciones
  const txRows = payload.data.transactions.map((tx) => ({
    Fecha: tx.transactionDate,
    Tipo: tx.type === 'income' ? 'Ingreso' : tx.type === 'expense' ? 'Gasto' : 'Transferencia',
    Monto: tx.amount,
    Moneda: tx.currency,
    Cuenta: accountNameById.get(tx.accountId) || tx.accountId,
    CuentaDestino: tx.transferToAccountId
      ? accountNameById.get(tx.transferToAccountId) || tx.transferToAccountId
      : '',
    Categoría: tx.categoryId ? categoryNameById.get(tx.categoryId) || tx.categoryId : 'Sin categoría',
    Descripción: tx.description || '',
    Comercio: tx.merchantName || '',
    Etiquetas: (tx.tags || []).map((t) => t.name).join(', '),
    Estado: tx.status,
    Método: tx.inputMethod,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(txRows.length > 0 ? txRows : [{ Info: 'Sin transacciones' }]),
    'Transacciones'
  );

  // Hoja 2: Cuentas
  const accRows = payload.data.accounts.map((a) => ({
    Nombre: a.name,
    Tipo: a.type,
    Moneda: a.currency,
    SaldoInicial: a.initialBalance,
    SaldoActual: a.currentBalance ?? a.initialBalance,
    Activa: a.isActive ? 'Sí' : 'No',
    Privada: a.isPrivate ? 'Sí' : 'No',
    DiaCorte: a.closingDay ?? '',
    DiaPago: a.paymentDay ?? '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(accRows.length > 0 ? accRows : [{ Info: 'Sin cuentas' }]),
    'Cuentas'
  );

  // Hoja 3: Categorías
  const catRows = payload.data.categories.map((c) => ({
    Nombre: c.name,
    RolPresupuesto: c.budgetRole,
    EsSistema: c.isSystem ? 'Sí' : 'No',
    Padre: c.parentCategoryId ? categoryNameById.get(c.parentCategoryId) || c.parentCategoryId : '',
    Color: c.color,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(catRows.length > 0 ? catRows : [{ Info: 'Sin categorías' }]),
    'Categorías'
  );

  // Hoja 4: Presupuestos
  const budgetRows = payload.data.budgets.map((b) => ({
    Año: b.year,
    Mes: b.month,
    Categoría: categoryNameById.get(b.categoryId) || b.categoryId,
    Límite: b.amountLimit,
    Alcance: b.scope,
    Rollover: b.hasRollover ? 'Sí' : 'No',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(budgetRows.length > 0 ? budgetRows : [{ Info: 'Sin presupuestos' }]),
    'Presupuestos'
  );

  // Hoja 5: Metas de Ahorro y Recurrencias
  const goalRows = payload.data.savingsGoals.map((g) => ({
    Meta: g.name,
    Objetivo: g.targetAmount,
    Actual: g.currentAmount,
    FechaObjetivo: g.targetDate,
    Estado: g.status,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(goalRows.length > 0 ? goalRows : [{ Info: 'Sin metas de ahorro' }]),
    'Metas'
  );

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

/**
 * Importa un payload validado de respaldo en los repositorios del usuario.
 * Realiza remapeo seguro de IDs y llaves foráneas para evitar duplicados o huérfanos.
 */
export async function importUserBackupPayload(
  payload: UserBackupPayload,
  deps: BackupRepositories,
  mode: ImportMode = 'merge'
): Promise<ImportResult> {
  const result: ImportResult = {
    accountsImported: 0,
    categoriesImported: 0,
    tagsImported: 0,
    transactionsImported: 0,
    transactionsSkipped: 0,
    budgetsImported: 0,
    recurringRulesImported: 0,
    categorizationRulesImported: 0,
    savingsGoalsImported: 0,
    habitsImported: 0,
    warnings: [],
  };

  if (mode === 'replace') {
    deps.onProgress?.('Limpiando datos actuales...', 0.05);
    if (deps.clearLocalBeforeReplace) {
      await deps.clearLocalBeforeReplace();
    } else {
      // Limpieza vía repositorios (ej. en Web)
      const [existingTxs, existingBudgets, existingRecs, existingGoals, existingAccs, existingTags] =
        await Promise.all([
          deps.transactions.getAll(undefined, false).catch(() => []),
          deps.budgets.getAll(false).catch(() => []),
          deps.recurringRules.getAll(false).catch(() => []),
          deps.savingsGoals.getAll().catch(() => []),
          deps.accounts.getAll(false).catch(() => []),
          deps.tags.getAll(false).catch(() => []),
        ]);

      for (const tx of existingTxs) {
        await deps.transactions.delete?.(tx.id).catch(() => {});
      }
      for (const b of existingBudgets) {
        await deps.budgets.delete?.(b.id).catch(() => {});
      }
      for (const r of existingRecs) {
        await deps.recurringRules.delete?.(r.id).catch(() => {});
      }
      for (const g of existingGoals) {
        await deps.savingsGoals.delete?.(g.id).catch(() => {});
      }
      for (const a of existingAccs) {
        await deps.accounts.delete?.(a.id).catch(() => {});
      }
      for (const t of existingTags) {
        await deps.tags.delete?.(t.id).catch(() => {});
      }
    }
  }

  // Cargar estado actual para deduplicación y mapeo en modo merge
  deps.onProgress?.('Analizando registros existentes...', 0.12);
  const [currentAccounts, currentCategories, currentTags, currentTransactions, currentBudgets, currentRecs, currentCatRules, currentGoals] =
    await Promise.all([
      deps.accounts.getAll(false).catch(() => []),
      deps.categories.getAll(true, false).catch(() => []),
      deps.tags.getAll(false).catch(() => []),
      deps.transactions.getAll(undefined, false).catch(() => []),
      deps.budgets.getAll(false).catch(() => []),
      deps.recurringRules.getAll(false).catch(() => []),
      deps.categorizationRules.getAll().catch(() => []),
      deps.savingsGoals.getAll().catch(() => []),
    ]);

  // 1. Categorías (primero padres, luego hijas)
  deps.onProgress?.('Importando categorías...', 0.2);
  const categoryIdMap = new Map<string, string>();
  const existingCatById = new Map(currentCategories.map((c) => [c.id, c]));
  const existingCatByName = new Map(
    currentCategories.map((c) => [`${c.name.trim().toLowerCase()}::${c.parentCategoryId || ''}`, c])
  );

  const sortedCategories = [...payload.data.categories].sort((a, b) => {
    if (!a.parentCategoryId && b.parentCategoryId) return -1;
    if (a.parentCategoryId && !b.parentCategoryId) return 1;
    return 0;
  });

  for (const cat of sortedCategories) {
    const mappedParentId = cat.parentCategoryId
      ? categoryIdMap.get(cat.parentCategoryId) ?? cat.parentCategoryId
      : null;

    const byId = existingCatById.get(cat.id);
    if (byId) {
      categoryIdMap.set(cat.id, byId.id);
      continue;
    }

    const nameKey = `${cat.name.trim().toLowerCase()}::${mappedParentId || ''}`;
    const byName = existingCatByName.get(nameKey);
    if (byName) {
      categoryIdMap.set(cat.id, byName.id);
      continue;
    }

    try {
      const created = await deps.categories.create({
        id: cat.id,
        name: cat.name,
        icon: cat.icon,
        color: cat.color,
        parentCategoryId: mappedParentId,
        budgetRole: cat.budgetRole,
        isPrivate: cat.isPrivate,
      });
      categoryIdMap.set(cat.id, created.id);
      existingCatById.set(created.id, created);
      existingCatByName.set(nameKey, created);
      result.categoriesImported++;
    } catch (err: any) {
      result.warnings.push(`Categoría "${cat.name}": ${err?.message || 'no se pudo importar'}`);
    }
  }

  // 2. Cuentas
  deps.onProgress?.('Importando cuentas...', 0.32);
  const accountIdMap = new Map<string, string>();
  const existingAccById = new Map(currentAccounts.map((a) => [a.id, a]));
  const existingAccByName = new Map(currentAccounts.map((a) => [a.name.trim().toLowerCase(), a]));

  for (const acc of payload.data.accounts) {
    const byId = existingAccById.get(acc.id);
    if (byId) {
      accountIdMap.set(acc.id, byId.id);
      continue;
    }
    const byName = existingAccByName.get(acc.name.trim().toLowerCase());
    if (byName && mode === 'merge') {
      accountIdMap.set(acc.id, byName.id);
      continue;
    }

    try {
      const created = await deps.accounts.create({
        id: acc.id,
        name: acc.name,
        type: acc.type,
        initialBalance: acc.initialBalance,
        currency: acc.currency,
        closingDay: acc.closingDay ?? null,
        paymentDay: acc.paymentDay ?? null,
        isPrivate: acc.isPrivate ?? false,
        color: acc.color ?? undefined,
        icon: acc.icon ?? undefined,
      });
      accountIdMap.set(acc.id, created.id);
      existingAccById.set(created.id, created);
      result.accountsImported++;
    } catch (err: any) {
      result.warnings.push(`Cuenta "${acc.name}": ${err?.message || 'no se pudo importar'}`);
    }
  }

  // 3. Etiquetas (Tags)
  deps.onProgress?.('Importando etiquetas...', 0.42);
  const tagIdMap = new Map<string, string>();
  const existingTagById = new Map(currentTags.map((t) => [t.id, t]));
  const existingTagByName = new Map(currentTags.map((t) => [t.name.trim().toLowerCase(), t]));

  for (const tag of payload.data.tags) {
    const byId = existingTagById.get(tag.id);
    if (byId) {
      tagIdMap.set(tag.id, byId.id);
      continue;
    }
    const byName = existingTagByName.get(tag.name.trim().toLowerCase());
    if (byName) {
      tagIdMap.set(tag.id, byName.id);
      continue;
    }

    try {
      const created = await deps.tags.create({
        id: tag.id,
        name: tag.name,
        color: tag.color,
      });
      tagIdMap.set(tag.id, created.id);
      existingTagById.set(created.id, created);
      existingTagByName.set(tag.name.trim().toLowerCase(), created);
      result.tagsImported++;
    } catch (err: any) {
      result.warnings.push(`Etiqueta "${tag.name}": ${err?.message || 'no se pudo importar'}`);
    }
  }

  // 4. Transacciones
  deps.onProgress?.('Importando transacciones...', 0.6);
  const existingTxIds = new Set(currentTransactions.map((t) => t.id));
  const txIdMap = new Map<string, string>();

  for (const tx of payload.data.transactions) {
    if (existingTxIds.has(tx.id)) {
      txIdMap.set(tx.id, tx.id);
      result.transactionsSkipped++;
      continue;
    }

    const mappedAccountId = accountIdMap.get(tx.accountId);
    if (!mappedAccountId) {
      result.warnings.push(`Transacción ${tx.transactionDate}: cuenta de origen no encontrada.`);
      result.transactionsSkipped++;
      continue;
    }

    const mappedToAccountId = tx.transferToAccountId
      ? accountIdMap.get(tx.transferToAccountId) ?? null
      : null;
    const mappedCategoryId = tx.categoryId ? categoryIdMap.get(tx.categoryId) ?? null : null;
    const mappedTagIds = (tx.tags || [])
      .map((t) => tagIdMap.get(t.id))
      .filter((id): id is string => Boolean(id));

    try {
      const created = await deps.transactions.create({
        id: tx.id,
        accountId: mappedAccountId,
        categoryId: mappedCategoryId,
        type: tx.type,
        amount: tx.amount,
        currency: tx.currency,
        description: tx.description ?? null,
        merchantName: tx.merchantName ?? null,
        transactionDate: tx.transactionDate,
        transferToAccountId: mappedToAccountId,
        inputMethod: tx.inputMethod,
        status: tx.status,
        aiMetadata: tx.aiMetadata ?? null,
        isPrivate: tx.isPrivate ?? false,
        tags: mappedTagIds.length > 0 ? mappedTagIds : undefined,
      });
      txIdMap.set(tx.id, created.id);
      existingTxIds.add(created.id);
      result.transactionsImported++;
    } catch (err: any) {
      result.warnings.push(`Transacción (${tx.transactionDate}): ${err?.message || 'error al importar'}`);
    }
  }

  // 5. Presupuestos
  deps.onProgress?.('Importando presupuestos...', 0.75);
  const existingBudgetKeys = new Set(
    currentBudgets.map(
      (b) => `${b.categoryId}::${b.year}::${b.month}::${b.scope}::${b.isOverride ? 1 : 0}`
    )
  );
  const budgetIdMap = new Map<string, string>();

  for (const b of payload.data.budgets) {
    const mappedCategoryId = categoryIdMap.get(b.categoryId);
    if (!mappedCategoryId) continue;

    const key = `${mappedCategoryId}::${b.year}::${b.month}::${b.scope}::${b.isOverride ? 1 : 0}`;
    const existingMatch = currentBudgets.find(
      (cb) =>
        cb.id === b.id ||
        `${cb.categoryId}::${cb.year}::${cb.month}::${cb.scope}::${cb.isOverride ? 1 : 0}` === key
    );
    if (existingMatch) {
      budgetIdMap.set(b.id, existingMatch.id);
      continue;
    }

    if (existingBudgetKeys.has(key)) continue;

    try {
      const created = await deps.budgets.create({
        id: b.id,
        categoryId: mappedCategoryId,
        amountLimit: b.amountLimit,
        year: b.year,
        month: b.month,
        scope: b.scope,
        ownerUserId: b.ownerUserId ?? null,
        hasRollover: b.hasRollover,
        isOverride: b.isOverride,
        overrideReason: b.overrideReason ?? undefined,
      });
      budgetIdMap.set(b.id, created.id);
      existingBudgetKeys.add(key);
      result.budgetsImported++;
    } catch (err: any) {
      result.warnings.push(`Presupuesto ${b.month}/${b.year}: ${err?.message || 'no se pudo importar'}`);
    }
  }

  // 6. Reglas Recurrentes
  deps.onProgress?.('Importando recurrencias y reglas...', 0.85);
  const existingRecIds = new Set(currentRecs.map((r) => r.id));
  for (const r of payload.data.recurringRules) {
    if (existingRecIds.has(r.id)) continue;
    const mappedAccountId = accountIdMap.get(r.accountId);
    if (!mappedAccountId) continue;
    const mappedCategoryId = r.categoryId ? categoryIdMap.get(r.categoryId) ?? null : null;

    try {
      await deps.recurringRules.create({
        accountId: mappedAccountId,
        categoryId: mappedCategoryId,
        type: r.type,
        amount: r.amount,
        description: r.description ?? null,
        frequency: r.frequency,
        dayOfMonth: r.dayOfMonth ?? null,
        startDate: r.startDate,
        endDate: r.endDate ?? null,
      });
      existingRecIds.add(r.id);
      result.recurringRulesImported++;
    } catch (err: any) {
      result.warnings.push(`Recurrencia "${r.description || r.id}": ${err?.message || 'error'}`);
    }
  }

  // 7. Reglas de Autocategorización
  const existingPatterns = new Set(
    currentCatRules.map((cr) => `${cr.matchPattern.toLowerCase()}::${cr.categoryId}`)
  );
  for (const cr of payload.data.categorizationRules) {
    const mappedCategoryId = categoryIdMap.get(cr.categoryId);
    if (!mappedCategoryId) continue;
    const key = `${cr.matchPattern.toLowerCase()}::${mappedCategoryId}`;
    if (existingPatterns.has(key)) continue;

    try {
      await deps.categorizationRules.create({
        matchPattern: cr.matchPattern,
        categoryId: mappedCategoryId,
        priority: cr.priority,
        isAiGenerated: cr.isAiGenerated,
      });
      existingPatterns.add(key);
      result.categorizationRulesImported++;
    } catch (err: any) {
      result.warnings.push(`Regla "${cr.matchPattern}": ${err?.message || 'error'}`);
    }
  }

  // 8. Metas de Ahorro
  const goalIdMap = new Map<string, string>();
  const existingGoalIds = new Set(currentGoals.map((g) => g.id));
  const existingGoalNames = new Set(currentGoals.map((g) => g.name.trim().toLowerCase()));
  for (const g of payload.data.savingsGoals) {
    if (existingGoalIds.has(g.id) || existingGoalNames.has(g.name.trim().toLowerCase())) {
      const existing = currentGoals.find(
        (cg) => cg.id === g.id || cg.name.trim().toLowerCase() === g.name.trim().toLowerCase()
      );
      if (existing) goalIdMap.set(g.id, existing.id);
      continue;
    }

    try {
      const created = await deps.savingsGoals.create({
        name: g.name,
        targetAmount: g.targetAmount,
        currentAmount: g.currentAmount,
        targetDate: g.targetDate,
      });
      goalIdMap.set(g.id, created.id);
      result.savingsGoalsImported++;
    } catch (err: any) {
      result.warnings.push(`Meta "${g.name}": ${err?.message || 'error'}`);
    }
  }

  // 9. Hábitos Atómicos y Configuración Conductual
  deps.onProgress?.('Restaurando hábitos y preferencias...', 0.95);
  const habitsState = deps.habitsStore.getState();
  const existingHabitIds = new Set((habitsState.habits || []).map((h) => h.id));
  const existingLogIds = new Set((habitsState.habitLogs || []).map((l) => l.id));

  for (const h of payload.data.atomicHabits?.habits || []) {
    if (existingHabitIds.has(h.id) && mode === 'merge') continue;
    const mappedCategoryId = categoryIdMap.get(h.categoryId) ?? h.categoryId;
    const mappedBudgetId = budgetIdMap.get(h.budgetId) ?? h.budgetId;
    const mappedAccountId = h.defaultAccountId
      ? accountIdMap.get(h.defaultAccountId) ?? h.defaultAccountId
      : undefined;

    habitsState.addHabit({
      ...h,
      categoryId: mappedCategoryId,
      budgetId: mappedBudgetId,
      defaultAccountId: mappedAccountId,
    });
    existingHabitIds.add(h.id);
    result.habitsImported++;
  }

  for (const log of payload.data.atomicHabits?.habitLogs || []) {
    if (existingLogIds.has(log.id) && mode === 'merge') continue;
    habitsState.recordHabitLog({
      ...log,
      transactionId: log.transactionId ? txIdMap.get(log.transactionId) ?? log.transactionId : undefined,
    });
    existingLogIds.add(log.id);
  }

  if (payload.data.habitSettings) {
    const rawSettings = { ...payload.data.habitSettings } as Partial<HabitSettings>;
    if (rawSettings.targetSavingsGoalId) {
      rawSettings.targetSavingsGoalId =
        goalIdMap.get(rawSettings.targetSavingsGoalId) ?? rawSettings.targetSavingsGoalId;
    }
    deps.habitSettingsStore.getState().updateSettings(rawSettings);
  }

  deps.onProgress?.('¡Importación completada!', 1);
  return result;
}

/**
 * Helper para crear las dependencias reales de la app en tiempo de ejecución.
 */
export function createAppBackupDependencies(
  onProgress?: (step: string, progress: number) => void
): BackupRepositories {
  const { HybridAccountRepository } = require('@/src/data/repositories/HybridAccountRepository');
  const { HybridCategoryRepository } = require('@/src/data/repositories/HybridCategoryRepository');
  const { HybridTagRepository } = require('@/src/data/repositories/HybridTagRepository');
  const { HybridTransactionRepository } = require('@/src/data/repositories/HybridTransactionRepository');
  const { HybridBudgetRepository } = require('@/src/data/repositories/HybridBudgetRepository');
  const { HybridRecurringRuleRepository } = require('@/src/data/repositories/HybridRecurringRuleRepository');
  const { HybridCategorizationRuleRepository } = require('@/src/data/repositories/HybridCategorizationRuleRepository');
  const { SupabaseSavingsGoalRepository } = require('@/src/data/repositories/SupabaseSavingsGoalRepository');
  const { useAtomicHabitsStore } = require('@/src/infrastructure/state/atomicHabitsStore');
  const { useHabitSettingsStore } = require('@/src/infrastructure/state/habitSettingsStore');
  const { useAuthStore } = require('@/src/infrastructure/auth/authStore');
  const { LocalDatabase } = require('@/src/data/local/LocalDatabase');

  const authState = useAuthStore.getState();

  return {
    accounts: new HybridAccountRepository(),
    categories: new HybridCategoryRepository(),
    tags: new HybridTagRepository(),
    transactions: new HybridTransactionRepository(),
    budgets: new HybridBudgetRepository(),
    recurringRules: new HybridRecurringRuleRepository(),
    categorizationRules: new HybridCategorizationRuleRepository(),
    savingsGoals: new SupabaseSavingsGoalRepository(),
    habitsStore: useAtomicHabitsStore,
    habitSettingsStore: useHabitSettingsStore,
    userMeta: {
      id: authState.userProfile?.id,
      displayName: authState.userProfile?.displayName,
      email: authState.userProfile?.email,
      familyGroupId: authState.familyGroup?.id || authState.userProfile?.familyGroupId,
      familyGroupName: authState.familyGroup?.name,
    },
    clearLocalBeforeReplace:
      Platform.OS !== 'web'
        ? async () => {
            await LocalDatabase.clearAll();
          }
        : undefined,
    onProgress,
  };
}
