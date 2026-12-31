/**
 * ZenMoney — Exportar e Importar Datos del Usuario
 *
 * Permite generar un respaldo completo (.json lossless o .xlsx tabular)
 * y restaurar/combinar respaldos previos con previsualización y validación Zod.
 */

import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Platform, TouchableOpacity } from 'react-native';
import { Appbar, Button, Divider, ProgressBar, Surface, Text } from 'react-native-paper';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useAppTheme } from '@/src/presentation/theme';
import { AppAlert } from '@/src/presentation/services/AppAlert';
import { hapticLight, hapticSuccess, hapticError } from '@/src/infrastructure/utils/haptics';
import { queryClient } from '@/src/infrastructure/state/queryClient';
import { SyncService } from '@/src/infrastructure/services/SyncService';
import {
  BackupSummary,
  ImportMode,
  UserBackupPayload,
  parseAndValidateBackup,
  summarizeBackup,
} from '@/src/domain/schemas/UserBackupSchema';
import {
  buildExcelWorkbookBytes,
  buildUserBackupPayload,
  createAppBackupDependencies,
  importUserBackupPayload,
} from '@/src/infrastructure/services/UserDataBackupService';
import {
  pickJsonBackupFile,
  saveBinaryExcelFile,
  saveTextBackupFile,
} from '@/src/infrastructure/services/BackupFileIO';

function formatBackupDate(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return iso;
  return date.toLocaleString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildFileTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function DataBackupScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [isBusy, setIsBusy] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [progressValue, setProgressValue] = useState(0);

  const [currentCounts, setCurrentCounts] = useState<{
    accounts: number;
    transactions: number;
    categories: number;
    budgets: number;
  } | null>(null);

  // Estado de previsualización de archivo seleccionado para importar
  const [pendingFileName, setPendingFileName] = useState<string | null>(null);
  const [pendingPayload, setPendingPayload] = useState<UserBackupPayload | null>(null);
  const [pendingSummary, setPendingSummary] = useState<BackupSummary | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>('merge');

  const loadCurrentOverview = useCallback(async () => {
    try {
      const deps = createAppBackupDependencies();
      const [accounts, transactions, categories, budgets] = await Promise.all([
        deps.accounts.getAll(true),
        deps.transactions.getAll(undefined, true),
        deps.categories.getAll(true, true),
        deps.budgets.getAll(true),
      ]);
      setCurrentCounts({
        accounts: accounts.length,
        transactions: transactions.length,
        categories: categories.length,
        budgets: budgets.length,
      });
    } catch (err) {
      console.error('[DataBackupScreen] Error cargando resumen:', err);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCurrentOverview();
    }, [loadCurrentOverview])
  );

  const handleExportJson = async () => {
    if (isBusy) return;
    await hapticLight();
    setIsBusy(true);
    setProgressLabel('Preparando respaldo completo...');
    setProgressValue(0.1);

    try {
      const deps = createAppBackupDependencies((step, p) => {
        setProgressLabel(step);
        setProgressValue(p);
      });
      const payload = await buildUserBackupPayload(deps);
      const json = JSON.stringify(payload, null, 2);
      const fileName = `zenmoney-respaldo-${buildFileTimestamp()}.json`;
      const resultMsg = await saveTextBackupFile(fileName, json);

      await hapticSuccess();
      AppAlert.alert('Respaldo Exportado', resultMsg);
    } catch (err: any) {
      await hapticError();
      AppAlert.alert(
        'Error al Exportar',
        err?.message || 'No se pudo generar el archivo de respaldo.'
      );
    } finally {
      setIsBusy(false);
      setProgressLabel('');
      setProgressValue(0);
    }
  };

  const handleExportExcel = async () => {
    if (isBusy) return;
    await hapticLight();
    setIsBusy(true);
    setProgressLabel('Generando libro Excel...');
    setProgressValue(0.2);

    try {
      const deps = createAppBackupDependencies((step, p) => {
        setProgressLabel(step);
        setProgressValue(p);
      });
      const payload = await buildUserBackupPayload(deps);
      const bytes = buildExcelWorkbookBytes(payload);
      const fileName = `zenmoney-datos-${buildFileTimestamp()}.xlsx`;
      const resultMsg = await saveBinaryExcelFile(fileName, bytes);

      await hapticSuccess();
      AppAlert.alert('Excel Exportado', resultMsg);
    } catch (err: any) {
      await hapticError();
      AppAlert.alert(
        'Error al Exportar Excel',
        err?.message || 'No se pudo generar el archivo Excel.'
      );
    } finally {
      setIsBusy(false);
      setProgressLabel('');
      setProgressValue(0);
    }
  };

  const handlePickImportFile = async () => {
    if (isBusy) return;
    await hapticLight();

    try {
      const picked = await pickJsonBackupFile();
      if (!picked) return;

      const validated = parseAndValidateBackup(picked.content);
      const summary = summarizeBackup(validated);

      setPendingFileName(picked.name);
      setPendingPayload(validated);
      setPendingSummary(summary);
      await hapticSuccess();
    } catch (err: any) {
      await hapticError();
      AppAlert.alert(
        'Archivo no válido',
        err?.message || 'No se pudo leer el archivo de respaldo seleccionado.'
      );
    }
  };

  const executeImport = async () => {
    if (!pendingPayload || isBusy) return;
    await hapticLight();
    setIsBusy(true);
    setProgressLabel('Iniciando importación...');
    setProgressValue(0.05);

    try {
      const deps = createAppBackupDependencies((step, p) => {
        setProgressLabel(step);
        setProgressValue(p);
      });

      const result = await importUserBackupPayload(pendingPayload, deps, importMode);

      await queryClient.invalidateQueries();
      if (Platform.OS !== 'web') {
        SyncService.syncPendingActions().catch(() => {});
      }

      await loadCurrentOverview();
      setPendingFileName(null);
      setPendingPayload(null);
      setPendingSummary(null);

      await hapticSuccess();

      const lines = [
        `• Cuentas: ${result.accountsImported}`,
        `• Categorías: ${result.categoriesImported}`,
        `• Etiquetas: ${result.tagsImported}`,
        `• Transacciones: ${result.transactionsImported}${
          result.transactionsSkipped > 0 ? ` (${result.transactionsSkipped} omitidas por existir)` : ''
        }`,
        `• Presupuestos: ${result.budgetsImported}`,
        `• Recurrencias: ${result.recurringRulesImported}`,
        `• Reglas de IA: ${result.categorizationRulesImported}`,
        `• Metas de ahorro: ${result.savingsGoalsImported}`,
        `• Hábitos atómicos: ${result.habitsImported}`,
      ];

      if (result.warnings.length > 0) {
        lines.push('', `Avisos (${result.warnings.length}): ${result.warnings[0]}`);
      }

      AppAlert.alert('Importación Completada', lines.join('\n'));
    } catch (err: any) {
      await hapticError();
      AppAlert.alert(
        'Error al Importar',
        err?.message || 'Ocurrió un error inesperado durante la importación.'
      );
    } finally {
      setIsBusy(false);
      setProgressLabel('');
      setProgressValue(0);
    }
  };

  const handleConfirmImport = () => {
    if (importMode === 'replace') {
      AppAlert.alert(
        '¿Reemplazar datos actuales?',
        'Esta acción eliminará tus registros actuales antes de restaurar el respaldo seleccionado. ¿Deseas continuar?',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Sí, reemplazar', style: 'destructive', onPress: executeImport },
        ]
      );
      return;
    }
    executeImport();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header style={{ backgroundColor: theme.colors.surface }} elevated>
        <Appbar.BackAction onPress={() => router.back()} />
        <Appbar.Content
          title="Exportar e Importar Datos"
          titleStyle={{ fontWeight: '700', fontSize: 18 }}
        />
      </Appbar.Header>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 24, 36) },
        ]}
      >
        {/* ─── RESUMEN ACTUAL ─────────────────────────────────────────────── */}
        <Animated.View entering={FadeInDown.duration(200)}>
          <Surface
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.outline + '25',
              },
              theme.shadows.md,
            ]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconBadge, { backgroundColor: theme.colors.primary + '18' }]}>
                <MaterialCommunityIcons
                  name="database-check-outline"
                  size={22}
                  color={theme.colors.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[theme.typography.h3, { color: theme.colors.onSurface }]}>
                  Tu Información Actual
                </Text>
                <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary }]}>
                  Resumen de registros listos para respaldar
                </Text>
              </View>
            </View>

            <View style={styles.metricsGrid}>
              <MetricBox
                label="Cuentas"
                value={currentCounts ? String(currentCounts.accounts) : '—'}
                color={theme.colors.primary}
                theme={theme}
              />
              <MetricBox
                label="Movimientos"
                value={currentCounts ? String(currentCounts.transactions) : '—'}
                color={theme.customColors.transfer}
                theme={theme}
              />
              <MetricBox
                label="Categorías"
                value={currentCounts ? String(currentCounts.categories) : '—'}
                color={theme.customColors.income}
                theme={theme}
              />
              <MetricBox
                label="Presupuestos"
                value={currentCounts ? String(currentCounts.budgets) : '—'}
                color={theme.customColors.accent}
                theme={theme}
              />
            </View>
          </Surface>
        </Animated.View>

        {/* ─── BARRA DE PROGRESO ACTIVA ───────────────────────────────────── */}
        {isBusy && (
          <Surface
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.primary + '40',
              },
            ]}
          >
            <Text
              style={[
                theme.typography.bodySmall,
                { color: theme.colors.onSurface, fontWeight: '600', marginBottom: 8 },
              ]}
            >
              {progressLabel || 'Procesando...'}
            </Text>
            <ProgressBar
              progress={progressValue}
              color={theme.colors.primary}
              style={{ height: 6, borderRadius: 4 }}
            />
          </Surface>
        )}

        {/* ─── SECCIÓN: EXPORTAR ──────────────────────────────────────────── */}
        <Animated.View entering={FadeInDown.delay(60).duration(200)}>
          <Surface
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.outline + '25',
              },
              theme.shadows.md,
            ]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconBadge, { backgroundColor: '#05966918' }]}>
                <MaterialCommunityIcons name="export-variant" size={22} color="#059669" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[theme.typography.h3, { color: theme.colors.onSurface }]}>
                  Exportar Respaldo
                </Text>
                <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary }]}>
                  Incluye cuentas, movimientos, presupuestos, metas, reglas y hábitos
                </Text>
              </View>
            </View>

            <Button
              mode="contained"
              icon="code-json"
              onPress={handleExportJson}
              disabled={isBusy}
              contentStyle={styles.buttonContent}
              style={[styles.primaryButton, { backgroundColor: theme.colors.primary }]}
              labelStyle={{ fontWeight: '700' }}
            >
              Exportar Respaldo Completo (.json)
            </Button>

            <Button
              mode="outlined"
              icon="microsoft-excel"
              onPress={handleExportExcel}
              disabled={isBusy}
              contentStyle={styles.buttonContent}
              style={[styles.secondaryButton, { borderColor: theme.colors.outline + '50' }]}
              textColor={theme.colors.onSurface}
            >
              Exportar Reporte a Excel (.xlsx)
            </Button>
          </Surface>
        </Animated.View>

        {/* ─── SECCIÓN: IMPORTAR ──────────────────────────────────────────── */}
        <Animated.View entering={FadeInDown.delay(120).duration(200)}>
          <Surface
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.outline + '25',
              },
              theme.shadows.md,
            ]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconBadge, { backgroundColor: '#3B82F618' }]}>
                <MaterialCommunityIcons name="import" size={22} color="#3B82F6" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[theme.typography.h3, { color: theme.colors.onSurface }]}>
                  Importar Respaldo
                </Text>
                <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary }]}>
                  Restaura un archivo .json generado por ZenMoney
                </Text>
              </View>
            </View>

            <Button
              mode="outlined"
              icon="file-upload-outline"
              onPress={handlePickImportFile}
              disabled={isBusy}
              contentStyle={styles.buttonContent}
              style={[styles.secondaryButton, { borderColor: theme.colors.primary }]}
              textColor={theme.colors.primary}
            >
              {pendingFileName ? `Cambiar archivo (${pendingFileName})` : 'Seleccionar Archivo (.json)'}
            </Button>

            {pendingSummary && (
              <View
                style={[
                  styles.previewBox,
                  {
                    backgroundColor: theme.colors.surfaceVariant,
                    borderColor: theme.colors.outline + '30',
                  },
                ]}
              >
                <Text
                  style={[
                    theme.typography.body,
                    { fontWeight: '700', color: theme.colors.onSurface, marginBottom: 4 },
                  ]}
                >
                  Resumen del Respaldo
                </Text>
                <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                  Exportado: {formatBackupDate(pendingSummary.exportedAt)}
                </Text>
                <Text
                  style={[
                    theme.typography.caption,
                    { color: theme.customColors.textSecondary, marginBottom: 10 },
                  ]}
                >
                  Usuario: {pendingSummary.userName} • {pendingSummary.familyGroupName}
                </Text>

                <Divider style={{ marginBottom: 10, backgroundColor: theme.colors.outline + '20' }} />

                <Text style={[theme.typography.bodySmall, { color: theme.colors.onSurface, lineHeight: 20 }]}>
                  {`${pendingSummary.counts.accounts} cuentas • ${pendingSummary.counts.transactions} movimientos • ${pendingSummary.counts.categories} categorías • ${pendingSummary.counts.budgets} presupuestos • ${pendingSummary.counts.recurringRules} recurrencias • ${pendingSummary.counts.savingsGoals} metas • ${pendingSummary.counts.habits} hábitos`}
                </Text>

                {/* Selector de modo */}
                <Text
                  style={[
                    theme.typography.caption,
                    {
                      color: theme.customColors.textSecondary,
                      fontWeight: '700',
                      marginTop: 14,
                      marginBottom: 8,
                    },
                  ]}
                >
                  MODO DE IMPORTACIÓN
                </Text>

                <View style={styles.modeRow}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setImportMode('merge')}
                    style={[
                      styles.modeOption,
                      {
                        borderColor:
                          importMode === 'merge' ? theme.colors.primary : theme.colors.outline + '35',
                        backgroundColor:
                          importMode === 'merge' ? theme.colors.primary + '14' : theme.colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.bodySmall,
                        {
                          fontWeight: '700',
                          color: importMode === 'merge' ? theme.colors.primary : theme.colors.onSurface,
                        },
                      ]}
                    >
                      Combinar
                    </Text>
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                      Sin borrar lo actual
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setImportMode('replace')}
                    style={[
                      styles.modeOption,
                      {
                        borderColor:
                          importMode === 'replace' ? theme.colors.error : theme.colors.outline + '35',
                        backgroundColor:
                          importMode === 'replace' ? theme.colors.error + '12' : theme.colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.bodySmall,
                        {
                          fontWeight: '700',
                          color: importMode === 'replace' ? theme.colors.error : theme.colors.onSurface,
                        },
                      ]}
                    >
                      Reemplazar
                    </Text>
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                      Sobrescribe datos
                    </Text>
                  </TouchableOpacity>
                </View>

                <Button
                  mode="contained"
                  icon="check-circle-outline"
                  onPress={handleConfirmImport}
                  disabled={isBusy}
                  contentStyle={styles.buttonContent}
                  style={[
                    styles.primaryButton,
                    {
                      marginTop: 14,
                      backgroundColor:
                        importMode === 'replace' ? theme.colors.error : theme.colors.primary,
                    },
                  ]}
                  labelStyle={{ fontWeight: '700' }}
                >
                  Confirmar e Importar
                </Button>
              </View>
            )}
          </Surface>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function MetricBox({
  label,
  value,
  color,
  theme,
}: {
  label: string;
  value: string;
  color: string;
  theme: ReturnType<typeof useAppTheme>;
}) {
  return (
    <View
      style={[
        styles.metricBox,
        {
          backgroundColor: theme.colors.surfaceVariant,
          borderColor: theme.colors.outline + '20',
        },
      ]}
    >
      <Text style={[theme.typography.amount, { color, fontSize: 20 }]}>{value}</Text>
      <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 780 : '100%',
    alignSelf: 'center',
    gap: 16,
  },
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricBox: {
    flex: 1,
    minWidth: 130,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  buttonContent: {
    minHeight: 48,
  },
  primaryButton: {
    borderRadius: 12,
    marginBottom: 10,
  },
  secondaryButton: {
    borderRadius: 12,
  },
  previewBox: {
    marginTop: 14,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modeOption: {
    flex: 1,
    minHeight: 52,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
});
