/**
 * ZenMoney — AnnualReviewSection
 *
 * Vista de Cierre de Vigencia y Resumen Anual integrada en Análisis Visual.
 * Presenta balance anual, top categorías, cumplimiento presupuestal,
 * lecciones aprendidas determinísticas y reflexión opcional con IA.
 */

import React, { useMemo, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Surface, Text, Button, ActivityIndicator, Divider, Dialog, Portal, TextInput } from 'react-native-paper';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';

import { useAppTheme } from '@/src/presentation/theme';
import { AppAlert } from '@/src/presentation/services/AppAlert';
import { Money } from '@/src/domain/value-objects/Money';

const formatMoney = (amount: number, currency = 'COP') =>
  Money.from(amount, currency).format('es-CO');
import { hapticLight, hapticSuccess, hapticError } from '@/src/infrastructure/utils/haptics';
import {
  AnnualLesson,
  AnnualReviewReport,
  GenerateAnnualReviewUseCase,
} from '@/src/domain/usecases/GenerateAnnualReviewUseCase';
import { Transaction } from '@/src/domain/entities/Transaction';
import { Category } from '@/src/domain/entities/Category';
import { Budget } from '@/src/domain/entities/Budget';
import { RecurringRule } from '@/src/domain/entities/RecurringRule';
import { GeminiFlashProvider } from '@/src/infrastructure/ai/GeminiFlashProvider';
import { SupabaseSavingsGoalRepository } from '@/src/data/repositories/SupabaseSavingsGoalRepository';

interface AnnualReviewSectionProps {
  year: number;
  onChangeYear: (newYear: number) => void;
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  recurringRules?: RecurringRule[];
}

export const AnnualReviewSection: React.FC<AnnualReviewSectionProps> = ({
  year,
  onChangeYear,
  transactions,
  categories,
  budgets,
  recurringRules = [],
}) => {
  const theme = useAppTheme();
  const router = useRouter();
  const [aiInsight, setAiInsight] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [goalDialogVisible, setGoalDialogVisible] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalAmountText, setGoalAmountText] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);

  const report: AnnualReviewReport = useMemo(
    () =>
      GenerateAnnualReviewUseCase.execute({
        year,
        transactions,
        categories,
        budgets,
      }),
    [year, transactions, categories, budgets]
  );

  const readiness = useMemo(
    () =>
      GenerateAnnualReviewUseCase.summarizeYearStartReadiness({
        report,
        recurringRules,
      }),
    [report, recurringRules]
  );

  const handleOpenGoalDialog = async () => {
    await hapticLight();
    const suggestedAnnual = Math.max(100000, readiness.suggestedMonthlySavings * 12);
    setGoalName(`Meta de Ahorro ${year + 1}`);
    setGoalAmountText(String(suggestedAnnual));
    setGoalDialogVisible(true);
  };

  const handleCreateGoal = async () => {
    const parsedAmount = Number(goalAmountText.replace(/[^0-9.]/g, ''));
    if (!goalName.trim() || isNaN(parsedAmount) || parsedAmount <= 0) {
      AppAlert.alert('Datos incompletos', 'Ingresa un nombre y un monto objetivo válido.');
      return;
    }

    setSavingGoal(true);
    try {
      const repo = new SupabaseSavingsGoalRepository();
      await repo.create({
        name: goalName.trim(),
        targetAmount: parsedAmount,
        currentAmount: 0,
        targetDate: `${year + 1}-12-31`,
      });
      setGoalDialogVisible(false);
      await hapticSuccess();
      AppAlert.alert(
        'Meta Creada',
        `"${goalName.trim()}" por ${formatMoney(parsedAmount)} quedó registrada para ${year + 1}.`
      );
    } catch (err: any) {
      await hapticError();
      AppAlert.alert('No se pudo crear', err?.message || 'Verifica tu conexión e intenta de nuevo.');
    } finally {
      setSavingGoal(false);
    }
  };

  const handleYearStep = async (delta: number) => {
    await hapticLight();
    setAiInsight(null);
    setAiError(null);
    onChangeYear(year + delta);
  };

  const handleAskAiCoach = async () => {
    if (aiLoading) return;
    await hapticLight();
    setAiLoading(true);
    setAiError(null);

    try {
      const provider = new GeminiFlashProvider();
      const topCatsSummary = report.topCategories
        .map((c) => `${c.name}: ${formatMoney(c.amount)} (${c.percentage}%)`)
        .join(', ');

      const question = `Haz un cierre breve y empático de mi año financiero ${year} en máximo 4 viñetas cortas con lecciones prácticas para ${year + 1}. Datos: Ingresos ${formatMoney(report.totalIncome)}, Gastos ${formatMoney(report.totalExpense)}, Ahorro neto ${formatMoney(report.netSavings)} (${report.savingsRate}%), Top categorías: ${topCatsSummary || 'Sin gastos'}.`;

      const res = await provider.queryFinances(question, {
        totalBalance: report.netSavings,
        monthlyIncome: report.activeMonthsCount > 0 ? Math.round(report.totalIncome / report.activeMonthsCount) : 0,
        monthlyExpenses: report.monthlyAverageExpense,
        accounts: [],
        recentTransactions: [],
        budgets: [],
        categories,
        currentDate: new Date().toISOString().slice(0, 10),
        currency: 'COP',
      });

      setAiInsight(res.answer);
      await hapticSuccess();
    } catch {
      setAiError('No fue posible conectar con el Coach IA en este momento.');
    } finally {
      setAiLoading(false);
    }
  };

  const lessonColor = (type: AnnualLesson['type']) => {
    if (type === 'positive') return theme.customColors.income;
    if (type === 'warning') return theme.customColors.accent;
    return theme.customColors.transfer;
  };

  return (
    <View style={styles.container}>
      {/* ─── SELECTOR DE AÑO ────────────────────────────────────────────── */}
      <View style={styles.yearRow}>
        <TouchableOpacity
          onPress={() => handleYearStep(-1)}
          style={[styles.yearButton, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outline + '25' }]}
          accessibilityLabel="Año anterior"
        >
          <MaterialCommunityIcons name="chevron-left" size={22} color={theme.colors.onSurface} />
        </TouchableOpacity>

        <View style={styles.yearLabelWrap}>
          <Text style={[theme.typography.h2, { color: theme.colors.onSurface, fontWeight: '700' }]}>
            Cierre {year}
          </Text>
          <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
            {report.activeMonthsCount} {report.activeMonthsCount === 1 ? 'mes activo' : 'meses activos'} • {report.transactionCount} movimientos
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => handleYearStep(1)}
          style={[styles.yearButton, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outline + '25' }]}
          accessibilityLabel="Año siguiente"
        >
          <MaterialCommunityIcons name="chevron-right" size={22} color={theme.colors.onSurface} />
        </TouchableOpacity>
      </View>

      {/* ─── TARJETA HERO: BALANCE DEL AÑO ──────────────────────────────── */}
      <Animated.View entering={FadeInDown.duration(200)}>
        <LinearGradient
          colors={
            theme.dark
              ? ['#1B4332', '#0F291E']
              : [theme.colors.primary, theme.customColors.primaryLight]
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.heroCard, theme.shadows.md]}
        >
          <View style={styles.heroTopRow}>
            <Text style={[theme.typography.bodySmall, { color: '#FFFFFFCC', fontWeight: '600' }]}>
              Ahorro Neto {year}
            </Text>
            <View style={styles.ratePill}>
              <Text style={[theme.typography.caption, { color: '#FFFFFF', fontWeight: '700' }]}>
                Tasa: {report.savingsRate}%
              </Text>
            </View>
          </View>

          <Text style={[theme.typography.amountLarge, { color: '#FFFFFF', marginVertical: 6 }]}>
            {formatMoney(report.netSavings)}
          </Text>

          <View style={styles.heroSplitRow}>
            <View style={styles.heroSplitItem}>
              <Text style={[theme.typography.caption, { color: '#FFFFFFB3' }]}>Ingresos</Text>
              <Text style={[theme.typography.amountSmall, { color: '#FFFFFF' }]}>
                {formatMoney(report.totalIncome)}
              </Text>
            </View>
            <View style={styles.heroSplitItem}>
              <Text style={[theme.typography.caption, { color: '#FFFFFFB3' }]}>Gastos</Text>
              <Text style={[theme.typography.amountSmall, { color: '#FFFFFF' }]}>
                {formatMoney(report.totalExpense)}
              </Text>
            </View>
            <View style={styles.heroSplitItem}>
              <Text style={[theme.typography.caption, { color: '#FFFFFFB3' }]}>Prom. mensual</Text>
              <Text style={[theme.typography.amountSmall, { color: '#FFFFFF' }]}>
                {formatMoney(report.monthlyAverageExpense)}
              </Text>
            </View>
          </View>

          {(report.bestMonth || report.peakExpenseMonth) && (
            <View style={styles.highlightsRow}>
              {report.bestMonth && (
                <View style={styles.highlightChip}>
                  <MaterialCommunityIcons name="star-outline" size={14} color="#FFFFFF" />
                  <Text style={[theme.typography.caption, { color: '#FFFFFF', fontWeight: '600' }]}>
                    Mejor mes: {report.bestMonth.label} ({formatMoney(report.bestMonth.net)})
                  </Text>
                </View>
              )}
              {report.peakExpenseMonth && (
                <View style={styles.highlightChip}>
                  <MaterialCommunityIcons name="fire" size={14} color="#FFFFFF" />
                  <Text style={[theme.typography.caption, { color: '#FFFFFF', fontWeight: '600' }]}>
                    Pico gasto: {report.peakExpenseMonth.label} ({formatMoney(report.peakExpenseMonth.expense)})
                  </Text>
                </View>
              )}
            </View>
          )}
        </LinearGradient>
      </Animated.View>

      {/* ─── TOP CATEGORÍAS DEL AÑO ─────────────────────────────────────── */}
      {report.topCategories.length > 0 && (
        <Animated.View entering={FadeInDown.delay(60).duration(200)}>
          <Surface
            style={[
              styles.card,
              { backgroundColor: theme.colors.surface, borderColor: theme.colors.outline + '25' },
              theme.shadows.md,
            ]}
          >
            <Text style={[theme.typography.h3, { color: theme.colors.onSurface, marginBottom: 12 }]}>
              En qué se fue el año
            </Text>

            {report.topCategories.map((cat, idx) => (
              <View key={cat.categoryId || cat.name} style={idx > 0 ? { marginTop: 12 } : undefined}>
                <View style={styles.catHeader}>
                  <View style={styles.catNameRow}>
                    <View style={[styles.catDot, { backgroundColor: cat.color }]} />
                    <Text
                      style={[theme.typography.body, { color: theme.colors.onSurface, fontWeight: '600' }]}
                      numberOfLines={1}
                    >
                      {cat.name}
                    </Text>
                  </View>
                  <Text style={[theme.typography.amountSmall, { color: theme.colors.onSurface }]}>
                    {formatMoney(cat.amount)}{' '}
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                      ({cat.percentage}%)
                    </Text>
                  </Text>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: theme.colors.surfaceVariant }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.min(100, Math.max(4, cat.percentage))}%`,
                        backgroundColor: cat.color,
                      },
                    ]}
                  />
                </View>
              </View>
            ))}
          </Surface>
        </Animated.View>
      )}

      {/* ─── LECCIONES APRENDIDAS ───────────────────────────────────────── */}
      <Animated.View entering={FadeInDown.delay(120).duration(200)}>
        <Surface
          style={[
            styles.card,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.outline + '25' },
            theme.shadows.md,
          ]}
        >
          <View style={styles.lessonsHeader}>
            <MaterialCommunityIcons
              name="lightbulb-on-outline"
              size={22}
              color={theme.customColors.accent}
            />
            <Text style={[theme.typography.h3, { color: theme.colors.onSurface }]}>
              Lecciones para {year + 1}
            </Text>
          </View>

          {report.lessons.map((lesson, idx) => {
            const color = lessonColor(lesson.type);
            return (
              <View key={lesson.id}>
                {idx > 0 && (
                  <Divider style={{ marginVertical: 12, backgroundColor: theme.colors.outline + '15' }} />
                )}
                <View style={styles.lessonRow}>
                  <View style={[styles.lessonIconWrap, { backgroundColor: color + '18' }]}>
                    <MaterialCommunityIcons name={lesson.icon as any} size={20} color={color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        theme.typography.body,
                        { color: theme.colors.onSurface, fontWeight: '700', marginBottom: 2 },
                      ]}
                    >
                      {lesson.title}
                    </Text>
                    <Text
                      style={[
                        theme.typography.bodySmall,
                        { color: theme.customColors.textSecondary, lineHeight: 19 },
                      ]}
                    >
                      {lesson.description}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}

          {report.transactionCount > 0 && (
            <View style={{ marginTop: 16 }}>
              {aiInsight ? (
                <View
                  style={[
                    styles.aiBox,
                    {
                      backgroundColor: theme.colors.surfaceVariant,
                      borderColor: theme.colors.primary + '35',
                    },
                  ]}
                >
                  <Text
                    style={[
                      theme.typography.caption,
                      { color: theme.colors.primary, fontWeight: '700', marginBottom: 6 },
                    ]}
                  >
                    REFLEXIÓN DEL COACH IA
                  </Text>
                  <Text style={[theme.typography.bodySmall, { color: theme.colors.onSurface, lineHeight: 20 }]}>
                    {aiInsight}
                  </Text>
                </View>
              ) : (
                <Button
                  mode="outlined"
                  icon={aiLoading ? undefined : 'creation'}
                  onPress={handleAskAiCoach}
                  disabled={aiLoading}
                  contentStyle={{ minHeight: 46 }}
                  style={{ borderRadius: 12, borderColor: theme.colors.primary + '60' }}
                  textColor={theme.colors.primary}
                >
                  {aiLoading ? 'Analizando tu año...' : `Profundizar cierre ${year} con IA`}
                </Button>
              )}

              {aiLoading && (
                <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginTop: 8 }} />
              )}
              {aiError && (
                <Text style={[theme.typography.caption, { color: theme.colors.error, marginTop: 6 }]}>
                  {aiError}
                </Text>
              )}
            </View>
          )}
        </Surface>
      </Animated.View>

      {/* ─── ARRANQUE DE VIGENCIA (3 ACCIONES DIRECTAS) ─────────────────── */}
      <Animated.View entering={FadeInDown.delay(180).duration(200)}>
        <Surface
          style={[
            styles.card,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.outline + '25' },
            theme.shadows.md,
          ]}
        >
          <Text style={[theme.typography.h3, { color: theme.colors.onSurface, marginBottom: 4 }]}>
            Arranca {year + 1} en orden
          </Text>
          <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary, marginBottom: 12 }]}>
            Tres ajustes rápidos con base en tu cierre {year}
          </Text>

          <TouchableOpacity
            onPress={() => {
              hapticLight();
              router.replace('/(tabs)/budgets');
            }}
            style={styles.actionRow}
            activeOpacity={0.75}
          >
            <View style={[styles.lessonIconWrap, { backgroundColor: theme.colors.primary + '18' }]}>
              <MaterialCommunityIcons name="tune-variant" size={20} color={theme.colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[theme.typography.body, { color: theme.colors.onSurface, fontWeight: '600' }]}>
                Recalibrar presupuestos
              </Text>
              <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                Ajusta límites de enero según tu promedio real
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={theme.customColors.textSecondary} />
          </TouchableOpacity>

          <Divider style={{ marginVertical: 10, backgroundColor: theme.colors.outline + '15' }} />

          <TouchableOpacity
            onPress={() => {
              hapticLight();
              router.push('/settings/recurrences');
            }}
            style={styles.actionRow}
            activeOpacity={0.75}
          >
            <View style={[styles.lessonIconWrap, { backgroundColor: theme.customColors.accent + '18' }]}>
              <MaterialCommunityIcons name="autorenew" size={20} color={theme.customColors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[theme.typography.body, { color: theme.colors.onSurface, fontWeight: '600' }]}>
                Auditar suscripciones y fijos
              </Text>
              <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                {readiness.activeExpenseRecurrences} activas ({formatMoney(readiness.estimatedMonthlyFixedExpense)}/mes)
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={theme.customColors.textSecondary} />
          </TouchableOpacity>

          <Divider style={{ marginVertical: 10, backgroundColor: theme.colors.outline + '15' }} />

          <TouchableOpacity
            onPress={handleOpenGoalDialog}
            style={styles.actionRow}
            activeOpacity={0.75}
          >
            <View style={[styles.lessonIconWrap, { backgroundColor: theme.customColors.income + '18' }]}>
              <MaterialCommunityIcons name="flag-checkered" size={20} color={theme.customColors.income} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[theme.typography.body, { color: theme.colors.onSurface, fontWeight: '600' }]}>
                Fijar meta de ahorro {year + 1}
              </Text>
              <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                Capacidad sugerida: {formatMoney(readiness.suggestedMonthlySavings)}/mes
              </Text>
            </View>
            <MaterialCommunityIcons name="plus-circle-outline" size={20} color={theme.colors.primary} />
          </TouchableOpacity>
        </Surface>
      </Animated.View>

      <Portal>
        <Dialog visible={goalDialogVisible} onDismiss={() => setGoalDialogVisible(false)}>
          <Dialog.Title>Nueva Meta {year + 1}</Dialog.Title>
          <Dialog.Content style={{ gap: 12 }}>
            <TextInput
              label="Nombre de la meta"
              value={goalName}
              onChangeText={setGoalName}
              mode="outlined"
            />
            <TextInput
              label="Monto objetivo anual"
              value={goalAmountText}
              onChangeText={setGoalAmountText}
              keyboardType="numeric"
              mode="outlined"
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setGoalDialogVisible(false)} disabled={savingGoal}>
              Cancelar
            </Button>
            <Button onPress={handleCreateGoal} loading={savingGoal} disabled={savingGoal}>
              Guardar
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    gap: 16,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 780 : '100%',
    alignSelf: 'center',
  },
  yearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  yearButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearLabelWrap: {
    alignItems: 'center',
  },
  heroCard: {
    borderRadius: 16,
    padding: 18,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  ratePill: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  heroSplitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
    gap: 8,
  },
  heroSplitItem: {
    flex: 1,
  },
  highlightsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  catHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  catNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  catDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  lessonsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  lessonRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  lessonIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiBox: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
  },
});
