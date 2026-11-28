/**
 * ZenMoney — Entidades para Conciliación de Extractos Bancarios
 */

import { Transaction, TransactionType } from './Transaction';

export interface StatementRow {
  /** Índice único de fila en el archivo original (1-based) */
  rowIndex: number;
  /** Fecha normalizada YYYY-MM-DD */
  date: string;
  /** Hora opcional tal como aparece en el extracto (ej. "11:24 AM") */
  time?: string;
  /** Comercio o descripción limpia */
  description: string;
  /** Tipo de movimiento inferido del extracto */
  type: Extract<TransactionType, 'income' | 'expense'>;
  /** Monto principal positivo de la transacción */
  amount: number;
  /** Comisión bancaria asociada (si el extracto la desglosa) */
  feeAmount?: number;
  /** Impuesto asociado, ej. 4x1.000 (si el extracto lo desglosa) */
  taxAmount?: number;
  /** Estado reportado por el banco (ej. "APROBADA", "RECHAZADA") */
  rawStatus?: string;
  /** Categoría o bolsillo original del extracto */
  rawCategory?: string;
}

export interface StatementMetadata {
  fileName: string;
  issuer?: string;
  cardName?: string;
  cardNumberMasked?: string;
  reportedBalance?: number | null;
  periodStart?: string;
  periodEnd?: string;
  ignoredRowsCount: number;
}

export interface ParsedStatement {
  rows: StatementRow[];
  metadata: StatementMetadata;
}

export interface ReconciliationOptions {
  /** Tolerancia máxima de diferencia en monto (default: 5000) */
  amountTolerance?: number;
  /** Ventana máxima en días para compensación bancaria (default: 2) */
  dateWindowDays?: number;
}

export interface ReconciliationMatch {
  statementRow: StatementRow;
  transaction: Transaction;
  matchType: 'exact' | 'approximate';
  /** Diferencia absoluta |statementRow.amount - transaction.amount| */
  amountDiff: number;
  /** Diferencia con signo: transaction.amount - statementRow.amount */
  signedDiff: number;
  /** Días de diferencia entre fecha del extracto y fecha en ZenMoney */
  daysDiff: number;
}

export interface MissingTransactionCandidate {
  statementRow: StatementRow;
  /** Razón legible para el usuario */
  reason: string;
}

export interface ReconciliationResult {
  accountId: string;
  accountName: string;
  zenMoneyBalance: number;
  reportedBalance: number | null;
  balanceDiff: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  /** Primera fecha (YYYY-MM-DD) donde aparece al menos una transacción faltante */
  firstDivergenceDate: string | null;
  exactMatches: ReconciliationMatch[];
  approximateMatches: ReconciliationMatch[];
  missingInZenMoney: MissingTransactionCandidate[];
  unmatchedInZenMoney: Transaction[];
  totalFeesAndTaxes: number;
  amountToleranceUsed: number;
}
