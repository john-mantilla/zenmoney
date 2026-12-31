import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Platform } from 'react-native';
import { Text, ActivityIndicator, IconButton } from 'react-native-paper';
import { useAppTheme } from '@/src/presentation/theme';
import { useDateStore } from '@/src/infrastructure/state/useDateStore';
import { TrendChart, ExpenseDonut, AnnualReviewSection } from '@/src/presentation/components';
import { HybridTransactionRepository } from '@/src/data/repositories/HybridTransactionRepository';
import { HybridBudgetRepository } from '@/src/data/repositories/HybridBudgetRepository';
import { HybridCategoryRepository } from '@/src/data/repositories/HybridCategoryRepository';
import { HybridRecurringRuleRepository } from '@/src/data/repositories/HybridRecurringRuleRepository';
import { TrendAnalysisUseCase, TrendDataPoint } from '@/src/domain/usecases/TrendAnalysisUseCase';
import { Transaction } from '@/src/domain/entities/Transaction';
import { Category } from '@/src/domain/entities/Category';
import { Budget } from '@/src/domain/entities/Budget';
import { RecurringRule } from '@/src/domain/entities/RecurringRule';
import { hapticLight } from '@/src/infrastructure/utils/haptics';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function AnalyticsScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { selectedYear, selectedMonth } = useDateStore();

  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  const [reviewYear, setReviewYear] = useState<number>(selectedYear);
  const [isLoading, setIsLoading] = useState(true);
  const [trendData, setTrendData] = useState<TrendDataPoint[]>([]);
  const [monthTransactions, setMonthTransactions] = useState<Transaction[]>([]);
  const [yearTransactions, setYearTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      try {
        const transactionRepo = new HybridTransactionRepository();
        const budgetRepo = new HybridBudgetRepository();
        const categoryRepo = new HybridCategoryRepository();
        const recurringRepo = new HybridRecurringRuleRepository();
        const trendUseCase = new TrendAnalysisUseCase(transactionRepo, budgetRepo, categoryRepo);

        // 1. Cargar tendencias
        const { useAuthStore } = require('@/src/infrastructure/auth/authStore');
        const currentUserId = useAuthStore.getState().userProfile?.id;
        const trend = await trendUseCase.execute(currentUserId);
        setTrendData(trend);

        // 2. Cargar transacciones del mes y del año seleccionado
        const lastDay = new Date(selectedYear, selectedMonth, 0).getDate();
        const monthStr = String(selectedMonth).padStart(2, '0');
        const startDate = `${selectedYear}-${monthStr}-01`;
        const endDate = `${selectedYear}-${monthStr}-${String(lastDay).padStart(2, '0')}`;

        const [txs, yearTxs, cats, allBudgets, allRecurrences] = await Promise.all([
          transactionRepo.getAll({ status: 'confirmed', startDate, endDate }, true),
          transactionRepo.getAll(
            { status: 'confirmed', startDate: `${reviewYear}-01-01`, endDate: `${reviewYear}-12-31` },
            true
          ),
          categoryRepo.getAll(true, true),
          budgetRepo.getAll(true),
          recurringRepo.getAll(true).catch(() => [] as RecurringRule[]),
        ]);

        setMonthTransactions(txs);
        setYearTransactions(yearTxs);
        setCategories(cats);
        setBudgets(allBudgets);
        setRecurringRules(allRecurrences);
      } catch (err) {
        console.error('[Analytics Error]', err);
      } finally {
        setIsLoading(false);
      }
    };
    loadData();
  }, [selectedYear, selectedMonth, reviewYear]);

  const handleSwitchMode = async (mode: 'month' | 'year') => {
    if (mode === viewMode) return;
    await hapticLight();
    setViewMode(mode);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: theme.colors.outline }]}>
        <IconButton icon="close" size={24} onPress={() => router.back()} />
        <Text style={[theme.typography.h2, { fontWeight: 'bold' }]}>Análisis Visual</Text>
        <View style={{ width: 48 }} />
      </View>

      {/* Selector compacto Mes / Año */}
      <View style={styles.segmentWrap}>
        <View
          style={[
            styles.segmentBar,
            { backgroundColor: theme.colors.surfaceVariant, borderColor: theme.colors.outline + '25' },
          ]}
        >
          <TouchableOpacity
            onPress={() => handleSwitchMode('month')}
            style={[
              styles.segmentTab,
              viewMode === 'month' && { backgroundColor: theme.colors.surface },
            ]}
            accessibilityRole="button"
          >
            <Text
              style={[
                theme.typography.bodySmall,
                {
                  fontWeight: '700',
                  color: viewMode === 'month' ? theme.colors.primary : theme.customColors.textSecondary,
                },
              ]}
            >
              Mes
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => handleSwitchMode('year')}
            style={[
              styles.segmentTab,
              viewMode === 'year' && { backgroundColor: theme.colors.surface },
            ]}
            accessibilityRole="button"
          >
            <Text
              style={[
                theme.typography.bodySmall,
                {
                  fontWeight: '700',
                  color: viewMode === 'year' ? theme.colors.primary : theme.customColors.textSecondary,
                },
              ]}
            >
              Año (Cierre)
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={[theme.typography.bodySmall, { marginTop: 16 }]}>Generando reportes...</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {viewMode === 'month' ? (
            <>
              <TrendChart data={trendData} />

              <ExpenseDonut
                expenses={monthTransactions}
                categories={categories}
                monthLabel={new Date(selectedYear, selectedMonth - 1).toLocaleDateString('es-CO', {
                  month: 'long',
                  year: 'numeric',
                })}
              />
            </>
          ) : (
            <AnnualReviewSection
              year={reviewYear}
              onChangeYear={setReviewYear}
              transactions={yearTransactions}
              categories={categories}
              budgets={budgets}
              recurringRules={recurringRules}
            />
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  segmentWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 780 : '100%',
    alignSelf: 'center',
  },
  segmentBar: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
  },
  segmentTab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: 32,
    paddingTop: 12,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
