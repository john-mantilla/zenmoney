/**
 * ZenMoney — Historial Completo de Movimientos
 *
 * Muestra el listado cronológico de transacciones del grupo familiar con
 * buscador en tiempo real, filtros por cuenta, visualización de categorías
 * de dos niveles y acceso a la edición de registros.
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { View, StyleSheet, FlatList, SectionList, RefreshControl, Pressable, ScrollView, Platform, TouchableOpacity } from 'react-native';
import { Text, Searchbar, Button, Surface, ActivityIndicator, Chip, FAB, SegmentedButtons, Portal, Dialog, IconButton } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useAppTheme } from '@/src/presentation/theme';
import { TransactionCard, EmptyState, AmountDisplay, NetworkStatusBar, TransactionFilterModal, DailySpendingAnalysisModal } from '@/src/presentation/components';
import { useDateStore } from '@/src/infrastructure/state/useDateStore';
import { useAuthStore } from '@/src/infrastructure/auth/authStore';
import { HybridTransactionRepository } from '@/src/data/repositories/HybridTransactionRepository';
import { HybridAccountRepository } from '@/src/data/repositories/HybridAccountRepository';
import { HybridCategoryRepository } from '@/src/data/repositories/HybridCategoryRepository';
import { Transaction, isPendingConfirmationTransaction } from '@/src/domain/entities/Transaction';
import { Account } from '@/src/domain/entities/Account';
import { Category } from '@/src/domain/entities/Category';
import { SupabaseUserProfileRepository } from '@/src/data/repositories/SupabaseUserProfileRepository';
import { isOnlineFast } from '@/src/infrastructure/utils/network';
import { SyncService } from '@/src/infrastructure/services/SyncService';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SmartSearchTransactions, SmartSearchResult } from '@/src/domain/usecases/SmartSearchTransactions';
import { ZenBottomSheet } from '@/src/presentation/components/ZenBottomSheet';

export default function TransactionsScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ accountId?: string }>();
  const { selectedYear, selectedMonth } = useDateStore();
  const authUserId = useAuthStore(state => state.userProfile?.id);
  const fetchRequestIdRef = React.useRef<number>(0);

  // Estados de datos
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [allHistoricalTransactions, setAllHistoricalTransactions] = useState<Transaction[]>([]);
  const [filteredTransactions, setFilteredTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [familyMembers, setFamilyMembers] = useState<Record<string, string>>({});
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  // Estados de control
  const [isLoading, setIsLoading] = useState(true);
  const [isSearchingHistory, setIsSearchingHistory] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'all' | 'month'>('month');
  const [searchStats, setSearchStats] = useState<SmartSearchResult | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);

  // Estados de selección múltiple
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedTransactionIds, setSelectedTransactionIds] = useState<Set<string>>(new Set());
  const [isAnalysisModalVisible, setIsAnalysisModalVisible] = useState(false);

  useEffect(() => {
    if (params.accountId) {
      setSelectedAccountId(params.accountId);
    }
  }, [params.accountId]);
  const [viewMode, setViewMode] = useState<'date' | 'category'>('date');
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());
  const [collapsedDates, setCollapsedDates] = useState<Set<string>>(new Set());

  // Repositorios
  const transactionRepo = new HybridTransactionRepository();
  const accountRepo = new HybridAccountRepository();
  const categoryRepo = new HybridCategoryRepository();
  const tagRepo = require('@/src/data/repositories/HybridTagRepository').HybridTagRepository;
  const tagRepoInstance = new tagRepo();

  const [tags, setTags] = useState<any[]>([]);
  const [isBulkTagModalVisible, setIsBulkTagModalVisible] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  const lastLoadRef = useRef<number>(0);
  const lastLoadedMonthRef = useRef<number | null>(null);
  const lastLoadedYearRef = useRef<number | null>(null);

  // Referencias para el Buscador Inteligente Histórico
  const allHistoricalTransactionsRef = useRef<Transaction[]>([]);
  const allHistoricalLoadedRef = useRef<boolean>(false);
  const hasUserManuallyToggledScopeRef = useRef<boolean>(false);
  const searchEngine = useRef(new SmartSearchTransactions()).current;

  const ensureHistoricalLoaded = useCallback(async (force = false) => {
    if (allHistoricalLoadedRef.current && !force && allHistoricalTransactionsRef.current.length > 0) {
      return allHistoricalTransactionsRef.current;
    }
    setIsSearchingHistory(true);
    try {
      const all = await transactionRepo.getAll({ status: 'confirmed' }, true);
      allHistoricalTransactionsRef.current = all;
      setAllHistoricalTransactions(all);
      allHistoricalLoadedRef.current = true;
      return all;
    } catch (e) {
      console.warn('[Transactions] Error loading historical transactions', e);
      return [];
    } finally {
      setIsSearchingHistory(false);
    }
  }, []);

  const loadData = async (force = false) => {
    const isNewTimeframe = selectedMonth !== lastLoadedMonthRef.current || selectedYear !== lastLoadedYearRef.current;
    
    if (!force && !isNewTimeframe && Date.now() - lastLoadRef.current < 800) {
      return;
    }
    lastLoadRef.current = Date.now();
    lastLoadedMonthRef.current = selectedMonth;
    lastLoadedYearRef.current = selectedYear;

    const currentRequestId = ++fetchRequestIdRef.current;
    const targetYear = selectedYear;
    const targetMonth = selectedMonth;

    const executeFetch = async (preferCache: boolean) => {
      const loadedAccs = await accountRepo.getAll(preferCache);
      if (fetchRequestIdRef.current === currentRequestId) {
        setAccounts(loadedAccs);
      }

      const loadedCats = await categoryRepo.getAll(true, preferCache);
      if (fetchRequestIdRef.current === currentRequestId) {
        setCategories(loadedCats);
      }

      const loadedTags = await tagRepoInstance.getAll();
      if (fetchRequestIdRef.current === currentRequestId) {
        const uniqueTags = (loadedTags || []).filter(
          (t: any, i: number, arr: any[]) => arr.findIndex((x: any) => x.name.trim().toLowerCase() === t.name.trim().toLowerCase()) === i
        );
        setTags(uniqueTags);
      }

      // Cargar familiares
      const store = require('@/src/infrastructure/auth/authStore');
      const { userProfile, familyGroup } = store.useAuthStore.getState();
      if (userProfile && familyGroup) {
        setCurrentUserId(userProfile.id);
        try {
          const userRepo = new SupabaseUserProfileRepository();
          const profiles = await userRepo.getByFamilyGroup(familyGroup.id, preferCache);
          const membersMap: Record<string, string> = {};
          if (profiles.length > 0) {
            profiles.forEach(p => {
              const name = p.displayName || p.email || '?';
              const parts = name.trim().split(' ');
              let initials = name.substring(0, 2).toUpperCase();
              if (parts.length >= 2) {
                initials = (parts[0][0] + parts[1][0]).toUpperCase();
              }
              membersMap[p.id] = initials;
            });
          } else {
            const name = userProfile.displayName || userProfile.email || '?';
            const parts = name.trim().split(' ');
            let initials = name.substring(0, 2).toUpperCase();
            if (parts.length >= 2) {
              initials = (parts[0][0] + parts[1][0]).toUpperCase();
            }
            membersMap[userProfile.id] = initials;
          }
          if (fetchRequestIdRef.current === currentRequestId) {
            setFamilyMembers(membersMap);
          }
        } catch (e) {
          console.warn('[Transactions] Error loading family members', e);
        }
      }

      const lastDay = new Date(targetYear, targetMonth, 0).getDate();
      const monthStr = String(targetMonth).padStart(2, '0');
      const startDate = `${targetYear}-${monthStr}-01`;
      const endDate = `${targetYear}-${monthStr}-${String(lastDay).padStart(2, '0')}`;

      const [loadedTxs, pendingTxs] = await Promise.all([
        transactionRepo.getAll({ 
          startDate, 
          endDate,
          status: 'confirmed'
        }, preferCache),
        transactionRepo.getAll({
          status: 'pending'
        }, preferCache)
      ]);

      // Si el usuario navegó a otro mes o se lanzó una petición más nueva, ignorar respuesta desactualizada
      if (fetchRequestIdRef.current !== currentRequestId) {
        return null;
      }

      const pendingConfirmationList = pendingTxs.filter(isPendingConfirmationTransaction);
      setTransactions(loadedTxs);
      setPendingCount(pendingConfirmationList.length);

      // Pre-cargar en segundo plano el histórico completo si aún no está disponible
      if (!allHistoricalLoadedRef.current) {
        setTimeout(() => {
          ensureHistoricalLoaded().catch(() => {});
        }, 200);
      }

      return loadedTxs;
    };

    // 1. CARGA INMEDIATA LOCAL-FIRST (Zero Latency)
    let hasLocalData = false;
    try {
      const localTxs = await executeFetch(true);
      if (localTxs && fetchRequestIdRef.current === currentRequestId) {
        hasLocalData = true;
        setIsLoading(false);
      }
    } catch (localErr) {
      console.warn('[Transactions Local Load Error]', localErr);
    }

    if (!hasLocalData && fetchRequestIdRef.current === currentRequestId) {
      setIsLoading(true);
    }

    // 2. REVALIDACIÓN SILENCIOSA EN SEGUNDO PLANO (Stale-While-Revalidate)
    isOnlineFast().then((isOnline) => {
      if (isOnline && fetchRequestIdRef.current === currentRequestId) {
        executeFetch(false).catch((err) => {
          console.error('[Transactions Revalidation Error]:', err);
        }).finally(() => {
          if (fetchRequestIdRef.current === currentRequestId) {
            setIsLoading(false);
            setRefreshing(false);
          }
        });
      } else {
        if (fetchRequestIdRef.current === currentRequestId) {
          setIsLoading(false);
          setRefreshing(false);
        }
      }
    }).catch(() => {
      if (fetchRequestIdRef.current === currentRequestId) {
        setIsLoading(false);
        setRefreshing(false);
      }
    });
  };

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [selectedYear, selectedMonth])
  );

  useEffect(() => {
    const unsubscribe = SyncService.subscribe(() => {
      allHistoricalLoadedRef.current = false;
      loadData(true);
    });
    return unsubscribe;
  }, [selectedYear, selectedMonth]);

  // Filtrado reactivo con Motor de Búsqueda Inteligente Histórico
  useEffect(() => {
    const isSearching = searchQuery.trim().length > 0;
    const effectiveScope = searchScope;

    // Si el alcance es 'all' y aún no se ha cargado el histórico, disparar su carga inmediata
    if (effectiveScope === 'all') {
      if (!allHistoricalLoadedRef.current && allHistoricalTransactions.length === 0) {
        ensureHistoricalLoaded();
      }
    }

    // El pool de transacciones a filtrar depende del alcance:
    // Si scope es 'all', usamos allHistoricalTransactions si está disponible, o transactions mientras termina de cargar
    const txPool = effectiveScope === 'all'
      ? (allHistoricalTransactions.length > 0 ? allHistoricalTransactions : transactions)
      : transactions;

    const result = searchEngine.execute(txPool, categories, accounts, {
      query: searchQuery,
      scope: effectiveScope,
      targetYear: selectedYear,
      targetMonth: selectedMonth,
      selectedAccountId,
      selectedMemberId,
      selectedType,
      selectedTagId,
      currentUserId: authUserId || currentUserId,
    });

    setFilteredTransactions(result.transactions);
    setSearchStats(result);
  }, [
    searchQuery,
    searchScope,
    selectedAccountId,
    selectedMemberId,
    selectedType,
    selectedTagId,
    transactions,
    allHistoricalTransactions,
    categories,
    accounts,
    selectedYear,
    selectedMonth,
    authUserId,
    currentUserId,
    ensureHistoricalLoaded,
  ]);

  const getFilteredSums = () => {
    if (searchStats && (searchQuery.trim().length > 0 || searchScope === 'all')) {
      return {
        income: searchStats.incomeSum,
        expense: searchStats.expenseSum,
        net: searchStats.netSum,
      };
    }

    let incomeSum = 0;
    let expenseSum = 0;

    for (const tx of filteredTransactions) {
      const amount = Number(tx.amount);
      if (tx.type === 'income') {
        incomeSum += amount;
      } else if (tx.type === 'expense') {
        expenseSum += amount;
      } else if (tx.type === 'transfer') {
        if (selectedAccountId) {
          if (tx.transferToAccountId === selectedAccountId) {
            incomeSum += amount;
          } else if (tx.accountId === selectedAccountId) {
            expenseSum += amount;
          }
        }
      }
    }

    return {
      income: incomeSum,
      expense: expenseSum,
      net: incomeSum - expenseSum,
    };
  };

  const handleJumpToMonth = (dateStr: string) => {
    const parts = dateStr.split('-');
    if (parts.length >= 2) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      useDateStore.getState().setMonth(y, m);
      setSearchScope('month');
      hasUserManuallyToggledScopeRef.current = true;
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    allHistoricalLoadedRef.current = false;
    SyncService.fullSync()
      .catch(() => {})
      .finally(async () => {
        await loadData(true);
        await ensureHistoricalLoaded(true);
      });
  };

  const toggleDateCollapse = (dateId: string) => {
    setCollapsedDates(prev => {
      const newSet = new Set(prev);
      if (newSet.has(dateId)) newSet.delete(dateId);
      else newSet.add(dateId);
      return newSet;
    });
  };

  const formatDateTitle = (dateString: string) => {
    const parts = dateString.split('-');
    if (parts.length !== 3) return dateString;
    const year = parseInt(parts[0], 10);
    const date = new Date(year, parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const currentYear = new Date().getFullYear();
    return date.toLocaleDateString('es-CO', {
      day: 'numeric',
      month: 'short',
      ...(year !== currentYear ? { year: 'numeric' } : {}),
    });
  };

  const getGroupedTransactionsByDate = () => {
    const grouped = new Map<string, { id: string; title: string; data: Transaction[]; total: number }>();
    
    for (const tx of filteredTransactions) {
      const dateId = tx.transactionDate;
      
      if (!grouped.has(dateId)) {
        const title = formatDateTitle(dateId);
        grouped.set(dateId, { id: dateId, title, data: [], total: 0 });
      }

      const group = grouped.get(dateId)!;
      
      if (!collapsedDates.has(dateId)) {
        group.data.push(tx);
      }
      
      const amount = Number(tx.amount);
      if (tx.type === 'income') group.total += amount;
      else if (tx.type === 'expense') group.total -= amount;
    }

    return Array.from(grouped.values()).sort((a, b) => b.id.localeCompare(a.id));
  };

  const getGroupedTransactions = () => {
    const grouped = new Map<string, { id: string; title: string; data: Transaction[]; total: number }>();
    
    for (const tx of filteredTransactions) {
      let catId = tx.categoryId;
      let parentCatId = catId;
      
      if (tx.type === 'transfer' && !catId) {
        parentCatId = 'transfer_system_cat';
      } else if (!catId) {
        parentCatId = 'unclassified_system_cat';
      } else {
        const cat = categories.find(c => c.id === catId);
        if (cat?.parentCategoryId) {
          parentCatId = cat.parentCategoryId;
        }
      }

      if (!grouped.has(parentCatId!)) {
        let catName = 'Sin clasificar';
        if (parentCatId === 'transfer_system_cat') {
          catName = 'Transferencias';
        } else if (parentCatId === 'unclassified_system_cat') {
          catName = 'Sin clasificar';
        } else {
          const parentCat = categories.find(c => c.id === parentCatId);
          catName = parentCat ? parentCat.name : 'Desconocida';
        }
        grouped.set(parentCatId!, { id: parentCatId!, title: catName, data: [], total: 0 });
      }

      const group = grouped.get(parentCatId!)!;
      
      if (!collapsedCategories.has(parentCatId!)) {
        group.data.push(tx);
      }
      
      const amount = Number(tx.amount);
      if (tx.type === 'income') group.total += amount;
      else if (tx.type === 'expense') group.total -= amount;
    }

    return Array.from(grouped.values()).sort((a, b) => a.title.localeCompare(b.title));
  };

  const toggleCategoryCollapse = (categoryId: string) => {
    setCollapsedCategories(prev => {
      const newSet = new Set(prev);
      if (newSet.has(categoryId)) {
        newSet.delete(categoryId);
      } else {
        newSet.add(categoryId);
      }
      return newSet;
    });
  };

  const getCategoryDisplayInfo = (categoryId: string | null) => {
    const defaultVal = { name: 'Sin clasificar', icon: 'help-circle', color: '#9E9E9E' };
    if (!categoryId) return defaultVal;

    const cat = categories.find(c => c.id === categoryId);
    if (!cat) return defaultVal;

    // Si tiene categoría padre, heredamos el icono de la categoría superior
    if (cat.parentCategoryId) {
      const parent = categories.find(c => c.id === cat.parentCategoryId);
      if (parent) {
        const isGenericIcon = !cat.icon || ['tag', 'tag-outline', 'label', 'label-outline', 'bookmark-outline', 'shape-outline'].includes(cat.icon);
        const finalIcon = isGenericIcon ? (parent.icon || 'tag-outline') : cat.icon;

        return {
          name: `${parent.name} • ${cat.name}`,
          icon: finalIcon,
          color: parent.color || cat.color,
        };
      }
    }

    return {
      name: cat.name,
      icon: cat.icon || 'tag-outline',
      color: cat.color,
    };
  };

  const getAccountName = (id: string) => accounts.find(a => a.id === id)?.name || 'Cuenta';

  const handleLongPress = (id: string) => {
    if (!isSelectionMode) {
      setIsSelectionMode(true);
      setSelectedTransactionIds(new Set([id]));
    } else {
      toggleSelection(id);
    }
  };

  const toggleSelection = (id: string) => {
    setSelectedTransactionIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (next.size === 0) setIsSelectionMode(false);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleBulkClearTags = async () => {
    setIsLoading(true);
    try {
      const promises = Array.from(selectedTransactionIds).map(id => 
        transactionRepo.update(id, { tags: [] })
      );
      await Promise.all(promises);
      setSelectedTransactionIds(new Set());
      setIsSelectionMode(false);
      await loadData(true);
    } catch (e) {
      console.error('[Transactions] Error clearing tags', e);
    } finally {
      setIsLoading(false);
    }
  };

  const handleBulkAddTag = async (tag: any) => {
    setIsLoading(true);
    setIsBulkTagModalVisible(false);
    try {
      const promises = Array.from(selectedTransactionIds).map(async id => {
        const tx = transactions.find(t => t.id === id);
        if (tx) {
          const currentTagIds = tx.tags?.map(t => t.id) || [];
          if (!currentTagIds.includes(tag.id)) {
            await transactionRepo.update(id, { tags: [...currentTagIds, tag.id] });
          }
        }
      });
      await Promise.all(promises);
      setSelectedTransactionIds(new Set());
      setIsSelectionMode(false);
      await loadData(true);
    } catch (e) {
      console.error('[Transactions] Error adding tags', e);
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading && !refreshing) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  const activeFiltersCount = (selectedAccountId ? 1 : 0) + (selectedMemberId ? 1 : 0) + (selectedType !== 'all' ? 1 : 0) + (viewMode !== 'date' ? 1 : 0) + (selectedTagId ? 1 : 0);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <NetworkStatusBar />
      
      {isSelectionMode ? (
        <Surface style={[styles.filterHeader, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.outline + '20', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 60 }]} elevation={1}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <MaterialCommunityIcons name="close" size={24} color={theme.colors.onSurface} onPress={() => { setIsSelectionMode(false); setSelectedTransactionIds(new Set()); }} />
            <Text style={[theme.typography.h3, { color: theme.colors.onSurface }]}>
              {selectedTransactionIds.size} seleccionados
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Button
              mode="outlined"
              icon="tag-plus-outline"
              onPress={() => setIsBulkTagModalVisible(true)}
              disabled={isLoading || selectedTransactionIds.size === 0}
              style={{ borderRadius: 8, borderColor: theme.colors.outline }}
              textColor={theme.colors.onSurface}
            >
              Añadir
            </Button>
            <Button
              mode="contained"
              buttonColor={theme.colors.error}
              icon="tag-off-outline"
              onPress={handleBulkClearTags}
              loading={isLoading}
              disabled={isLoading || selectedTransactionIds.size === 0}
              style={{ borderRadius: 8 }}
              labelStyle={{ fontWeight: '700' }}
            >
              Quitar
            </Button>
          </View>
        </Surface>
      ) : (
        <Surface style={[styles.filterHeader, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.outline + '20' }]} elevation={1}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Searchbar
              placeholder="Buscar gasto, comercio..."
              onChangeText={(text) => {
                setSearchQuery(text);
              }}
              value={searchQuery}
              onClearIconPress={() => {
                setSearchQuery('');
                hasUserManuallyToggledScopeRef.current = false;
                setSearchScope('month');
              }}
              style={[styles.searchBar, { flex: 1, backgroundColor: theme.colors.surfaceVariant, height: 42, borderRadius: 12 }]}
              inputStyle={[theme.typography.body, { fontSize: 13, minHeight: 0, paddingRight: 4 }]}
            />

            <Button
              mode={activeFiltersCount > 0 ? 'contained' : 'outlined'}
              icon="tune-variant"
              compact
              onPress={() => setIsFilterModalOpen(true)}
              style={{ borderRadius: 12, height: 42, justifyContent: 'center' }}
              contentStyle={{ height: 42, paddingHorizontal: 6 }}
              labelStyle={{ fontSize: 12, fontWeight: '700' }}
            >
              {activeFiltersCount > 0 ? `${activeFiltersCount}` : 'Filtros'}
            </Button>

            <IconButton
              icon="chart-box-outline"
              mode="outlined"
              size={18}
              iconColor={theme.colors.onSurfaceVariant}
              onPress={() => setIsAnalysisModalVisible(true)}
              style={{ margin: 0, width: 40, height: 40, borderRadius: 12 }}
              accessibilityLabel="Ver comportamiento diario de gastos"
            />

            <IconButton
              icon="checkbox-multiple-marked-outline"
              mode="outlined"
              size={18}
              iconColor={theme.colors.onSurfaceVariant}
              onPress={() => setIsSelectionMode(true)}
              style={{ margin: 0, width: 40, height: 40, borderRadius: 12 }}
              accessibilityLabel="Modo selección múltiple"
            />
          </View>

          {/* Selector de Alcance del Buscador Inteligente (Todo el historial vs Este mes) */}
          {(searchQuery.trim().length > 0 || searchScope === 'all') && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Chip
                  compact
                  icon="earth"
                  selected={searchScope === 'all'}
                  onPress={() => {
                    hasUserManuallyToggledScopeRef.current = true;
                    setSearchScope('all');
                    ensureHistoricalLoaded();
                  }}
                  style={{
                    height: 28,
                    borderRadius: 8,
                    backgroundColor: searchScope === 'all' ? theme.colors.primaryContainer : theme.colors.surfaceVariant + '70',
                    borderColor: searchScope === 'all' ? theme.colors.primary + '60' : 'transparent',
                    borderWidth: searchScope === 'all' ? 1 : 0,
                  }}
                  textStyle={{
                    fontSize: 11,
                    fontWeight: searchScope === 'all' ? '700' : '500',
                    color: searchScope === 'all' ? theme.colors.primary : theme.customColors.textSecondary,
                  }}
                >
                  Todo el historial
                </Chip>
                <Chip
                  compact
                  icon="calendar-month-outline"
                  selected={searchScope === 'month'}
                  onPress={() => {
                    hasUserManuallyToggledScopeRef.current = true;
                    setSearchScope('month');
                  }}
                  style={{
                    height: 28,
                    borderRadius: 8,
                    backgroundColor: searchScope === 'month' ? theme.colors.primaryContainer : theme.colors.surfaceVariant + '70',
                    borderColor: searchScope === 'month' ? theme.colors.primary + '60' : 'transparent',
                    borderWidth: searchScope === 'month' ? 1 : 0,
                  }}
                  textStyle={{
                    fontSize: 11,
                    fontWeight: searchScope === 'month' ? '700' : '500',
                    color: searchScope === 'month' ? theme.colors.primary : theme.customColors.textSecondary,
                  }}
                >
                  Este mes ({new Date(selectedYear, selectedMonth - 1, 1).toLocaleDateString('es-CO', { month: 'short' })})
                </Chip>
              </View>

              {searchQuery.trim().length > 0 && (
                <Pressable
                  onPress={() => {
                    setSearchQuery('');
                    hasUserManuallyToggledScopeRef.current = false;
                    setSearchScope('all');
                  }}
                  hitSlop={8}
                  style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}
                >
                  <MaterialCommunityIcons name="close-circle-outline" size={13} color={theme.colors.error} />
                  <Text style={{ fontSize: 11, color: theme.colors.error, fontWeight: '600', marginLeft: 3 }}>
                    Limpiar
                  </Text>
                </Pressable>
              )}
            </View>
          )}

          {/* Banner de Feedback de Búsqueda Inteligente */}
          {searchQuery.trim().length > 0 && (
            <View
              style={{
                marginTop: 8,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 8,
                backgroundColor: theme.colors.primaryContainer + '20',
                borderWidth: 1,
                borderColor: theme.colors.primary + '35',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                {isSearchingHistory ? (
                  <ActivityIndicator size={12} color={theme.colors.primary} />
                ) : (
                  <MaterialCommunityIcons name="magnify" size={14} color={theme.colors.primary} />
                )}
                <Text style={{ fontSize: 11, color: theme.colors.onSurface, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                  {filteredTransactions.length} {filteredTransactions.length === 1 ? 'movimiento' : 'movimientos'} en {searchScope === 'all' ? 'todo el historial' : 'este mes'}
                  {searchScope === 'all' && searchStats && searchStats.matchedMonthsCount > 1 ? ` • ${searchStats.matchedMonthsCount} meses` : ''}
                </Text>
              </View>
              <Text style={{ fontSize: 10, color: theme.colors.primary, fontWeight: '700' }}>
                {searchScope === 'all' ? 'HISTORIAL' : 'MES'}
              </Text>
            </View>
          )}

          {/* Barra rápida de etiquetas (Quick Tags Bar) */}
          {tags && tags.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginTop: 8 }}
              contentContainerStyle={{ gap: 6, alignItems: 'center', paddingRight: 8 }}
            >
              <Chip
                compact
                selected={selectedTagId === null}
                onPress={() => setSelectedTagId(null)}
                style={{
                  height: 28,
                  borderRadius: 8,
                  backgroundColor: selectedTagId === null ? theme.colors.primaryContainer : theme.colors.surfaceVariant + '60',
                }}
                textStyle={{
                  fontSize: 11,
                  fontWeight: selectedTagId === null ? '700' : '500',
                  color: selectedTagId === null ? theme.colors.primary : theme.customColors.textSecondary,
                }}
              >
                🏷️ Todas
              </Chip>
              {tags.map((tag) => {
                const isSelected = selectedTagId === tag.id;
                return (
                  <Chip
                    key={tag.id}
                    compact
                    selected={isSelected}
                    onPress={() => setSelectedTagId(isSelected ? null : tag.id)}
                    onClose={isSelected ? () => setSelectedTagId(null) : undefined}
                    style={{
                      height: 28,
                      borderRadius: 8,
                      backgroundColor: isSelected
                        ? (tag.color ? tag.color + '25' : theme.colors.primaryContainer)
                        : theme.colors.surfaceVariant + '60',
                      borderColor: isSelected && tag.color ? tag.color + '60' : 'transparent',
                      borderWidth: isSelected ? 1 : 0,
                    }}
                    textStyle={{
                      fontSize: 11,
                      fontWeight: isSelected ? '700' : '500',
                      color: isSelected && tag.color ? tag.color : theme.colors.onSurface,
                    }}
                  >
                    #{tag.name}
                  </Chip>
                );
              })}
            </ScrollView>
          )}

          {/* Fila delgada con chips de filtros activos si existe alguno */}
          {activeFiltersCount > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
              {selectedType !== 'all' && (
                <Chip
                  compact
                  onClose={() => setSelectedType('all')}
                  style={{ backgroundColor: selectedType === 'income' ? '#05966920' : selectedType === 'expense' ? '#DC262620' : '#2563EB20' }}
                  textStyle={{ fontSize: 11, color: selectedType === 'income' ? '#059669' : selectedType === 'expense' ? '#DC2626' : '#2563EB', fontWeight: '700' }}
                >
                  {selectedType === 'income' ? '🟢 Solo Ingresos' : selectedType === 'expense' ? '🔴 Solo Gastos' : '🔵 Transferencias'}
                </Chip>
              )}
              {selectedAccountId && (
                <Chip
                  compact
                  onClose={() => setSelectedAccountId(null)}
                  style={{ backgroundColor: theme.colors.primaryContainer + '40' }}
                  textStyle={{ fontSize: 11, color: theme.colors.primary, fontWeight: '600' }}
                >
                  {accounts.find(a => a.id === selectedAccountId)?.name || 'Cuenta'}
                </Chip>
              )}
              {selectedMemberId && (
                <Chip
                  compact
                  onClose={() => setSelectedMemberId(null)}
                  style={{ backgroundColor: theme.colors.primaryContainer + '40' }}
                  textStyle={{ fontSize: 11, color: theme.colors.primary, fontWeight: '600' }}
                >
                  {selectedMemberId === currentUserId ? '👤 Tú' : `👤 ${familyMembers[selectedMemberId] || 'Miembro'}`}
                </Chip>
              )}
              {selectedTagId && (
                <Chip
                  compact
                  onClose={() => setSelectedTagId(null)}
                  style={{ backgroundColor: (tags.find(t => t.id === selectedTagId)?.color || theme.colors.primary) + '25' }}
                  textStyle={{ fontSize: 11, color: tags.find(t => t.id === selectedTagId)?.color || theme.colors.primary, fontWeight: '700' }}
                >
                  🏷️ #{tags.find(t => t.id === selectedTagId)?.name || 'Etiqueta'}
                </Chip>
              )}
              {viewMode === 'category' && (
                <Chip
                  compact
                  onClose={() => setViewMode('date')}
                  style={{ backgroundColor: theme.colors.primaryContainer + '40' }}
                  textStyle={{ fontSize: 11, color: theme.colors.primary, fontWeight: '600' }}
                >
                  Por Categoría
                </Chip>
              )}
              <Button
                compact
                mode="text"
                onPress={() => {
                  setSelectedAccountId(null);
                  setSelectedMemberId(null);
                  setSelectedType('all');
                  setSelectedTagId(null);
                  setViewMode('date');
                }}
                labelStyle={{ fontSize: 11, color: theme.colors.error }}
              >
                Limpiar
              </Button>
            </ScrollView>
          )}

          {/* Banner de acceso rápido a movimientos por confirmar (voz del reloj, facturas, etc.) */}
          {pendingCount > 0 && (
            <Pressable
              onPress={() => router.push('/email-inbox')}
              style={{
                marginTop: 8,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: 10,
                backgroundColor: theme.customColors.warningLight,
                borderWidth: 1,
                borderColor: theme.customColors.warning + '40',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <MaterialCommunityIcons name="clock-alert-outline" size={16} color={theme.customColors.warning} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.onSurface }}>
                  {pendingCount === 1 ? '1 movimiento pendiente por confirmar' : `${pendingCount} movimientos por confirmar`}
                </Text>
              </View>
              <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.primary }}>
                Revisar ➔
              </Text>
            </Pressable>
          )}
        </Surface>
      )}

      {/* Listado de movimientos */}
      {viewMode === 'date' ? (
        <SectionList
          keyboardShouldPersistTaps="handled"
          sections={getGroupedTransactionsByDate()}
          keyExtractor={item => item.id}
          extraData={selectedTransactionIds}
          renderSectionHeader={({ section: { id, title, total } }) => (
            <Pressable onPress={() => toggleDateCollapse(id)}>
              <View style={[styles.sectionHeader, { backgroundColor: theme.colors.surfaceVariant }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 }}>
                  <MaterialCommunityIcons 
                    name={collapsedDates.has(id) ? 'chevron-down' : 'chevron-up'} 
                    size={20} 
                    color={theme.colors.onSurfaceVariant} 
                    style={{ marginRight: 6 }} 
                  />
                  <Text
                    style={[styles.sectionTitle, theme.typography.h4, { color: theme.colors.onSurfaceVariant, textTransform: 'capitalize', flexShrink: 1 }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {title}
                  </Text>
                </View>
                <AmountDisplay amount={total} size="sm" type={total >= 0 ? 'income' : 'expense'} />
              </View>
            </Pressable>
          )}
          renderItem={({ item }) => {
            const catInfo = getCategoryDisplayInfo(item.categoryId);
            const accName = getAccountName(item.accountId);
            const isDifferentMonth = !item.transactionDate.startsWith(`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`);
            
            return (
              <TransactionCard
                transaction={item}
                categoryName={catInfo.name}
                categoryIcon={catInfo.icon}
                categoryColor={catInfo.color}
                accountName={accName}
                destinationAccountName={item.transferToAccountId ? getAccountName(item.transferToAccountId) : null}
                authorInitials={item.createdByUserId !== currentUserId ? familyMembers[item.createdByUserId] : null}
                isSelected={selectedTransactionIds.has(item.id)}
                selectionMode={isSelectionMode}
                showYear={searchScope === 'all' || searchQuery.trim().length > 0}
                onJumpToMonth={isDifferentMonth ? () => handleJumpToMonth(item.transactionDate) : undefined}
                onLongPress={() => handleLongPress(item.id)}
                onPress={() => isSelectionMode ? toggleSelection(item.id) : router.push(`/transaction/new?id=${item.id}`)}
                onPressTag={(tag) => setSelectedTagId(tag.id)}
              />
            );
          }}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[theme.colors.primary]} />
          }
          ListEmptyComponent={
            <EmptyState
              icon={searchQuery.trim().length > 0 ? "magnify-close" : "cash-register"}
              title={searchQuery.trim().length > 0 ? "Sin coincidencias" : "Sin resultados"}
              description={
                searchQuery.trim().length > 0
                  ? `No encontramos ningún movimiento que coincida con "${searchQuery}" en ${searchScope === 'all' ? 'todo el historial' : 'este mes'}. Puedes probar buscando por monto ($50k), categoría o comercio.`
                  : "No encontramos ningún movimiento que coincida con tus filtros."
              }
              actionLabel={searchQuery.trim().length > 0 ? "Limpiar Búsqueda" : "Limpiar Filtros"}
              onAction={() => {
                setSearchQuery('');
                hasUserManuallyToggledScopeRef.current = false;
                setSearchScope('month');
                setSelectedAccountId(null);
                setSelectedTagId(null);
              }}
            />
          }
        />
      ) : (
        <SectionList
          keyboardShouldPersistTaps="handled"
          sections={getGroupedTransactions()}
          keyExtractor={item => item.id}
          extraData={selectedTransactionIds}
          renderSectionHeader={({ section: { id, title, total } }) => (
            <Pressable onPress={() => toggleCategoryCollapse(id)}>
              <View style={[styles.sectionHeader, { backgroundColor: theme.colors.surfaceVariant }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 }}>
                  <MaterialCommunityIcons 
                    name={collapsedCategories.has(id) ? 'chevron-down' : 'chevron-up'} 
                    size={20} 
                    color={theme.colors.onSurfaceVariant} 
                    style={{ marginRight: 6 }} 
                  />
                  <Text
                    style={[styles.sectionTitle, theme.typography.h4, { color: theme.colors.onSurfaceVariant, flexShrink: 1 }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {title}
                  </Text>
                </View>
                <AmountDisplay amount={total} size="sm" type={total >= 0 ? 'income' : 'expense'} />
              </View>
            </Pressable>
          )}
          renderItem={({ item }) => {
            const catInfo = getCategoryDisplayInfo(item.categoryId);
            const accName = getAccountName(item.accountId);
            const isDifferentMonth = !item.transactionDate.startsWith(`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`);
            
            return (
              <TransactionCard
                transaction={item}
                categoryName={catInfo.name}
                categoryIcon={catInfo.icon}
                categoryColor={catInfo.color}
                accountName={accName}
                destinationAccountName={item.transferToAccountId ? getAccountName(item.transferToAccountId) : null}
                authorInitials={item.createdByUserId !== currentUserId ? familyMembers[item.createdByUserId] : null}
                isSelected={selectedTransactionIds.has(item.id)}
                selectionMode={isSelectionMode}
                showYear={searchScope === 'all' || searchQuery.trim().length > 0}
                onJumpToMonth={isDifferentMonth ? () => handleJumpToMonth(item.transactionDate) : undefined}
                onLongPress={() => handleLongPress(item.id)}
                onPress={() => isSelectionMode ? toggleSelection(item.id) : router.push(`/transaction/new?id=${item.id}`)}
                onPressTag={(tag) => setSelectedTagId(tag.id)}
              />
            );
          }}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[theme.colors.primary]} />
          }
          ListEmptyComponent={
            <EmptyState
              icon={searchQuery.trim().length > 0 ? "magnify-close" : "cash-register"}
              title={searchQuery.trim().length > 0 ? "Sin coincidencias" : "Sin resultados"}
              description={
                searchQuery.trim().length > 0
                  ? `No encontramos ningún movimiento que coincida con "${searchQuery}" en ${searchScope === 'all' ? 'todo el historial' : 'este mes'}. Puedes probar buscando por monto ($50k), categoría o comercio.`
                  : "No encontramos ningún movimiento que coincida con tus filtros."
              }
              actionLabel={searchQuery.trim().length > 0 ? "Limpiar Búsqueda" : "Limpiar Filtros"}
              onAction={() => {
                setSearchQuery('');
                hasUserManuallyToggledScopeRef.current = false;
                setSearchScope('month');
                setSelectedAccountId(null);
                setSelectedTagId(null);
              }}
            />
          }
        />
      )}

      {/* Barra de totales interactivos al pie de la pantalla (Taps para filtrar) */}
      <Surface style={[styles.summaryFooter, { backgroundColor: theme.colors.surface, borderTopColor: theme.colors.outline }]} elevation={2}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setSelectedType(selectedType === 'income' ? 'all' : 'income')}
          style={[
            styles.summaryCol,
            {
              backgroundColor: selectedType === 'income' ? '#05966915' : 'transparent',
              borderRadius: 8,
              paddingVertical: 4,
            }
          ]}
        >
          <Text style={[theme.typography.caption, { color: selectedType === 'income' ? '#059669' : theme.customColors.textSecondary, fontWeight: selectedType === 'income' ? '800' : '500' }]}>
            Ingresos {selectedType === 'income' ? '✓' : ''}
          </Text>
          <AmountDisplay amount={getFilteredSums().income} size="sm" type="income" />
        </TouchableOpacity>

        <View style={styles.summaryDivider} />

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setSelectedType(selectedType === 'expense' ? 'all' : 'expense')}
          style={[
            styles.summaryCol,
            {
              backgroundColor: selectedType === 'expense' ? '#DC262615' : 'transparent',
              borderRadius: 8,
              paddingVertical: 4,
            }
          ]}
        >
          <Text style={[theme.typography.caption, { color: selectedType === 'expense' ? '#DC2626' : theme.customColors.textSecondary, fontWeight: selectedType === 'expense' ? '800' : '500' }]}>
            Gastos {selectedType === 'expense' ? '✓' : ''}
          </Text>
          <AmountDisplay amount={getFilteredSums().expense} size="sm" type="expense" />
        </TouchableOpacity>

        <View style={styles.summaryDivider} />

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setSelectedType('all')}
          style={[
            styles.summaryCol,
            {
              backgroundColor: selectedType === 'all' ? theme.colors.primaryContainer + '30' : 'transparent',
              borderRadius: 8,
              paddingVertical: 4,
            }
          ]}
        >
          <Text style={[theme.typography.caption, { color: selectedType === 'all' ? theme.colors.primary : theme.customColors.textSecondary, fontWeight: selectedType === 'all' ? '800' : '500' }]}>
            Neto
          </Text>
          <AmountDisplay
            amount={getFilteredSums().net}
            size="sm"
            type={getFilteredSums().net >= 0 ? 'income' : 'expense'}
          />
        </TouchableOpacity>
      </Surface>

      {/* FAB Flotante para crear movimiento rápido */}
      <FAB
        icon="plus"
        label="Gasto / Voz"
        style={[styles.fab, { backgroundColor: theme.colors.primary }]}
        color="#FFFFFF"
        onPress={() => router.push('/transaction/new')}
      />

      {/* ─── MODAL IMPECCABLE: FILTROS DE MOVIMIENTOS ────────────────────── */}
      <TransactionFilterModal
        visible={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        selectedType={selectedType}
        onSelectType={setSelectedType}
        viewMode={viewMode}
        onSelectViewMode={setViewMode}
        selectedAccountId={selectedAccountId}
        onSelectAccount={setSelectedAccountId}
        selectedMemberId={selectedMemberId}
        onSelectMember={setSelectedMemberId}
        tags={tags}
        selectedTagId={selectedTagId}
        onSelectTag={setSelectedTagId}
        accounts={accounts}
        familyMembers={familyMembers}
        currentUserId={currentUserId}
        onClearAll={() => {
          setSelectedAccountId(null);
          setSelectedMemberId(null);
          setSelectedType('all');
          setSelectedTagId(null);
          setViewMode('date');
        }}
      />

      {/* ─── MODAL: COMPORTAMIENTO DIARIO Y PATRONES DE GASTO ────────────────── */}
      <DailySpendingAnalysisModal
        visible={isAnalysisModalVisible}
        onDismiss={() => setIsAnalysisModalVisible(false)}
        transactions={transactions}
        categories={categories}
        year={selectedYear}
        month={selectedMonth}
      />

      <ZenBottomSheet
        visible={isBulkTagModalVisible}
        onClose={() => setIsBulkTagModalVisible(false)}
        title="Añadir Etiqueta Múltiple"
        subtitle={`Aplicar a ${selectedTransactionIds.size} movimiento(s)`}
        icon="tag-multiple-outline"
      >
        {tags.length === 0 ? (
          <Text style={{ fontStyle: 'italic', color: theme.customColors.textSecondary, paddingVertical: 12 }}>
            No hay etiquetas creadas aún.
          </Text>
        ) : (
          tags.map(tag => (
            <Button
              key={tag.id}
              mode="outlined"
              onPress={() => handleBulkAddTag(tag)}
              style={{ marginBottom: 8, borderRadius: 12, borderColor: tag.color + '40' }}
              textColor={tag.color}
            >
              #{tag.name}
            </Button>
          ))
        )}
      </ZenBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterHeader: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.03)',
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 880 : '100%',
    alignSelf: 'center',
  },
  searchBar: {
    elevation: 0,
    borderRadius: 8,
    height: 44,
  },
  chipsRow: {
    flexDirection: 'row',
    marginTop: 10,
    paddingBottom: 2,
  },
  chip: {
    marginRight: 6,
    height: 32,
  },
  listContent: {
    padding: 16,
    paddingBottom: 170, // Margen extra para que el último item quede libre sobre el footer y el FAB
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 880 : '100%',
    alignSelf: 'center',
  },
  viewToggleContainer: {
    marginTop: 12,
    paddingHorizontal: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 16,
    marginBottom: 8,
    borderRadius: 8,
  },
  sectionTitle: {
    fontWeight: 'bold',
  },
  summaryFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 880 : '100%',
    alignSelf: 'center',
  },
  summaryCol: {
    alignItems: 'center',
    flex: 1,
  },
  summaryDivider: {
    width: 1,
    height: 24,
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
  fab: {
    position: 'absolute',
    margin: 16,
    right: 0,
    bottom: 95,
    borderRadius: 16,
  },
});
