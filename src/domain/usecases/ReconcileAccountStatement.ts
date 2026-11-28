/**
 * ZenMoney — Caso de Uso: ReconcileAccountStatement
 *
 * Concilia las filas normalizadas de un extracto bancario o de tarjeta
 * contra las transacciones registradas en ZenMoney para una cuenta dada.
 *
 * Estrategia en dos pasadas por día/ventana:
 * 1. Pasada Exacta: empareja primero movimientos del mismo tipo con monto idéntico.
 * 2. Pasada con Tolerancia (hasta `amountTolerance`, default $5.000): empareja
 *    movimientos del mismo tipo cuya diferencia absoluta esté dentro de la tolerancia,
 *    eligiendo la pareja más cercana en monto y fecha.
 *
 * Además detecta el primer día cronológico de desfase (cuando aparece el primer
 * movimiento faltante en ZenMoney) y totaliza comisiones/impuestos (ej. 4x1.000).
 */

import { Account } from '../entities/Account';
import { Transaction } from '../entities/Transaction';
import {
  MissingTransactionCandidate,
  ParsedStatement,
  ReconciliationMatch,
  ReconciliationOptions,
  ReconciliationResult,
  StatementRow,
} from '../entities/Reconciliation';

const DEFAULT_AMOUNT_TOLERANCE = 5000;
const DEFAULT_DATE_WINDOW_DAYS = 2;

function parseDateMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function diffInDays(dateA: string, dateB: string): number {
  const msPerDay = 86_400_000;
  return Math.round(Math.abs(parseDateMs(dateA) - parseDateMs(dateB)) / msPerDay);
}

function isCompatibleType(rowType: StatementRow['type'], tx: Transaction): boolean {
  if (tx.type === rowType) return true;
  // Una transferencia en ZenMoney puede reflejarse como abono o cargo en el extracto
  if (tx.type === 'transfer') return true;
  return false;
}

export class ReconcileAccountStatement {
  execute(
    account: Account,
    statement: ParsedStatement,
    accountTransactions: Transaction[],
    options: ReconciliationOptions = {}
  ): ReconciliationResult {
    const amountTolerance = options.amountTolerance ?? DEFAULT_AMOUNT_TOLERANCE;
    const dateWindowDays = options.dateWindowDays ?? DEFAULT_DATE_WINDOW_DAYS;

    const zenMoneyBalance = Number(account.currentBalance ?? account.initialBalance ?? 0);
    const reportedBalance = statement.metadata.reportedBalance ?? null;
    const balanceDiff =
      reportedBalance !== null ? Number((reportedBalance - zenMoneyBalance).toFixed(2)) : null;

    // Solo considerar transacciones activas (confirmadas o pendientes) de la cuenta
    const eligibleTransactions = accountTransactions.filter(
      tx => tx.status !== 'archived'
    );

    const sortedRows = [...statement.rows].sort((a, b) => a.date.localeCompare(b.date));
    const periodStart =
      statement.metadata.periodStart ?? (sortedRows.length > 0 ? sortedRows[0].date : null);
    const periodEnd =
      statement.metadata.periodEnd ??
      (sortedRows.length > 0 ? sortedRows[sortedRows.length - 1].date : null);

    // Filtrar transacciones de ZenMoney dentro del rango del extracto (± ventana)
    const scopedTransactions = eligibleTransactions.filter(tx => {
      if (!periodStart || !periodEnd) return true;
      const startMs = parseDateMs(periodStart) - dateWindowDays * 86_400_000;
      const endMs = parseDateMs(periodEnd) + dateWindowDays * 86_400_000;
      const txMs = parseDateMs(tx.transactionDate);
      return txMs >= startMs && txMs <= endMs;
    });

    const usedRowIndices = new Set<number>();
    const usedTxIds = new Set<string>();
    const exactMatches: ReconciliationMatch[] = [];
    const approximateMatches: ReconciliationMatch[] = [];

    // Pasada 1: Emparejamiento exacto (monto idéntico o monto + comisión/impuesto exacto)
    // Priorizando menor distancia en días (0 días primero).
    for (let maxDayDiff = 0; maxDayDiff <= dateWindowDays; maxDayDiff++) {
      for (const row of sortedRows) {
        if (usedRowIndices.has(row.rowIndex)) continue;

        const rowTotalWithCharges = Number(
          (row.amount + (row.feeAmount || 0) + (row.taxAmount || 0)).toFixed(2)
        );

        const candidate = scopedTransactions.find(tx => {
          if (usedTxIds.has(tx.id)) return false;
          if (!isCompatibleType(row.type, tx)) return false;
          if (diffInDays(row.date, tx.transactionDate) !== maxDayDiff) return false;
          return (
            Math.abs(tx.amount - row.amount) < 0.01 ||
            Math.abs(tx.amount - rowTotalWithCharges) < 0.01
          );
        });

        if (candidate) {
          usedRowIndices.add(row.rowIndex);
          usedTxIds.add(candidate.id);
          const signedDiff = Number((candidate.amount - row.amount).toFixed(2));
          exactMatches.push({
            statementRow: row,
            transaction: candidate,
            matchType: 'exact',
            amountDiff: Math.abs(signedDiff),
            signedDiff,
            daysDiff: maxDayDiff,
          });
        }
      }
    }

    // Pasada 2: Emparejamiento aproximado dentro de `amountTolerance` (default $5.000)
    // Prioriza mismo día (0 días) y menor diferencia de monto.
    for (const row of sortedRows) {
      if (usedRowIndices.has(row.rowIndex)) continue;

      const candidates = scopedTransactions
        .filter(tx => {
          if (usedTxIds.has(tx.id)) return false;
          if (!isCompatibleType(row.type, tx)) return false;
          if (diffInDays(row.date, tx.transactionDate) > dateWindowDays) return false;
          return Math.abs(tx.amount - row.amount) <= amountTolerance;
        })
        .map(tx => ({
          tx,
          daysDiff: diffInDays(row.date, tx.transactionDate),
          amountDiff: Math.abs(Number((tx.amount - row.amount).toFixed(2))),
        }))
        .sort((a, b) => {
          // Preferir mismo día primero, luego menor diferencia de monto
          if (a.daysDiff !== b.daysDiff) return a.daysDiff - b.daysDiff;
          return a.amountDiff - b.amountDiff;
        });

      if (candidates.length > 0) {
        const best = candidates[0];
        usedRowIndices.add(row.rowIndex);
        usedTxIds.add(best.tx.id);
        const signedDiff = Number((best.tx.amount - row.amount).toFixed(2));
        approximateMatches.push({
          statementRow: row,
          transaction: best.tx,
          matchType: 'approximate',
          amountDiff: best.amountDiff,
          signedDiff,
          daysDiff: best.daysDiff,
        });
      }
    }

    const missingInZenMoney: MissingTransactionCandidate[] = sortedRows
      .filter(row => !usedRowIndices.has(row.rowIndex))
      .map(row => ({
        statementRow: row,
        reason: `No se encontró un ${row.type === 'income' ? 'ingreso' : 'gasto'} similar (±$${amountTolerance.toLocaleString('es-CO')}) alrededor del ${row.date}.`,
      }));

    const unmatchedInZenMoney = scopedTransactions
      .filter(tx => !usedTxIds.has(tx.id))
      .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

    const firstDivergenceDate =
      missingInZenMoney.length > 0 ? missingInZenMoney[0].statementRow.date : null;

    const totalFeesAndTaxes = Number(
      sortedRows
        .reduce((sum, r) => sum + (r.feeAmount || 0) + (r.taxAmount || 0), 0)
        .toFixed(2)
    );

    return {
      accountId: account.id,
      accountName: account.name,
      zenMoneyBalance,
      reportedBalance,
      balanceDiff,
      periodStart,
      periodEnd,
      firstDivergenceDate,
      exactMatches,
      approximateMatches,
      missingInZenMoney,
      unmatchedInZenMoney,
      totalFeesAndTaxes,
      amountToleranceUsed: amountTolerance,
    };
  }
}
