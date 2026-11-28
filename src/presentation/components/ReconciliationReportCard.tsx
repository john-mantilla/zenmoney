/**
 * ZenMoney — Tarjeta de Conciliación de Extracto (Human-in-the-Loop)
 *
 * Muestra el diagnóstico de conciliación entre un extracto CSV/Excel y una cuenta
 * de ZenMoney, resaltando el primer día de desfase, coincidencias dentro de la
 * tolerancia ($5.000 por defecto) y transacciones faltantes registrables con un toque.
 */

import React, { useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Card, Text, Button, Divider } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as Haptics from 'expo-haptics';
import { useAppTheme } from '@/src/presentation/theme';
import {
  ReconciliationMatch,
  ReconciliationResult,
  StatementRow,
} from '@/src/domain/entities/Reconciliation';

interface ReconciliationReportCardProps {
  result: ReconciliationResult;
  onRegisterMissing: (row: StatementRow) => Promise<void>;
  onRegisterAllMissing: (rows: StatementRow[]) => Promise<void>;
  onAdjustApproximate: (match: ReconciliationMatch) => Promise<void>;
}

function formatCOP(value: number): string {
  return `$ ${Math.round(value).toLocaleString('es-CO')}`;
}

export const ReconciliationReportCard: React.FC<ReconciliationReportCardProps> = ({
  result,
  onRegisterMissing,
  onRegisterAllMissing,
  onAdjustApproximate,
}) => {
  const theme = useAppTheme();
  const [registeredIndices, setRegisteredIndices] = useState<number[]>([]);
  const [dismissedIndices, setDismissedIndices] = useState<number[]>([]);
  const [adjustedTxIds, setAdjustedTxIds] = useState<string[]>([]);
  const [showApprox, setShowApprox] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const pendingMissing = result.missingInZenMoney.filter(
    m =>
      !registeredIndices.includes(m.statementRow.rowIndex) &&
      !dismissedIndices.includes(m.statementRow.rowIndex)
  );

  const isAllClear = pendingMissing.length === 0;

  const handleRegisterOne = async (row: StatementRow) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setBusyKey(`reg-${row.rowIndex}`);
    try {
      await onRegisterMissing(row);
      setRegisteredIndices(prev => [...prev, row.rowIndex]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } finally {
      setBusyKey(null);
    }
  };

  const handleDismissOne = (rowIndex: number) => {
    Haptics.selectionAsync().catch(() => {});
    setDismissedIndices(prev => [...prev, rowIndex]);
  };

  const handleRegisterAll = async () => {
    if (pendingMissing.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setBusyKey('reg-all');
    try {
      const rowsToCreate = pendingMissing.map(m => m.statementRow);
      await onRegisterAllMissing(rowsToCreate);
      setRegisteredIndices(prev => [...prev, ...rowsToCreate.map(r => r.rowIndex)]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdjust = async (match: ReconciliationMatch) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setBusyKey(`adj-${match.transaction.id}`);
    try {
      await onAdjustApproximate(match);
      setAdjustedTxIds(prev => [...prev, match.transaction.id]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Card
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: isAllClear
            ? theme.customColors.income + '50'
            : theme.customColors.accent + '60',
        },
      ]}
    >
      <Card.Content style={styles.content}>
        {/* Encabezado */}
        <View style={styles.headerRow}>
          <View style={styles.headerTitleWrap}>
            <MaterialCommunityIcons
              name={isAllClear ? 'check-decagram' : 'file-compare'}
              size={22}
              color={isAllClear ? theme.customColors.income : theme.customColors.accent}
            />
            <View style={{ flex: 1 }}>
              <Text style={[theme.typography.h3, { fontSize: 15, color: theme.colors.onSurface }]}>
                Conciliación · {result.accountName}
              </Text>
              {result.periodStart && result.periodEnd && (
                <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                  Periodo {result.periodStart} al {result.periodEnd} · Tolerancia {formatCOP(result.amountToleranceUsed)}
                </Text>
              )}
            </View>
          </View>
        </View>

        {/* Bloque de Saldos y Día de Desfase */}
        <View
          style={[
            styles.summaryBox,
            { backgroundColor: theme.colors.surfaceVariant + '70', borderColor: theme.colors.outline },
          ]}
        >
          <View style={styles.metricRow}>
            <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary }]}>
              Saldo en ZenMoney
            </Text>
            <Text style={[theme.typography.amountSmall, { color: theme.colors.onSurface }]}>
              {formatCOP(result.zenMoneyBalance)}
            </Text>
          </View>

          {result.reportedBalance !== null && (
            <>
              <View style={styles.metricRow}>
                <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary }]}>
                  Saldo en Extracto
                </Text>
                <Text style={[theme.typography.amountSmall, { color: theme.colors.primary }]}>
                  {formatCOP(result.reportedBalance)}
                </Text>
              </View>
              {result.balanceDiff !== null && Math.abs(result.balanceDiff) > 0 && (
                <View style={styles.metricRow}>
                  <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary }]}>
                    Diferencia de saldo
                  </Text>
                  <Text
                    style={[
                      theme.typography.amountSmall,
                      {
                        color:
                          result.balanceDiff > 0
                            ? theme.customColors.income
                            : theme.customColors.expense,
                      },
                    ]}
                  >
                    {result.balanceDiff > 0 ? '+' : ''}
                    {formatCOP(result.balanceDiff)}
                  </Text>
                </View>
              )}
            </>
          )}

          {result.firstDivergenceDate && (
            <View style={[styles.metricRow, { marginTop: 4 }]}>
              <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary }]}>
                Primer día sin registrar
              </Text>
              <View
                style={[
                  styles.datePill,
                  { backgroundColor: theme.customColors.accent + '20' },
                ]}
              >
                <Text
                  style={[
                    theme.typography.caption,
                    { fontWeight: '700', color: theme.customColors.accent },
                  ]}
                >
                  {result.firstDivergenceDate}
                </Text>
              </View>
            </View>
          )}

          {result.totalFeesAndTaxes > 0 && (
            <Text
              style={[
                theme.typography.caption,
                { color: theme.customColors.textSecondary, marginTop: 4 },
              ]}
            >
              Nota: El extracto incluye {formatCOP(result.totalFeesAndTaxes)} en comisiones/4x1.000.
            </Text>
          )}
        </View>

        {/* Contadores rápidos */}
        <View style={styles.statsRow}>
          <View style={[styles.statChip, { backgroundColor: theme.customColors.income + '18' }]}>
            <Text style={[theme.typography.caption, { color: theme.customColors.income, fontWeight: '700' }]}>
              {result.exactMatches.length} exactas
            </Text>
          </View>
          <View style={[styles.statChip, { backgroundColor: theme.colors.primary + '18' }]}>
            <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700' }]}>
              {result.approximateMatches.length} aprox. (≤{formatCOP(result.amountToleranceUsed)})
            </Text>
          </View>
          <View style={[styles.statChip, { backgroundColor: theme.customColors.expense + '18' }]}>
            <Text style={[theme.typography.caption, { color: theme.customColors.expense, fontWeight: '700' }]}>
              {pendingMissing.length} faltantes
            </Text>
          </View>
        </View>

        {/* Sección colapsable de Coincidencias Aproximadas */}
        {result.approximateMatches.length > 0 && (
          <View style={{ marginTop: 10 }}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setShowApprox(v => !v);
              }}
              style={styles.toggleRow}
            >
              <Text style={[theme.typography.bodySmall, { fontWeight: '700', color: theme.colors.primary }]}>
                {showApprox ? 'Ocultar' : 'Ver'} {result.approximateMatches.length} coincidencias con variación
              </Text>
              <MaterialCommunityIcons
                name={showApprox ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={theme.colors.primary}
              />
            </Pressable>

            {showApprox && (
              <View style={{ gap: 8, marginTop: 6 }}>
                {result.approximateMatches.map(match => {
                  const isAdjusted = adjustedTxIds.includes(match.transaction.id);
                  return (
                    <View
                      key={`${match.statementRow.rowIndex}-${match.transaction.id}`}
                      style={[
                        styles.itemBox,
                        { borderColor: theme.colors.outline, backgroundColor: theme.colors.background },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[theme.typography.bodySmall, { fontWeight: '600', color: theme.colors.onSurface }]}
                          numberOfLines={1}
                        >
                          {match.statementRow.description}
                        </Text>
                        <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                          {match.statementRow.date} · Banco: {formatCOP(match.statementRow.amount)} vs ZenMoney:{' '}
                          {formatCOP(match.transaction.amount)} (Δ {formatCOP(match.amountDiff)})
                        </Text>
                      </View>
                      {!isAdjusted ? (
                        <Button
                          mode="outlined"
                          compact
                          loading={busyKey === `adj-${match.transaction.id}`}
                          disabled={busyKey !== null}
                          onPress={() => handleAdjust(match)}
                          style={styles.compactBtn}
                          labelStyle={{ fontSize: 11, fontWeight: '700' }}
                        >
                          Ajustar
                        </Button>
                      ) : (
                        <Text style={[theme.typography.caption, { color: theme.customColors.income, fontWeight: '700' }]}>
                          Ajustado
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* Lista de Transacciones Faltantes */}
        {pendingMissing.length > 0 ? (
          <View style={{ marginTop: 12 }}>
            <Divider style={{ marginBottom: 10 }} />
            <Text style={[theme.typography.bodySmall, { fontWeight: '700', color: theme.colors.onSurface, marginBottom: 8 }]}>
              Movimientos del extracto no encontrados en ZenMoney:
            </Text>

            <View style={{ gap: 8 }}>
              {pendingMissing.map(({ statementRow: row }) => {
                const isIncome = row.type === 'income';
                return (
                  <View
                    key={row.rowIndex}
                    style={[
                      styles.itemBox,
                      { borderColor: theme.colors.outline, backgroundColor: theme.colors.background },
                    ]}
                  >
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text
                        style={[theme.typography.bodySmall, { fontWeight: '700', color: theme.colors.onSurface }]}
                        numberOfLines={1}
                      >
                        {row.description}
                      </Text>
                      <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                        {row.date} {row.time ? `· ${row.time}` : ''}
                      </Text>
                      <Text
                        style={[
                          theme.typography.amountSmall,
                          {
                            marginTop: 2,
                            color: isIncome ? theme.customColors.income : theme.customColors.expense,
                          },
                        ]}
                      >
                        {isIncome ? '+' : '-'}
                        {formatCOP(row.amount)}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Button
                        mode="contained"
                        compact
                        loading={busyKey === `reg-${row.rowIndex}`}
                        disabled={busyKey !== null}
                        onPress={() => handleRegisterOne(row)}
                        style={[styles.compactBtn, { backgroundColor: theme.colors.primary }]}
                        labelStyle={{ fontSize: 11, fontWeight: '700' }}
                      >
                        Registrar
                      </Button>
                      <Pressable
                        onPress={() => handleDismissOne(row.rowIndex)}
                        hitSlop={8}
                        style={styles.dismissBtn}
                        accessibilityLabel="Omitir transacción"
                      >
                        <MaterialCommunityIcons
                          name="close"
                          size={18}
                          color={theme.customColors.textSecondary}
                        />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>

            {pendingMissing.length > 1 && (
              <Button
                mode="contained"
                icon="check-all"
                loading={busyKey === 'reg-all'}
                disabled={busyKey !== null}
                onPress={handleRegisterAll}
                style={{ marginTop: 12, borderRadius: 12, backgroundColor: theme.colors.primary }}
                contentStyle={{ minHeight: 44 }}
                labelStyle={{ fontWeight: '700', fontSize: 13 }}
              >
                Registrar todas ({pendingMissing.length})
              </Button>
            )}
          </View>
        ) : (
          <View style={[styles.allClearBox, { backgroundColor: theme.customColors.income + '12' }]}>
            <MaterialCommunityIcons
              name="check-circle"
              size={18}
              color={theme.customColors.income}
            />
            <Text style={[theme.typography.bodySmall, { color: theme.customColors.income, fontWeight: '700' }]}>
              ¡Cuenta conciliada! No quedan movimientos pendientes por registrar.
            </Text>
          </View>
        )}
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginTop: 10,
    borderRadius: 16,
    borderWidth: 1,
    width: '100%',
  },
  content: {
    padding: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  summaryBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  datePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  statChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingVertical: 4,
  },
  itemBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  compactBtn: {
    borderRadius: 10,
    minHeight: 36,
    justifyContent: 'center',
  },
  dismissBtn: {
    width: 36,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allClearBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    marginTop: 12,
  },
});
