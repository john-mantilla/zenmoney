import { describe, it, expect, vi } from 'vitest';
import {
  buildUserBackupPayload,
  buildExcelWorkbookBytes,
  importUserBackupPayload,
  BackupRepositories,
} from '../services/UserDataBackupService';
import {
  BACKUP_FORMAT_ID,
  BACKUP_SCHEMA_VERSION,
  parseAndValidateBackup,
  summarizeBackup,
} from '@domain/schemas/UserBackupSchema';
import { Account } from '@domain/entities/Account';
import { Category } from '@domain/entities/Category';
import { Tag } from '@domain/entities/Tag';
import { Transaction } from '@domain/entities/Transaction';
import { Budget } from '@domain/entities/Budget';
import { RecurringRule } from '@domain/entities/RecurringRule';
import { CategorizationRule } from '@domain/entities/CategorizationRule';
import { SavingsGoal } from '@domain/entities/SavingsGoal';
import { AtomicHabit, HabitLog, HabitSettings } from '@domain/entities/AtomicHabit';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

function createInMemoryRepos(options?: {
  regenerateIdsOnCreate?: boolean;
  seed?: {
    accounts?: Account[];
    categories?: Category[];
    tags?: Tag[];
    transactions?: Transaction[];
    budgets?: Budget[];
    recurringRules?: RecurringRule[];
    categorizationRules?: CategorizationRule[];
    savingsGoals?: SavingsGoal[];
    habits?: AtomicHabit[];
    habitLogs?: HabitLog[];
  };
}): {
  deps: BackupRepositories;
  state: {
    accounts: Account[];
    categories: Category[];
    tags: Tag[];
    transactions: Transaction[];
    budgets: Budget[];
    recurringRules: RecurringRule[];
    categorizationRules: CategorizationRule[];
    savingsGoals: SavingsGoal[];
    habits: AtomicHabit[];
    habitLogs: HabitLog[];
    settings: HabitSettings;
  };
} {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-new-${seq++}`;
  const regen = options?.regenerateIdsOnCreate ?? false;

  const state = {
    accounts: [...(options?.seed?.accounts ?? [])],
    categories: [...(options?.seed?.categories ?? [])],
    tags: [...(options?.seed?.tags ?? [])],
    transactions: [...(options?.seed?.transactions ?? [])],
    budgets: [...(options?.seed?.budgets ?? [])],
    recurringRules: [...(options?.seed?.recurringRules ?? [])],
    categorizationRules: [...(options?.seed?.categorizationRules ?? [])],
    savingsGoals: [...(options?.seed?.savingsGoals ?? [])],
    habits: [...(options?.seed?.habits ?? [])],
    habitLogs: [...(options?.seed?.habitLogs ?? [])],
    settings: {
      isGloballyEnabled: true,
      notificationsEnabled: true,
      weekendWeightEnabled: true,
      weekendWeightRatio: 1.5,
      microSweepEnabled: false,
      targetSavingsGoalId: null,
      categoryOverrides: {},
    } as HabitSettings,
  };

  const deps: BackupRepositories = {
    accounts: {
      getAll: async () => [...state.accounts],
      create: async (input) => {
        const created: Account = {
          id: regen ? nextId('acc') : input.id || nextId('acc'),
          familyGroupId: 'fam-1',
          ownerUserId: 'usr-1',
          name: input.name,
          type: input.type,
          initialBalance: input.initialBalance,
          currentBalance: input.initialBalance,
          currency: input.currency || 'COP',
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          closingDay: input.closingDay ?? null,
          paymentDay: input.paymentDay ?? null,
          isPrivate: input.isPrivate ?? false,
          color: input.color,
          icon: input.icon,
        };
        state.accounts.push(created);
        return created;
      },
      delete: async (id) => {
        state.accounts = state.accounts.filter((a) => a.id !== id);
      },
    },
    categories: {
      getAll: async () => [...state.categories],
      create: async (input) => {
        const created: Category = {
          id: regen ? nextId('cat') : input.id || nextId('cat'),
          familyGroupId: 'fam-1',
          name: input.name,
          icon: input.icon,
          color: input.color,
          parentCategoryId: input.parentCategoryId ?? null,
          budgetRole: input.budgetRole ?? 'needs',
          isSystem: false,
          isPrivate: input.isPrivate ?? false,
          createdAt: '2026-01-01T00:00:00.000Z',
        };
        state.categories.push(created);
        return created;
      },
      delete: async (id) => {
        state.categories = state.categories.filter((c) => c.id !== id);
      },
    },
    tags: {
      getAll: async () => [...state.tags],
      create: async (input) => {
        const created: Tag = {
          id: regen ? nextId('tag') : input.id || nextId('tag'),
          familyGroupId: 'fam-1',
          name: input.name,
          color: input.color || '#808080',
          createdAt: '2026-01-01T00:00:00.000Z',
        };
        state.tags.push(created);
        return created;
      },
      delete: async (id) => {
        state.tags = state.tags.filter((t) => t.id !== id);
      },
    },
    transactions: {
      getAll: async () => [...state.transactions],
      create: async (input) => {
        const created: Transaction = {
          id: regen ? nextId('tx') : input.id || nextId('tx'),
          familyGroupId: 'fam-1',
          accountId: input.accountId,
          categoryId: input.categoryId ?? null,
          createdByUserId: 'usr-1',
          type: input.type,
          amount: input.amount,
          currency: input.currency || 'COP',
          description: input.description ?? null,
          merchantName: input.merchantName ?? null,
          transactionDate: input.transactionDate || '2026-01-01',
          transferToAccountId: input.transferToAccountId ?? null,
          isRecurringInstance: false,
          recurringRuleId: null,
          status: input.status || 'confirmed',
          inputMethod: input.inputMethod || 'manual',
          aiMetadata: input.aiMetadata ?? null,
          isPrivate: input.isPrivate ?? false,
          tags: (input.tags || [])
            .map((tid) => state.tags.find((t) => t.id === tid))
            .filter((t): t is Tag => Boolean(t)),
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          syncedAt: null,
        };
        state.transactions.push(created);
        return created;
      },
      delete: async (id) => {
        state.transactions = state.transactions.filter((t) => t.id !== id);
      },
    },
    budgets: {
      getAll: async () => [...state.budgets],
      create: async (input) => {
        const created: Budget = {
          id: regen ? nextId('bud') : input.id || nextId('bud'),
          familyGroupId: 'fam-1',
          categoryId: input.categoryId,
          amountLimit: input.amountLimit,
          year: input.year,
          month: input.month,
          scope: input.scope ?? 'family',
          ownerUserId: input.ownerUserId ?? null,
          hasRollover: input.hasRollover,
          isOverride: input.isOverride,
          overrideReason: input.overrideReason,
          createdAt: '2026-01-01T00:00:00.000Z',
        };
        state.budgets.push(created);
        return created;
      },
      delete: async (id) => {
        state.budgets = state.budgets.filter((b) => b.id !== id);
      },
    },
    recurringRules: {
      getAll: async () => [...state.recurringRules],
      create: async (input) => {
        const created: RecurringRule = {
          id: nextId('rec'),
          familyGroupId: 'fam-1',
          accountId: input.accountId,
          categoryId: input.categoryId ?? null,
          type: input.type,
          amount: input.amount,
          description: input.description ?? null,
          frequency: input.frequency,
          dayOfMonth: input.dayOfMonth ?? null,
          startDate: input.startDate,
          endDate: input.endDate ?? null,
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        };
        state.recurringRules.push(created);
        return created;
      },
      delete: async (id) => {
        state.recurringRules = state.recurringRules.filter((r) => r.id !== id);
      },
    },
    categorizationRules: {
      getAll: async () => [...state.categorizationRules],
      create: async (input) => {
        const created: CategorizationRule = {
          id: nextId('rule'),
          familyGroupId: 'fam-1',
          matchPattern: input.matchPattern,
          categoryId: input.categoryId,
          priority: input.priority ?? 0,
          isAiGenerated: input.isAiGenerated ?? false,
          createdAt: '2026-01-01T00:00:00.000Z',
        };
        state.categorizationRules.push(created);
        return created;
      },
    },
    savingsGoals: {
      getAll: async () => [...state.savingsGoals],
      create: async (input) => {
        const created: SavingsGoal = {
          id: nextId('goal'),
          familyGroupId: 'fam-1',
          ownerUserId: 'usr-1',
          name: input.name,
          targetAmount: input.targetAmount,
          currentAmount: input.currentAmount ?? 0,
          targetDate: input.targetDate,
          status: 'active',
          createdAt: '2026-01-01T00:00:00.000Z',
        };
        state.savingsGoals.push(created);
        return created;
      },
      delete: async (id) => {
        state.savingsGoals = state.savingsGoals.filter((g) => g.id !== id);
      },
    },
    habitsStore: {
      getState: () => ({
        habits: state.habits,
        habitLogs: state.habitLogs,
        addHabit: (h) => state.habits.push(h),
        recordHabitLog: (l) => state.habitLogs.push(l),
      }),
    },
    habitSettingsStore: {
      getState: () => ({
        settings: state.settings,
        updateSettings: (partial) => {
          state.settings = { ...state.settings, ...partial };
        },
      }),
    },
    userMeta: {
      id: 'usr-1',
      displayName: 'Ana María',
      email: 'ana@zenmoney.app',
      familyGroupId: 'fam-1',
      familyGroupName: 'Familia Prueba',
    },
  };

  return { deps, state };
}

describe('UserDataBackupService & UserBackupSchema', () => {
  const sampleSeed = {
    accounts: [
      {
        id: 'acc-1',
        familyGroupId: 'fam-1',
        ownerUserId: 'usr-1',
        name: 'Bancolombia',
        type: 'bank' as const,
        initialBalance: 1500000,
        currentBalance: 1450000,
        currency: 'COP',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'acc-2',
        familyGroupId: 'fam-1',
        ownerUserId: 'usr-1',
        name: 'Efectivo',
        type: 'cash' as const,
        initialBalance: 200000,
        currentBalance: 200000,
        currency: 'COP',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    categories: [
      {
        id: 'cat-parent',
        familyGroupId: 'fam-1',
        name: 'Alimentación',
        icon: 'food',
        color: '#27AE60',
        parentCategoryId: null,
        budgetRole: 'needs' as const,
        isSystem: false,
        isPrivate: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'cat-child',
        familyGroupId: 'fam-1',
        name: 'Supermercado',
        icon: 'cart',
        color: '#27AE60',
        parentCategoryId: 'cat-parent',
        budgetRole: 'needs' as const,
        isSystem: false,
        isPrivate: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    tags: [
      {
        id: 'tag-1',
        familyGroupId: 'fam-1',
        name: 'Mensual',
        color: '#3B82F6',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        familyGroupId: 'fam-1',
        accountId: 'acc-1',
        categoryId: 'cat-child',
        createdByUserId: 'usr-1',
        type: 'expense' as const,
        amount: 50000,
        currency: 'COP',
        description: 'Mercado semanal',
        merchantName: 'Éxito',
        transactionDate: '2026-03-10',
        transferToAccountId: null,
        isRecurringInstance: false,
        recurringRuleId: null,
        status: 'confirmed' as const,
        inputMethod: 'manual' as const,
        aiMetadata: null,
        isPrivate: false,
        tags: [
          {
            id: 'tag-1',
            familyGroupId: 'fam-1',
            name: 'Mensual',
            color: '#3B82F6',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        createdAt: '2026-03-10T10:00:00.000Z',
        updatedAt: '2026-03-10T10:00:00.000Z',
        syncedAt: null,
      },
      {
        id: 'tx-2',
        familyGroupId: 'fam-1',
        accountId: 'acc-1',
        categoryId: null,
        createdByUserId: 'usr-1',
        type: 'transfer' as const,
        amount: 100000,
        currency: 'COP',
        description: 'Retiro cajero',
        merchantName: null,
        transactionDate: '2026-03-11',
        transferToAccountId: 'acc-2',
        isRecurringInstance: false,
        recurringRuleId: null,
        status: 'confirmed' as const,
        inputMethod: 'manual' as const,
        aiMetadata: null,
        isPrivate: false,
        tags: [],
        createdAt: '2026-03-11T10:00:00.000Z',
        updatedAt: '2026-03-11T10:00:00.000Z',
        syncedAt: null,
      },
    ],
    budgets: [
      {
        id: 'bud-1',
        familyGroupId: 'fam-1',
        categoryId: 'cat-parent',
        amountLimit: 800000,
        year: 2026,
        month: 3,
        scope: 'family' as const,
        ownerUserId: null,
        hasRollover: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    recurringRules: [
      {
        id: 'rec-1',
        familyGroupId: 'fam-1',
        accountId: 'acc-1',
        categoryId: 'cat-parent',
        type: 'expense' as const,
        amount: 120000,
        description: 'Internet',
        frequency: 'monthly' as const,
        dayOfMonth: 5,
        startDate: '2026-01-05',
        endDate: null,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    categorizationRules: [
      {
        id: 'rule-1',
        familyGroupId: 'fam-1',
        matchPattern: 'exito',
        categoryId: 'cat-child',
        priority: 1,
        isAiGenerated: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    savingsGoals: [
      {
        id: 'goal-1',
        familyGroupId: 'fam-1',
        ownerUserId: 'usr-1',
        name: 'Fondo Emergencia',
        targetAmount: 10000000,
        currentAmount: 2500000,
        targetDate: '2026-12-31',
        status: 'active' as const,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    habits: [
      {
        id: 'hab-1',
        budgetId: 'bud-1',
        categoryId: 'cat-parent',
        title: 'Cocinar en casa',
        type: 'cap_per_occasion' as const,
        ruleConfig: { maxCapPerOccasion: 35000 },
        defaultAccountId: 'acc-1',
        isEnabled: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    habitLogs: [
      {
        id: 'log-1',
        habitId: 'hab-1',
        date: '2026-03-10',
        status: 'completed' as const,
        amountSpent: 25000,
        transactionId: 'tx-1',
        createdAt: '2026-03-10T18:00:00.000Z',
      },
    ],
  };

  it('exporta toda la data del usuario en formato zenmoney-backup v1 válido y genera Excel', async () => {
    const { deps } = createInMemoryRepos({ seed: sampleSeed });

    const payload = await buildUserBackupPayload(deps);
    const json = JSON.stringify(payload);
    const validated = parseAndValidateBackup(json);
    const summary = summarizeBackup(validated);

    expect(validated.format).toBe(BACKUP_FORMAT_ID);
    expect(validated.version).toBe(BACKUP_SCHEMA_VERSION);
    expect(summary.counts).toEqual({
      accounts: 2,
      categories: 2,
      tags: 1,
      transactions: 2,
      budgets: 1,
      recurringRules: 1,
      categorizationRules: 1,
      savingsGoals: 1,
      habits: 1,
    });

    const excelBytes = buildExcelWorkbookBytes(validated);
    expect(excelBytes).toBeInstanceOf(Uint8Array);
    expect(excelBytes.length).toBeGreaterThan(100);
  });

  it('rechaza archivos JSON corruptos o con formato ajeno a ZenMoney', () => {
    expect(() => parseAndValidateBackup('{invalido')).toThrow(/JSON válido/i);
    expect(() => parseAndValidateBackup(JSON.stringify({ format: 'otro', version: 1, data: {} }))).toThrow(
      /respaldo válido de ZenMoney/i
    );
  });

  it('importa en un destino vacío remapeando llaves foráneas aunque el repositorio genere nuevos IDs', async () => {
    const source = createInMemoryRepos({ seed: sampleSeed });
    const payload = await buildUserBackupPayload(source.deps);

    const target = createInMemoryRepos({ regenerateIdsOnCreate: true });
    const result = await importUserBackupPayload(payload, target.deps, 'merge');

    expect(result.warnings).toEqual([]);
    expect(result.accountsImported).toBe(2);
    expect(result.categoriesImported).toBe(2);
    expect(result.tagsImported).toBe(1);
    expect(result.transactionsImported).toBe(2);
    expect(result.budgetsImported).toBe(1);
    expect(result.recurringRulesImported).toBe(1);
    expect(result.categorizationRulesImported).toBe(1);
    expect(result.savingsGoalsImported).toBe(1);
    expect(result.habitsImported).toBe(1);

    // Verificar integridad referencial tras remapeo de IDs
    const importedChildCat = target.state.categories.find((c) => c.name === 'Supermercado')!;
    const importedParentCat = target.state.categories.find((c) => c.name === 'Alimentación')!;
    expect(importedChildCat.parentCategoryId).toBe(importedParentCat.id);

    const importedExpense = target.state.transactions.find((t) => t.type === 'expense')!;
    expect(importedExpense.categoryId).toBe(importedChildCat.id);
    expect(importedExpense.tags?.[0]?.name).toBe('Mensual');

    const importedTransfer = target.state.transactions.find((t) => t.type === 'transfer')!;
    const targetAccIds = new Set(target.state.accounts.map((a) => a.id));
    expect(targetAccIds.has(importedTransfer.accountId)).toBe(true);
    expect(targetAccIds.has(importedTransfer.transferToAccountId!)).toBe(true);
  });

  it('es idempotente en modo merge cuando se re-importa el mismo respaldo', async () => {
    const { deps, state } = createInMemoryRepos({ seed: sampleSeed });
    const payload = await buildUserBackupPayload(deps);

    const result = await importUserBackupPayload(payload, deps, 'merge');

    expect(result.accountsImported).toBe(0);
    expect(result.categoriesImported).toBe(0);
    expect(result.transactionsImported).toBe(0);
    expect(result.transactionsSkipped).toBe(2);
    expect(state.transactions).toHaveLength(2);
    expect(state.accounts).toHaveLength(2);
  });

  it('soporta modo replace limpiando los datos previos antes de restaurar', async () => {
    const source = createInMemoryRepos({ seed: sampleSeed });
    const payload = await buildUserBackupPayload(source.deps);

    const target = createInMemoryRepos({
      seed: {
        accounts: [
          {
            id: 'old-acc',
            familyGroupId: 'fam-1',
            ownerUserId: 'usr-1',
            name: 'Cuenta Vieja',
            type: 'cash',
            initialBalance: 100,
            currency: 'COP',
            isActive: true,
            createdAt: '2025-01-01T00:00:00.000Z',
          },
        ],
      },
    });

    const result = await importUserBackupPayload(payload, target.deps, 'replace');

    expect(result.accountsImported).toBe(2);
    expect(target.state.accounts.some((a) => a.name === 'Cuenta Vieja')).toBe(false);
    expect(target.state.accounts).toHaveLength(2);
    expect(target.state.transactions).toHaveLength(2);
  });
});
