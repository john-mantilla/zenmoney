/**
 * ZenMoney — Esquema de Respaldo Completo de Usuario (Export / Import)
 *
 * Define la estructura versionada `zenmoney-backup` v1 validada con Zod
 * para exportar e importar de forma íntegra toda la información financiera
 * y conductual del usuario.
 */

import { z } from 'zod';

export const BACKUP_FORMAT_ID = 'zenmoney-backup' as const;
export const BACKUP_SCHEMA_VERSION = 1 as const;

const BackupUserMetaSchema = z.object({
  id: z.string().optional(),
  displayName: z.string().optional(),
  email: z.string().optional(),
  familyGroupId: z.string().optional(),
  familyGroupName: z.string().optional(),
});

const BackupAccountSchema = z.object({
  id: z.string(),
  familyGroupId: z.string().optional().default(''),
  ownerUserId: z.string().optional().default(''),
  name: z.string(),
  type: z.enum(['bank', 'cash', 'credit_card', 'loan', 'investment']),
  initialBalance: z.number(),
  currentBalance: z.number().optional().nullable(),
  currency: z.string().default('COP'),
  isActive: z.boolean().default(true),
  createdAt: z.string(),
  closingDay: z.number().nullable().optional(),
  paymentDay: z.number().nullable().optional(),
  isPrivate: z.boolean().optional(),
  color: z.string().optional().nullable(),
  icon: z.string().optional().nullable(),
});

const BackupCategorySchema = z.object({
  id: z.string(),
  familyGroupId: z.string().nullable().optional(),
  name: z.string(),
  icon: z.string().default('tag'),
  color: z.string().default('#808080'),
  parentCategoryId: z.string().nullable().optional().default(null),
  budgetRole: z.enum(['needs', 'wants', 'savings', 'charity', 'income', 'ignore']).optional().default('needs'),
  isSystem: z.boolean().default(false),
  isPrivate: z.boolean().default(false),
  createdAt: z.string(),
});

const BackupTagSchema = z.object({
  id: z.string(),
  familyGroupId: z.string().optional().default(''),
  name: z.string(),
  color: z.string().default('#808080'),
  createdAt: z.string(),
});

const BackupTransactionSchema = z.object({
  id: z.string(),
  familyGroupId: z.string().optional().default(''),
  accountId: z.string(),
  categoryId: z.string().nullable().optional().default(null),
  createdByUserId: z.string().optional().default(''),
  type: z.enum(['income', 'expense', 'transfer']),
  amount: z.number(),
  currency: z.string().default('COP'),
  description: z.string().nullable().optional().default(null),
  merchantName: z.string().nullable().optional().default(null),
  transactionDate: z.string(),
  transferToAccountId: z.string().nullable().optional().default(null),
  isRecurringInstance: z.boolean().optional().default(false),
  recurringRuleId: z.string().nullable().optional().default(null),
  status: z.enum(['confirmed', 'pending', 'archived']).default('confirmed'),
  inputMethod: z.enum(['manual', 'voice', 'nlq', 'email', 'photo']).default('manual'),
  aiMetadata: z.any().nullable().optional().default(null),
  isPrivate: z.boolean().optional().default(false),
  tags: z.array(BackupTagSchema).optional().default([]),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
});

const BackupBudgetSchema = z.object({
  id: z.string(),
  familyGroupId: z.string().optional().default(''),
  categoryId: z.string(),
  amountLimit: z.number(),
  year: z.number(),
  month: z.number(),
  scope: z.enum(['family', 'individual']).default('family'),
  ownerUserId: z.string().nullable().optional().default(null),
  hasRollover: z.boolean().optional(),
  isOverride: z.boolean().optional(),
  overrideReason: z.string().optional().nullable(),
  createdAt: z.string(),
});

const BackupRecurringRuleSchema = z.object({
  id: z.string(),
  familyGroupId: z.string().optional().default(''),
  accountId: z.string(),
  categoryId: z.string().nullable().optional().default(null),
  type: z.enum(['income', 'expense']),
  amount: z.number(),
  description: z.string().nullable().optional().default(null),
  frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly', 'yearly']),
  dayOfMonth: z.number().nullable().optional().default(null),
  startDate: z.string(),
  endDate: z.string().nullable().optional().default(null),
  isActive: z.boolean().default(true),
  createdAt: z.string(),
});

const BackupCategorizationRuleSchema = z.object({
  id: z.string(),
  familyGroupId: z.string().optional().default(''),
  matchPattern: z.string(),
  categoryId: z.string(),
  priority: z.number().default(0),
  isAiGenerated: z.boolean().default(false),
  createdAt: z.string(),
});

const BackupSavingsGoalSchema = z.object({
  id: z.string(),
  familyGroupId: z.string().optional().default(''),
  ownerUserId: z.string().optional().default(''),
  name: z.string(),
  targetAmount: z.number(),
  currentAmount: z.number().default(0),
  targetDate: z.string(),
  status: z.enum(['active', 'completed', 'cancelled']).default('active'),
  createdAt: z.string(),
});

const BackupAtomicHabitSchema = z.object({
  id: z.string(),
  budgetId: z.string(),
  categoryId: z.string(),
  title: z.string(),
  type: z.enum(['cap_per_occasion', 'no_spend_day', 'max_frequency_weekly', 'daily_allowance']),
  ruleConfig: z.record(z.string(), z.any()).default({}),
  suggestedActionAmount: z.number().optional(),
  defaultAccountId: z.string().optional(),
  merchantName: z.string().nullable().optional(),
  timeOfDayCue: z.enum(['morning', 'afternoon', 'evening']).optional(),
  cueHour: z.number().optional(),
  isEnabled: z.boolean().default(true),
  createdAt: z.string(),
});

const BackupHabitLogSchema = z.object({
  id: z.string(),
  habitId: z.string(),
  date: z.string(),
  status: z.enum(['completed', 'skipped', 'overspent']),
  amountSpent: z.number().optional(),
  transactionId: z.string().optional(),
  createdAt: z.string(),
});

export const UserBackupSchema = z.object({
  format: z.literal(BACKUP_FORMAT_ID),
  version: z.number().int().min(1).max(1),
  exportedAt: z.string(),
  appVersion: z.string().optional(),
  user: BackupUserMetaSchema.optional(),
  data: z.object({
    accounts: z.array(BackupAccountSchema).default([]),
    categories: z.array(BackupCategorySchema).default([]),
    tags: z.array(BackupTagSchema).default([]),
    transactions: z.array(BackupTransactionSchema).default([]),
    budgets: z.array(BackupBudgetSchema).default([]),
    recurringRules: z.array(BackupRecurringRuleSchema).default([]),
    categorizationRules: z.array(BackupCategorizationRuleSchema).default([]),
    savingsGoals: z.array(BackupSavingsGoalSchema).default([]),
    atomicHabits: z
      .object({
        habits: z.array(BackupAtomicHabitSchema).default([]),
        habitLogs: z.array(BackupHabitLogSchema).default([]),
      })
      .optional()
      .default({ habits: [], habitLogs: [] }),
    habitSettings: z.record(z.string(), z.any()).optional(),
  }),
});

export type UserBackupPayload = z.infer<typeof UserBackupSchema>;

export interface BackupSummary {
  exportedAt: string;
  userName: string;
  familyGroupName: string;
  counts: {
    accounts: number;
    categories: number;
    tags: number;
    transactions: number;
    budgets: number;
    recurringRules: number;
    categorizationRules: number;
    savingsGoals: number;
    habits: number;
  };
}

export type ImportMode = 'merge' | 'replace';

export interface ImportResult {
  accountsImported: number;
  categoriesImported: number;
  tagsImported: number;
  transactionsImported: number;
  transactionsSkipped: number;
  budgetsImported: number;
  recurringRulesImported: number;
  categorizationRulesImported: number;
  savingsGoalsImported: number;
  habitsImported: number;
  warnings: string[];
}

/**
 * Parsea y valida un string JSON de respaldo ZenMoney.
 * Lanza un error descriptivo en español si el archivo no es válido.
 */
export function parseAndValidateBackup(rawJson: string): UserBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('El archivo seleccionado no contiene un JSON válido.');
  }

  const result = UserBackupSchema.safeParse(parsed);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const path = firstIssue?.path?.join('.') || 'raíz';
    throw new Error(
      `El archivo no corresponde a un respaldo válido de ZenMoney (${path}: ${firstIssue?.message || 'formato inválido'}).`
    );
  }

  return result.data;
}

/**
 * Extrae un resumen cuantitativo del respaldo para previsualización en UI.
 */
export function summarizeBackup(payload: UserBackupPayload): BackupSummary {
  return {
    exportedAt: payload.exportedAt,
    userName: payload.user?.displayName || 'Usuario ZenMoney',
    familyGroupName: payload.user?.familyGroupName || 'Grupo Familiar',
    counts: {
      accounts: payload.data.accounts.length,
      categories: payload.data.categories.length,
      tags: payload.data.tags.length,
      transactions: payload.data.transactions.length,
      budgets: payload.data.budgets.length,
      recurringRules: payload.data.recurringRules.length,
      categorizationRules: payload.data.categorizationRules.length,
      savingsGoals: payload.data.savingsGoals.length,
      habits: payload.data.atomicHabits?.habits?.length ?? 0,
    },
  };
}
