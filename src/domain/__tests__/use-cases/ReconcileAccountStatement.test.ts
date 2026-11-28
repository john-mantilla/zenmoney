import { describe, it, expect } from 'vitest';
import { ReconcileAccountStatement } from '@domain/usecases/ReconcileAccountStatement';
import { Account } from '@domain/entities/Account';
import { Transaction } from '@domain/entities/Transaction';
import { ParsedStatement } from '@domain/entities/Reconciliation';

const mockAccount: Account = {
  id: 'acc-1',
  familyGroupId: 'fg-1',
  ownerUserId: 'user-1',
  name: 'Alimentación',
  type: 'bank',
  initialBalance: 500000,
  currentBalance: 2500000,
  currency: 'COP',
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
};

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? 'tx-1',
    familyGroupId: 'fg-1',
    createdByUserId: 'user-1',
    accountId: 'acc-1',
    categoryId: 'cat-1',
    type: 'expense',
    amount: 10000,
    currency: 'COP',
    description: 'Compra',
    merchantName: null,
    transactionDate: '2026-11-25',
    transferToAccountId: null,
    inputMethod: 'manual',
    status: 'confirmed',
    aiMetadata: null,
    isRecurringInstance: false,
    recurringRuleId: null,
    isPrivate: false,
    createdAt: '2026-11-25T10:00:00Z',
    updatedAt: '2026-11-25T10:00:00Z',
    syncedAt: null,
    ...overrides,
  };
}

describe('ReconcileAccountStatement', () => {
  const useCase = new ReconcileAccountStatement();

  it('concilia transacciones exactas y aproximadas dentro de la tolerancia de $5.000', () => {
    const statement: ParsedStatement = {
      rows: [
        {
          rowIndex: 2,
          date: '2026-11-28',
          description: 'OXXO CHICAMOCHA',
          type: 'expense',
          amount: 6250,
          taxAmount: 25,
        },
        {
          rowIndex: 3,
          date: '2026-11-26',
          description: 'ABONO EN LINEA',
          type: 'income',
          amount: 2200000,
        },
        {
          rowIndex: 4,
          date: '2026-11-25',
          description: 'CAFETERIA',
          type: 'expense',
          amount: 1280,
        },
      ],
      metadata: {
        fileName: 'extracto.csv',
        reportedBalance: 2558233.53,
        ignoredRowsCount: 0,
      },
    };

    const transactions: Transaction[] = [
      makeTx({ id: 't1', transactionDate: '2026-11-28', amount: 6250, type: 'expense' }),
      makeTx({ id: 't2', transactionDate: '2026-11-26', amount: 2200000, type: 'income' }),
      // Registrado como $1.300 en vez de $1.280 (diferencia $20 <= $5.000)
      makeTx({ id: 't3', transactionDate: '2026-11-25', amount: 1300, type: 'expense' }),
    ];

    const result = useCase.execute(mockAccount, statement, transactions);

    expect(result.exactMatches).toHaveLength(2);
    expect(result.approximateMatches).toHaveLength(1);
    expect(result.approximateMatches[0].amountDiff).toBe(20);
    expect(result.approximateMatches[0].signedDiff).toBe(20);
    expect(result.missingInZenMoney).toHaveLength(0);
    expect(result.firstDivergenceDate).toBeNull();
    expect(result.totalFeesAndTaxes).toBe(25);
  });

  it('detecta el primer día de desfase y movimientos fuera de la tolerancia de $5.000', () => {
    const statement: ParsedStatement = {
      rows: [
        {
          rowIndex: 2,
          date: '2026-11-22',
          description: 'SUPERMERCADO MAS POR MENOS',
          type: 'expense',
          amount: 22650,
        },
        {
          rowIndex: 3,
          date: '2026-11-22',
          description: 'TIENDA D1 GIRON',
          type: 'expense',
          amount: 85990,
        },
        {
          rowIndex: 4,
          date: '2026-11-25',
          description: 'DOMIORIENTE',
          type: 'expense',
          amount: 49800,
        },
      ],
      metadata: {
        fileName: 'extracto.csv',
        ignoredRowsCount: 0,
      },
    };

    const transactions: Transaction[] = [
      // $22.650 sí está registrado el 22/11
      makeTx({ id: 't1', transactionDate: '2026-11-22', amount: 22650 }),
      // $49.800 está registrado como $53.000 (diferencia $3.200 <= $5.000)
      makeTx({ id: 't2', transactionDate: '2026-11-25', amount: 53000 }),
      // Falta $85.990 del 2026-11-22
    ];

    const result = useCase.execute(mockAccount, statement, transactions);

    expect(result.exactMatches).toHaveLength(1);
    expect(result.approximateMatches).toHaveLength(1);
    expect(result.missingInZenMoney).toHaveLength(1);
    expect(result.missingInZenMoney[0].statementRow.amount).toBe(85990);
    expect(result.firstDivergenceDate).toBe('2026-11-22');
  });

  it('no empareja transacciones si la diferencia supera la tolerancia de $5.000', () => {
    const statement: ParsedStatement = {
      rows: [
        {
          rowIndex: 2,
          date: '2026-11-25',
          description: 'COMPRA',
          type: 'expense',
          amount: 20000,
        },
      ],
      metadata: { fileName: 'extracto.csv', ignoredRowsCount: 0 },
    };

    const transactions: Transaction[] = [
      // Diferencia de $5.001 > $5.000
      makeTx({ id: 't1', transactionDate: '2026-11-25', amount: 25001 }),
    ];

    const result = useCase.execute(mockAccount, statement, transactions);

    expect(result.approximateMatches).toHaveLength(0);
    expect(result.missingInZenMoney).toHaveLength(1);
    expect(result.firstDivergenceDate).toBe('2026-11-25');
  });
});
