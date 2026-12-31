/**
 * ZenMoney — Facturas (Bills)
 *
 * Ofrece una visualización en calendario mensual interactivo de los vencimientos
 * de facturas y obligaciones, permitiendo marcarlas como pagadas en tiempo real
 * y agregar nuevos cobros que llegan en el día a día.
 */

import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, Pressable, Platform, Dimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppAlert } from '@/src/presentation/services/AppAlert';
import { Text, Card, Button, Portal, Dialog, TextInput, HelperText, ActivityIndicator, List, Surface, IconButton, Menu, SegmentedButtons, FAB } from 'react-native-paper';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useAppTheme } from '@/src/presentation/theme';
import {
  AmountDisplay,
  EmptyState,
  CategoryPickerMenu,
  NetworkStatusBar,
  CreateBillModal,
  CashFlowForecastChart,
  ScenarioSimulatorCard,
} from '@/src/presentation/components';
import { HybridTransactionRepository } from '@/src/data/repositories/HybridTransactionRepository';
import { HybridAccountRepository } from '@/src/data/repositories/HybridAccountRepository';
import { HybridCategoryRepository } from '@/src/data/repositories/HybridCategoryRepository';
import { HybridRecurringRuleRepository } from '@/src/data/repositories/HybridRecurringRuleRepository';
import { Transaction, isBillTransaction } from '@/src/domain/entities/Transaction';
import { Account } from '@/src/domain/entities/Account';
import { Category } from '@/src/domain/entities/Category';
import { RecurringRule } from '@/src/domain/entities/RecurringRule';
import { ForecastCashFlowUseCase } from '@/src/domain/usecases/ForecastCashFlowUseCase';
import { SimulateFinancialScenarioUseCase } from '@/src/domain/usecases/SimulateFinancialScenarioUseCase';
import { ForecastHorizonDays, ForecastSpendingMode } from '@/src/domain/entities/CashFlowForecast';
import { LoanScenarioInput } from '@/src/domain/entities/LoanScenario';
import { generateInstallmentTransactions } from '@/src/domain/utils/installmentUtils';
import { getLocalDateString } from '@/src/domain/utils/dateUtils';
import { BillAlertService } from '@/src/infrastructure/services/BillAlertService';
import { SyncService } from '@/src/infrastructure/services/SyncService';
import { useRouter, useFocusEffect } from 'expo-router';
import { useDateStore } from '@/src/infrastructure/state/useDateStore';
import { useAccountPreferenceStore } from '@/src/infrastructure/state/accountPreferenceStore';
import { isOnlineFast } from '@/src/infrastructure/utils/network';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

const parseLocalDate = (dateStr: string): Date => {
  if (!dateStr) return new Date();
  const cleanStr = dateStr.split('T')[0];
  const parts = cleanStr.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    return new Date(y, m, d);
  }
  return new Date(dateStr);
};

export default function BillsScreen() {
  const theme = useAppTheme();
  const router = useRouter();

  // Estados de datos
  const [bills, setBills] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  
  // Estados de carga e interfaz
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>('');
  // Estados del calendario y secciones colapsables
  const { selectedYear: currentYear, selectedMonth: currentMonth } = useDateStore();
  const [isCalendarVisible, setIsCalendarVisible] = useState(false);
  const [isUnpaidExpanded, setIsUnpaidExpanded] = useState(true);
  const [isPaidExpanded, setIsPaidExpanded] = useState(false);

  // Estados del Diálogo para registrar una nueva factura
  const [isDialogVisible, setIsDialogVisible] = useState(false);
  const [billAmount, setBillAmount] = useState('');
  const [billDescription, setBillDescription] = useState('');
  const [billAccountId, setBillAccountId] = useState('');
  const [billCategoryId, setBillCategoryId] = useState('');
  const [billDate, setBillDate] = useState('');
  const [savingBill, setSavingBill] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [billType, setBillType] = useState<'expense' | 'transfer'>('expense');
  const [billTransferToAccountId, setBillTransferToAccountId] = useState('');
  const [showAccountMenu, setShowAccountMenu] = useState(false);

  // Detalle y ajuste de Factura Proyectada de Tarjeta (intereses / cuota de manejo / proyección)
  const [selectedCCStatement, setSelectedCCStatement] = useState<Transaction | null>(null);
  const [ccExtraAmountText, setCcExtraAmountText] = useState('');
  const [ccExtraNote, setCcExtraNote] = useState('');
  const [savingCCAdjustment, setSavingCCAdjustment] = useState(false);
  const [editingBill, setEditingBill] = useState<Transaction | null>(null);

  // Estados para Flujo de Caja & Escenarios
  const [subViewMode, setSubViewMode] = useState<'calendar' | 'cashflow'>('calendar');
  const [horizonDays, setHorizonDays] = useState<ForecastHorizonDays>(30);
  const [spendingMode, setSpendingMode] = useState<ForecastSpendingMode>('commitments_only');
  const [allPendingBills, setAllPendingBills] = useState<Transaction[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [dailyOrganicRate, setDailyOrganicRate] = useState<number>(0);
  const [activeScenario, setActiveScenario] = useState<LoanScenarioInput | null>(null);
  const [isSimulatorVisible, setIsSimulatorVisible] = useState(false);

  // Repositorios y caso de uso
  const transactionRepo = new HybridTransactionRepository();
  const accountRepo = new HybridAccountRepository();
  const categoryRepo = new HybridCategoryRepository();
  const recurrenceRepo = new HybridRecurringRuleRepository();

  const forecastUseCase = useMemo(() => new ForecastCashFlowUseCase(), []);
  const simulatorUseCase = useMemo(() => new SimulateFinancialScenarioUseCase(), []);

  const cashFlowForecast = useMemo(() => {
    return forecastUseCase.execute(accounts, allPendingBills, recurringRules, {
      horizonDays,
      spendingMode,
      dailyOrganicSpendingRate: dailyOrganicRate,
    });
  }, [forecastUseCase, accounts, allPendingBills, recurringRules, horizonDays, spendingMode, dailyOrganicRate]);

  const scenarioComparison = useMemo(() => {
    if (!activeScenario || !cashFlowForecast) return null;
    return simulatorUseCase.execute(cashFlowForecast, activeScenario);
  }, [simulatorUseCase, cashFlowForecast, activeScenario]);

  const lastLoadRef = useRef<number>(0);
  const lastLoadedMonthRef = useRef<number | null>(null);
  const lastLoadedYearRef = useRef<number | null>(null);
  const isBackgroundSyncingRef = useRef<boolean>(false);

  const loadData = async (force = false, skipBackgroundSync = false) => {
    const isNewTimeframe = currentMonth !== lastLoadedMonthRef.current || currentYear !== lastLoadedYearRef.current;
    if (!force && !isNewTimeframe && Date.now() - lastLoadRef.current < 5000) {
      return;
    }
    lastLoadRef.current = Date.now();
    lastLoadedMonthRef.current = currentMonth;
    lastLoadedYearRef.current = currentYear;
    const executeFetch = async (preferCache: boolean) => {
      // Las facturas recurrentes ya NO se generan aquí: se crean todas de una sola vez
      // cuando el usuario define la recurrencia (con su fecha de inicio y fin), desde
      // Configuración > Cuentas o Configuración > Recurrencias. Esta pantalla solo lee
      // y muestra lo que ya existe — así una factura editada nunca "reaparece" duplicada.
      const loadedAccounts = await accountRepo.getAll(preferCache);
      const activeLoadedAccs = loadedAccounts.filter(a => a.isActive);
      setAccounts(activeLoadedAccs);
      if (activeLoadedAccs.length > 0 && !billAccountId) {
        setBillAccountId(useAccountPreferenceStore.getState().getPreferredAccountId(activeLoadedAccs));
      }

      const loadedCats = await categoryRepo.getAll(true, preferCache);
      setCategories(loadedCats);
      if (loadedCats.length > 0 && !billCategoryId) {
        setBillCategoryId(loadedCats[0].id);
      }

      // Cargar todas las transacciones del mes seleccionado (pendientes y recurrentes)
      const lastDay = new Date(currentYear, currentMonth, 0).getDate();
      const startDate = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
      const endDate = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      
      const txs = await transactionRepo.getAll({ startDate, endDate }, preferCache);
      
      // Obtener todas las transacciones históricas locales para consolidar diferidos de tarjetas de crédito
      const allHistoricTxs = await transactionRepo.getAll({}, true);
      
      const statementBills: Transaction[] = [];
      const ccAccounts = loadedAccounts.filter(a => a.type === 'credit_card' && a.closingDay && a.paymentDay);

      let adjustmentsMap: Record<string, { extraAmount: number; note?: string }> = {};
      if (ccAccounts.length > 0) {
        try {
          const rawAdj = await AsyncStorage.getItem('zenmoney:cc_statement_adjustments');
          if (rawAdj) adjustmentsMap = JSON.parse(rawAdj);
        } catch {
          adjustmentsMap = {};
        }
      }
      
      const targetMonths = [
        { year: currentYear, month: currentMonth },
        { 
          year: currentMonth === 12 ? currentYear + 1 : currentYear, 
          month: currentMonth === 12 ? 1 : currentMonth + 1 
        }
      ];

      for (const target of targetMonths) {
        for (const card of ccAccounts) {
          try {
            // Encontrar todas las compras diferidas en esta tarjeta
            const activeInstallments = allHistoricTxs.filter(tx => 
              tx.accountId === card.id && 
              tx.type === 'expense' && 
              (tx.aiMetadata as any)?.installments
            );

            let totalInstallmentsSum = 0;
            const details: string[] = [];

            for (const tx of activeInstallments) {
              const inst = (tx.aiMetadata as any).installments;
              const count = inst.count;
              const monthlyAmount = inst.monthlyAmount;
              const purchaseDateStr = inst.startDate || tx.transactionDate;
              
              // Calcular FCD (Primer cierre facturado):
              // Si el día del gasto es <= closingDay de la tarjeta, cierra ese mismo mes.
              // Si es > closingDay, cierra el mes siguiente.
              const pd = parseLocalDate(purchaseDateStr);
              const pDay = pd.getDate();
              
              let fcdYear = pd.getFullYear();
              let fcdMonth = pd.getMonth(); // 0-11
              
              if (pDay > card.closingDay!) {
                fcdMonth += 1;
                if (fcdMonth > 11) {
                  fcdMonth = 0;
                  fcdYear += 1;
                }
              }
              
              const fcd = new Date(fcdYear, fcdMonth, card.closingDay!);
              
              // Calcular SD (Cierre del estado de este mes consultado):
              // El pago correspondiente al mes consultado (target.month) cierra el mes anterior (target.month - 2 en 0-indexed)
              let sdYear = target.year;
              let sdMonth = target.month - 2;
              if (sdMonth < 0) {
                sdMonth = 11;
                sdYear -= 1;
              }
              
              const sd = new Date(sdYear, sdMonth, card.closingDay!);
              
              // Calcular diferencia en meses
              const diffMonths = (sd.getFullYear() - fcd.getFullYear()) * 12 + (sd.getMonth() - fcd.getMonth());
              
              if (diffMonths >= 0 && diffMonths < count) {
                totalInstallmentsSum += monthlyAmount;
                details.push(`${tx.merchantName || tx.description || 'Compra'} (Cuota ${diffMonths + 1}/${count}: $${monthlyAmount.toLocaleString('es-CO')})`);
              }
            }

            if (totalInstallmentsSum > 0) {
              const statementId = `cc-statement-${card.id}-${target.year}-${target.month}`;
              const adj = adjustmentsMap[statementId];
              const extraAmount = Number(adj?.extraAmount || 0);
              const adjustedTotal = Math.max(0, totalInstallmentsSum + extraAmount);

              // Determinar si ya existe un abono/transferencia confirmado a esta tarjeta en este mes
              const isPaid = txs.some(tx => {
                if (tx.type !== 'transfer' || tx.transferToAccountId !== card.id || tx.status !== 'confirmed') {
                  return false;
                }
                const parts = tx.transactionDate.split('-');
                return parts.length === 3 &&
                  parseInt(parts[1], 10) === target.month &&
                  parseInt(parts[0], 10) === target.year;
              });

              // Buscar la cuenta origen por defecto (la primera cuenta de ahorros/banco)
              const defaultSource = loadedAccounts.find(a => a.type === 'bank' && a.id !== card.id) || loadedAccounts[0];

              statementBills.push({
                id: statementId,
                familyGroupId: card.familyGroupId,
                accountId: defaultSource.id, // Origen por defecto
                categoryId: null,
                createdByUserId: '',
                type: 'transfer',
                amount: adjustedTotal,
                currency: 'COP',
                description: `Pago Tarjeta: ${card.name}`,
                merchantName: null,
                transactionDate: `${target.year}-${String(target.month).padStart(2, '0')}-${String(card.paymentDay).padStart(2, '0')}`,
                transferToAccountId: card.id,
                isRecurringInstance: false,
                recurringRuleId: null,
                status: isPaid ? 'confirmed' : 'pending',
                inputMethod: 'manual',
                aiMetadata: {
                  isCCStatement: true,
                  cardId: card.id,
                  installmentsSum: totalInstallmentsSum,
                  extraAmount,
                  extraNote: adj?.note || '',
                  detailsList: details,
                  details: details.join(', '),
                  dueDate: `${target.year}-${String(target.month).padStart(2, '0')}-${String(card.paymentDay).padStart(2, '0')}`
                } as any,
                isPrivate: false,
                syncedAt: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              });
            }
          } catch (cardErr) {
            console.error(`[Bills CC Card Error for ${card.name}]:`, cardErr);
          }
        }
      }
      
      // Filtramos las que califican como Bills (obligaciones POR PAGAR o ya pagadas con vencimiento):
      // 1. Facturas recurrentes o derivadas de reglas periódicas.
      // 2. Facturas puntuales creadas en esta sección (con isBill o dueDate).
      // 3. Proyecciones de tarjetas de crédito.
      // Se excluyen explícitamente facturas DIAN y notas de voz del smartwatch sin confirmar.
      const filteredBills = txs.filter(tx =>
        tx.type !== 'income' &&
        tx.inputMethod !== 'email' &&
        isBillTransaction(tx)
      );
      
      setBills([...filteredBills, ...statementBills]);

      // Alimentar el motor de proyección de flujo de caja:
      const allPendingTxs = allHistoricTxs.filter(tx => tx.status === 'pending');
      setAllPendingBills([...allPendingTxs, ...statementBills]);

      // Cargar reglas recurrentes activas
      try {
        const loadedRules = await recurrenceRepo.getAll();
        setRecurringRules(loadedRules.filter(r => r.isActive));
      } catch (rErr) {
        console.warn('[Bills Recurrence Load Error]', rErr);
      }

      // Estimar velocidad de gasto diario orgánico del mes actual
      const confirmedExpenses = txs.filter(tx => tx.type === 'expense' && tx.status === 'confirmed');
      const daysElapsed = Math.max(1, new Date().getDate());
      const organicRate = confirmedExpenses.reduce((s, tx) => s + tx.amount, 0) / daysElapsed;
      setDailyOrganicRate(organicRate);

      // Por defecto, NO seleccionar ningún día para mostrar el resumen mensual agrupado
      // Mantener selectedDate vacío a menos que el usuario pulse un día específico

      // Programar o actualizar las alertas de facturas por vencer
      BillAlertService.scheduleBillAlerts().catch(() => {});
    };

    // 1. CARGA INMEDIATA LOCAL-FIRST (Zero Latency)
    try {
      await executeFetch(true);
    } catch (localErr) {
      console.warn('[Bills Local Load Error]', localErr);
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }

    // 2. SINCRONIZACIÓN COMPLETA EN SEGUNDO PLANO (Vía SyncService deduplicado)
    if (!skipBackgroundSync && !isBackgroundSyncingRef.current) {
      isBackgroundSyncingRef.current = true;
      isOnlineFast().then((isOnline) => {
        if (isOnline) {
          SyncService.fullSync()
            .then(() => {
              executeFetch(true).catch(() => {});
            })
            .catch((err) => {
              console.warn('[Bills Background Sync Warning]:', err);
            })
            .finally(() => {
              isBackgroundSyncingRef.current = false;
            });
        } else {
          isBackgroundSyncingRef.current = false;
        }
      }).catch(() => {
        isBackgroundSyncingRef.current = false;
      });
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [currentYear, currentMonth])
  );

  useEffect(() => {
    const unsubscribe = SyncService.subscribe(() => {
      if (!isBackgroundSyncingRef.current) {
        loadData(true, true).catch(() => {});
      }
    });
    return unsubscribe;
  }, [currentYear, currentMonth]);

  const onRefresh = () => {
    setRefreshing(true);
    SyncService.fullSync()
      .catch(() => {})
      .finally(async () => {
        await loadData(true, true);
        setRefreshing(false);
      });
  };

  const handlePayBill = (bill: Transaction) => {
    if ((bill.aiMetadata as any)?.isCCStatement) {
      router.push({
        pathname: '/transaction/new',
        params: {
          type: 'transfer',
          accountId: bill.accountId,
          transferToAccountId: bill.transferToAccountId || '',
          amount: String(bill.amount),
          description: bill.description,
          merchantName: bill.merchantName || bill.description,
        }
      });
    } else {
      router.push({
        pathname: '/transaction/new',
        params: {
          id: bill.id,
          description: bill.description,
          merchantName: bill.merchantName || bill.description,
        }
      });
    }
  };

  // Registrar o actualizar una factura
  const handleSaveBill = async () => {
    if (!billAmount || !billDescription.trim() || !billDate) {
      setErrorMsg('Por favor rellena los campos obligatorios.');
      return;
    }
    if (billType === 'expense' && !billCategoryId) {
      setErrorMsg('Selecciona una categoría para la factura.');
      return;
    }
    if (billType === 'transfer' && !billTransferToAccountId) {
      setErrorMsg('Selecciona la cuenta destino (tarjeta o crédito) que vas a pagar.');
      return;
    }
    setSavingBill(true);
    setErrorMsg(null);

    try {
      const amountVal = parseFloat(billAmount);
      const inputData = {
        accountId: billAccountId,
        categoryId: billType === 'expense' ? (billCategoryId || null) : null,
        type: billType,
        amount: amountVal,
        description: billDescription.trim(),
        merchantName: billType === 'expense' ? billDescription.trim() : null,
        transactionDate: billDate,
        inputMethod: 'manual',
        transferToAccountId: billType === 'transfer' ? billTransferToAccountId : null,
        status: 'pending',
        isRecurringInstance: editingBill ? editingBill.isRecurringInstance : false,
        recurringRuleId: editingBill ? editingBill.recurringRuleId : null,
        aiMetadata: {
          rawInput: '',
          parsedAmount: amountVal,
          parsedCategory: null,
          parsedAccount: null,
          parsedMerchant: null,
          confidence: 1,
          corrections: {},
          dueDate: billDate,
          isBill: true,
          // Al corregir la fecha de una cuota recurrente, esta pasa a "cubrir" la nueva
          // fecha: si se dejara la fecha original, la próxima generación automática no
          // reconocería la fecha corregida como ya cubierta y crearía una duplicada.
          occurrenceDate: editingBill ? billDate : undefined,
        }
      } as any;

      if (editingBill) {
        await transactionRepo.update(editingBill.id, inputData);
      } else {
        await transactionRepo.create(inputData);
      }

      setIsDialogVisible(false);
      setBillAmount('');
      setBillDescription('');
      setBillType('expense');
      setBillTransferToAccountId('');
      setEditingBill(null);
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar la factura.');
    } finally {
      setSavingBill(false);
    }
  };

  const handleDeleteBill = async () => {
    if (!editingBill) return;

    if (editingBill.isRecurringInstance && editingBill.recurringRuleId) {
      // Cerrar el diálogo de edición ANTES de mostrar la confirmación: ambos son
      // "Portal" superpuestos y, si se dejan los dos abiertos, la confirmación queda
      // tapada detrás del diálogo de edición y sus botones no se pueden tocar.
      setIsDialogVisible(false);
      AppAlert.alert(
        'Eliminar Recurrencia',
        'Esta factura proviene de una regla recurrente. ¿Deseas cancelar la recurrencia completa (todos los meses futuros) o solo saltar el pago de este mes?',
        [
          {
            text: 'Cancelar toda la recurrencia',
            style: 'destructive',
            onPress: async () => {
              setSavingBill(true);
              try {
                await recurrenceRepo.delete(editingBill.recurringRuleId!);
                // Al cancelar la recurrencia también se borran las facturas pendientes ya
                // generadas para ella (las pagadas/confirmadas se conservan como historial).
                const pendingInstances = await transactionRepo.getAll({
                  recurringRuleId: editingBill.recurringRuleId!,
                  status: 'pending',
                });
                await Promise.all(pendingInstances.map(tx => transactionRepo.delete(tx.id)));
                setIsDialogVisible(false);
                setEditingBill(null);
                loadData(true);
              } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : 'Error al eliminar la regla recurrente.');
              } finally {
                setSavingBill(false);
              }
            }
          },
          {
            text: 'Saltar solo este mes',
            onPress: async () => {
              setSavingBill(true);
              try {
                // Modificar el registro para poner monto 0 y estado confirmado (saltado)
                await transactionRepo.update(editingBill.id, {
                  amount: 0,
                  status: 'confirmed',
                  isRecurringInstance: true,
                  recurringRuleId: editingBill.recurringRuleId,
                  aiMetadata: {
                    ...(editingBill.aiMetadata || {}),
                    isSkipped: true,
                    dueDate: editingBill.aiMetadata?.dueDate || editingBill.transactionDate,
                    occurrenceDate: (editingBill.aiMetadata as any)?.occurrenceDate || editingBill.aiMetadata?.dueDate || editingBill.transactionDate
                  }
                } as any);
                setIsDialogVisible(false);
                setEditingBill(null);
                loadData(true);
              } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : 'Error al saltar la cuota.');
              } finally {
                setSavingBill(false);
              }
            }
          },
          {
            text: 'Cancelar',
            style: 'cancel'
          }
        ]
      );
    } else {
      setSavingBill(true);
      try {
        await transactionRepo.delete(editingBill.id);
        setIsDialogVisible(false);
        setEditingBill(null);
        loadData(true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Error al eliminar la factura.');
      } finally {
        setSavingBill(false);
      }
    }
  };

  const openCreateDialog = () => {
    const todayStr = getLocalDateString();
    setBillDate(selectedDate || todayStr);
    setBillType('expense');
    setBillTransferToAccountId('');
    setBillDescription('');
    setBillAmount('');
    setEditingBill(null);
    setErrorMsg(null);
    setIsDialogVisible(true);
  };

  const openEditDialog = (bill: Transaction) => {
    if ((bill.aiMetadata as any)?.isCCStatement) {
      const meta = bill.aiMetadata as any;
      setSelectedCCStatement(bill);
      setCcExtraAmountText(meta.extraAmount ? String(meta.extraAmount) : '');
      setCcExtraNote(meta.extraNote || '');
      return;
    }
    setEditingBill(bill);
    setBillAmount(String(bill.amount));
    setBillDescription(bill.description || bill.merchantName || '');
    setBillAccountId(bill.accountId);
    setBillCategoryId(bill.categoryId || '');
    setBillDate(bill.transactionDate);
    setBillType(bill.type as any);
    setBillTransferToAccountId(bill.transferToAccountId || '');
    setErrorMsg(null);
    setIsDialogVisible(true);
  };

  const handleSaveCCAdjustment = async () => {
    if (!selectedCCStatement) return;
    setSavingCCAdjustment(true);
    try {
      const parsedExtra = Number(ccExtraAmountText.replace(/[^0-9.-]/g, '')) || 0;
      const rawAdj = await AsyncStorage.getItem('zenmoney:cc_statement_adjustments');
      const map: Record<string, { extraAmount: number; note?: string }> = rawAdj ? JSON.parse(rawAdj) : {};
      if (parsedExtra === 0 && !ccExtraNote.trim()) {
        delete map[selectedCCStatement.id];
      } else {
        map[selectedCCStatement.id] = {
          extraAmount: parsedExtra,
          note: ccExtraNote.trim() || undefined,
        };
      }
      await AsyncStorage.setItem('zenmoney:cc_statement_adjustments', JSON.stringify(map));
      setSelectedCCStatement(null);
      await loadData(false);
    } catch (err) {
      console.error('[Bills] Error guardando ajuste CC:', err);
      AppAlert.alert('Error', 'No se pudo guardar el ajuste de la factura.');
    } finally {
      setSavingCCAdjustment(false);
    }
  };

  // Etiqueta de cuenta a mostrar en cada factura: destino (tarjeta/crédito) para
  // facturas de transferencia, cuenta de pago para el resto.
  const getBillAccountLabel = (bill: Transaction) => {
    if (bill.type === 'transfer') {
      return `A pagar: ${accounts.find(a => a.id === bill.transferToAccountId)?.name || 'Cuenta'}`;
    }
    return `Pago vía: ${accounts.find(a => a.id === bill.accountId)?.name || 'Cuenta'}`;
  };

  // Nombres de los meses en español
  const monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  // ─── GENERADOR DE CALENDARIO EN PURE REACT NATIVE ──────────────────────

  const renderCalendar = () => {
    const todayStr = getLocalDateString();

    const in3Days = new Date();
    in3Days.setDate(in3Days.getDate() + 3);
    const in3DaysStr = getLocalDateString(in3Days);

    const firstDayIndex = new Date(currentYear, currentMonth - 1, 1).getDay(); // Día de la semana en que inicia
    const totalDays = new Date(currentYear, currentMonth, 0).getDate(); // Total de días de este mes
    
    const daysArray = [];

    // Rellenar días vacíos antes del inicio de mes
    for (let i = 0; i < firstDayIndex; i++) {
      daysArray.push({ day: null, dateStr: '' });
    }

    // Rellenar días del mes
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      daysArray.push({ day: d, dateStr });
    }

    // Dividir en filas de 7 días (semana)
    const rows = [];
    let cells = [];

    for (let i = 0; i < daysArray.length; i++) {
      cells.push(daysArray[i]);
      if (cells.length === 7 || i === daysArray.length - 1) {
        rows.push(cells);
        cells = [];
      }
    }

    return (
      <View style={styles.calendarGrid}>
        {/* Leyenda Cromática de 4 Estados */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', marginBottom: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.outline + '20' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#059669' }} />
            <Text style={[theme.typography.caption, { fontSize: 10, color: theme.customColors.textSecondary }]}>Pagada</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#D97706' }} />
            <Text style={[theme.typography.caption, { fontSize: 10, color: theme.customColors.textSecondary }]}>Próxima</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#DC2626' }} />
            <Text style={[theme.typography.caption, { fontSize: 10, color: theme.customColors.textSecondary }]}>Vencida</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#2563EB' }} />
            <Text style={[theme.typography.caption, { fontSize: 10, color: theme.customColors.textSecondary }]}>Hoy</Text>
          </View>
        </View>

        {/* Cabecera días semana */}
        <View style={styles.weekDaysRow}>
          {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map(d => (
            <Text key={d} style={[styles.weekDayText, theme.typography.caption, { color: theme.customColors.textSecondary }]}>
              {d}
            </Text>
          ))}
        </View>

        {/* Filas de días */}
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.calendarRow}>
            {row.map((cell, cellIndex) => {
              if (cell.day === null) {
                return <View key={cellIndex} style={styles.dayCellEmpty} />;
              }

              const isToday = cell.dateStr === todayStr;
              const isSelected = selectedDate === cell.dateStr;

              // Evaluar facturas de este día específico
              const dayBills = bills.filter(b => (b.aiMetadata?.dueDate || b.transactionDate) === cell.dateStr);
              const hasOverdue = dayBills.some(b => b.status === 'pending' && cell.dateStr < todayStr);
              const hasUpcoming = dayBills.some(b => b.status === 'pending' && cell.dateStr >= todayStr);
              const hasPaid = dayBills.some(b => b.status === 'confirmed');

              let circleStyle: any = {};
              let textColor = theme.colors.onSurface;

              if (dayBills.length > 0) {
                if (hasOverdue) {
                  circleStyle = { borderWidth: 2, borderColor: '#DC2626' };
                } else if (hasUpcoming) {
                  circleStyle = { borderWidth: 2, borderColor: '#D97706' };
                } else if (hasPaid) {
                  circleStyle = { borderWidth: 2, borderColor: '#059669' };
                }
              }

              if (isToday) {
                circleStyle = {
                  ...circleStyle,
                  borderColor: '#2563EB',
                  borderWidth: 2,
                };
              }

              if (isSelected) {
                circleStyle = {
                  ...circleStyle,
                  backgroundColor: theme.colors.primary,
                };
                textColor = '#FFFFFF';
              }

              return (
                <Pressable
                  key={cellIndex}
                  style={styles.dayCell}
                  onPress={() => setSelectedDate(cell.dateStr)}
                >
                  <View style={[styles.dayCircle, circleStyle]}>
                    <Text style={[styles.dayText, { color: textColor, fontWeight: isToday || isSelected ? '700' : '400' }]}>
                      {cell.day}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    );
  };

  // Filtrado de Facturas
  const selectedDayBills = bills.filter(b => b.amount > 0 && (b.aiMetadata?.dueDate || b.transactionDate) === selectedDate);
  const totalBillsAmountInMonth = bills.reduce((sum, b) => sum + b.amount, 0);

  // Helper para ordenar por fecha de vencimiento (más antigua/próxima primero)
  const sortByDateAsc = (a: Transaction, b: Transaction) => {
    const dateA = a.aiMetadata?.dueDate || a.transactionDate;
    const dateB = b.aiMetadata?.dueDate || b.transactionDate;
    return dateA.localeCompare(dateB);
  };

  // Agrupamiento mensual por defecto (solo del mes seleccionado)
  const unpaidBills = bills.filter(b => {
    if (b.status !== 'pending' || b.amount === 0) return false;
    const d = b.aiMetadata?.dueDate || b.transactionDate;
    const parts = d.split('-');
    if (parts.length !== 3) return false;
    return parseInt(parts[1], 10) === currentMonth && parseInt(parts[0], 10) === currentYear;
  }).sort(sortByDateAsc);
  
  const paidBills = bills.filter(b => {
    if (b.status !== 'confirmed' || b.amount === 0) return false;
    const d = b.aiMetadata?.dueDate || b.transactionDate;
    const parts = d.split('-');
    if (parts.length !== 3) return false;
    return parseInt(parts[1], 10) === currentMonth && parseInt(parts[0], 10) === currentYear;
  }).sort(sortByDateAsc);

  // Facturas futuras sin pagar (de meses posteriores al seleccionado)
  const futureUnpaid = bills.filter(b => {
    if (b.status !== 'pending' || b.amount === 0) return false;
    const d = b.aiMetadata?.dueDate || b.transactionDate;
    const parts = d.split('-');
    if (parts.length !== 3) return false;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    return y > currentYear || (y === currentYear && m > currentMonth);
  }).sort(sortByDateAsc);

  const totalUnpaid = unpaidBills.reduce((s, b) => s + b.amount, 0);
  const totalPaid = paidBills.reduce((s, b) => s + b.amount, 0);

  if (isLoading && !refreshing) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  // Cálculo de progreso mensual para la tarjeta inteligente
  const totalMonthBillsCount = paidBills.length + unpaidBills.length;
  const monthProgress = totalMonthBillsCount > 0 ? (paidBills.length / totalMonthBillsCount) * 100 : 0;
  const todayDateStr = getLocalDateString();
  const nextImminentBill = unpaidBills.find(b => {
    const d = b.aiMetadata?.dueDate || b.transactionDate;
    return d >= todayDateStr;
  }) || unpaidBills[0];

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <NetworkStatusBar />

      {/* ─── SELECTOR DE SUB-NAVEGACIÓN SUPERIOR ─────────────────────── */}
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6, maxWidth: 900, width: '100%', alignSelf: 'center' }}>
        <SegmentedButtons
          value={subViewMode}
          onValueChange={(val) => setSubViewMode(val as 'calendar' | 'cashflow')}
          buttons={[
            {
              value: 'calendar',
              label: 'Calendario',
              icon: 'calendar-month-outline',
            },
            {
              value: 'cashflow',
              label: 'Flujo de Caja',
              icon: 'chart-timeline-variant',
            },
          ]}
          density="small"
          style={{ borderRadius: 14 }}
        />
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 120 }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[theme.colors.primary]} />
        }
      >
        {subViewMode === 'cashflow' ? (
          <View>
            <CashFlowForecastChart
              forecast={cashFlowForecast}
              simulatedComparison={scenarioComparison}
              horizonDays={horizonDays}
              onChangeHorizon={setHorizonDays}
              spendingMode={spendingMode}
              onChangeSpendingMode={setSpendingMode}
              onOpenSimulator={() => setIsSimulatorVisible(true)}
              onClearSimulation={() => setActiveScenario(null)}
            />

            {isSimulatorVisible && (
              <View style={{ paddingHorizontal: 16, maxWidth: 900, width: '100%', alignSelf: 'center' }}>
                <ScenarioSimulatorCard
                  initialScenario={activeScenario}
                  onApplyScenario={(scenario) => {
                    setActiveScenario(scenario);
                    setIsSimulatorVisible(false);
                  }}
                  onClose={() => setIsSimulatorVisible(false)}
                />
              </View>
            )}
          </View>
        ) : (
          <View>
            {/* ─── TARJETA INTELIGENTE DE RESUMEN DEL MES ──────────────────────── */}
            {selectedDate === '' && (
          <Surface style={[theme.shadows.sm, { backgroundColor: theme.colors.surface, borderRadius: 20, padding: 18, marginBottom: 16, borderWidth: 1, borderColor: theme.colors.outline + '30' }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary, fontWeight: '600' }]}>
                Facturas pendientes este mes
              </Text>
            </View>
            
            <Text style={[theme.typography.amountLarge, { color: totalUnpaid > 0 ? '#DC2626' : '#059669', fontSize: 30, fontWeight: '800', marginBottom: 12 }]}>
              $ {Math.round(totalUnpaid).toLocaleString('es-CO')}
            </Text>

            {/* Barra de progreso de facturas pagadas vs total */}
            <View style={{ marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary, fontWeight: '600' }]}>
                  Progreso del mes
                </Text>
                <Text style={[theme.typography.caption, { fontWeight: '700', color: theme.colors.onSurface }]}>
                  {paidBills.length} de {totalMonthBillsCount} pagadas ({Math.round(monthProgress)}%)
                </Text>
              </View>
              <View style={{ height: 8, width: '100%', backgroundColor: theme.colors.outline + '20', borderRadius: 4, overflow: 'hidden' }}>
                <View style={{ height: '100%', width: `${Math.min(Math.max(monthProgress, 0), 100)}%`, backgroundColor: '#059669', borderRadius: 4 }} />
              </View>
            </View>

            {/* Badges de estado rápido */}
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#05966915', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
                <MaterialCommunityIcons name="check-circle" size={14} color="#059669" style={{ marginRight: 4 }} />
                <Text style={[theme.typography.caption, { color: '#059669', fontWeight: '700' }]}>
                  {paidBills.length} pagadas
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: totalUnpaid > 0 ? '#DC262615' : '#05966915', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
                <MaterialCommunityIcons name="clock-alert-outline" size={14} color={totalUnpaid > 0 ? '#DC2626' : '#059669'} style={{ marginRight: 4 }} />
                <Text style={[theme.typography.caption, { color: totalUnpaid > 0 ? '#DC2626' : '#059669', fontWeight: '700' }]}>
                  {unpaidBills.length} pendientes
                </Text>
              </View>
            </View>

            {/* Ficha Próximo Vencimiento */}
            {nextImminentBill && (
              <View style={{ backgroundColor: theme.colors.background, borderRadius: 14, padding: 12, borderLeftWidth: 4, borderLeftColor: '#D97706' }}>
                <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' }]}>
                  Próximo vencimiento
                </Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={[theme.typography.body, { fontWeight: '700', color: theme.colors.onSurface }]} numberOfLines={1}>
                      {parseLocalDate(nextImminentBill.aiMetadata?.dueDate || nextImminentBill.transactionDate).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })} • {nextImminentBill.description}
                    </Text>
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                      $ {Math.round(nextImminentBill.amount).toLocaleString('es-CO')} COP
                    </Text>
                  </View>
                  <Button
                    mode="contained"
                    compact
                    onPress={() => handlePayBill(nextImminentBill)}
                    style={{ backgroundColor: '#059669', borderRadius: 10 }}
                    labelStyle={{ fontSize: 11, fontWeight: '700' }}
                  >
                    Pagar ahora
                  </Button>
                </View>
              </View>
            )}
          </Surface>
        )}

        {/* ─── ENLACE CALENDARIO COLAPSABLE ─────────────────────────────────── */}
        <Pressable
          onPress={() => setIsCalendarVisible(!isCalendarVisible)}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 6, marginBottom: 12 }}
        >
          <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700', marginRight: 4 }]}>
            {isCalendarVisible ? '▴ Ocultar calendario' : '▾ Ver calendario'}
          </Text>
        </Pressable>

        {/* ─── CARD CALENDARIO (COLAPSABLE POR DEFECTO) ──────────────────────── */}
        {isCalendarVisible && (
          <Card style={[styles.calendarCard, { marginBottom: 16 }]}>
            <Card.Content>
              {renderCalendar()}
            </Card.Content>
          </Card>
        )}

        {/* ─── VISTA FILTRADA POR DÍA SELECCIONADO ─────────────────────────── */}
        {selectedDate !== '' ? (
          <View>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, theme.typography.h3, { color: theme.colors.onSurface, flex: 1 }]}>
                Facturas para el {parseLocalDate(selectedDate).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}
              </Text>
              <Button compact mode="text" onPress={() => setSelectedDate('')} style={styles.clearFilterBtn}>
                Ver todo el mes
              </Button>
            </View>

            {selectedDayBills.length === 0 ? (
              <EmptyState
                icon="calendar-check"
                title="Sin facturas agendadas"
                description="No tienes pagos agendados para este día."
              />
            ) : (
              <View style={styles.billsList}>
                {selectedDayBills.map(bill => {
                  const isPaid = bill.status === 'confirmed';
                  return (
                    <Card key={bill.id} style={styles.billCard}>
                      <Card.Content style={styles.billCardContent}>
                        <Pressable style={[styles.billInfo, { flex: 1 }]} onPress={() => openEditDialog(bill)}>
                          <Text style={[theme.typography.h4, { fontWeight: '600', color: theme.colors.primary }]}>
                            {bill.description}
                          </Text>
                          <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary, marginTop: 4 }]}>
                            {getBillAccountLabel(bill)}
                            {isPaid && bill.transactionDate !== (bill.aiMetadata?.dueDate || bill.transactionDate) ? (
                              ` • Pagada el: ${new Date(bill.transactionDate + 'T00:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}`
                            ) : ''}
                          </Text>
                        </Pressable>

                        <View style={styles.billActionRow}>
                          <View style={styles.amountCol}>
                            <AmountDisplay amount={bill.amount} size="sm" type="expense" />
                            <Text style={[
                              styles.statusText,
                              theme.typography.caption,
                              { color: isPaid ? theme.customColors.success : theme.customColors.textSecondary }
                            ]}>
                              {isPaid ? 'Pagado' : 'Pendiente'}
                            </Text>
                          </View>

                          {!isPaid && (
                            <Button
                              mode="contained"
                              compact
                              onPress={() => handlePayBill(bill)}
                              style={[styles.payBtn, { backgroundColor: '#059669' }]}
                              labelStyle={{ fontSize: 11, paddingHorizontal: 4 }}
                            >
                              Pagar
                            </Button>
                          )}
                        </View>
                      </Card.Content>
                    </Card>
                  );
                })}
              </View>
            )}
          </View>
        ) : (
          /* ─── VISTA DE RESUMEN MENSUAL GRUPAL (ACORDEONES) ───────────────── */
          <View>
            {/* Grupo 1: SIN PAGAR ESTE MES (Colapsable, abierto por defecto) */}
            <Surface style={[theme.shadows.sm, { backgroundColor: theme.colors.surface, borderRadius: 16, marginBottom: 16, overflow: 'hidden', borderWidth: 1, borderColor: theme.colors.outline + '20' }]}>
              <Pressable
                onPress={() => setIsUnpaidExpanded(!isUnpaidExpanded)}
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: theme.customColors.dangerLight }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[theme.typography.h4, { color: theme.colors.error, fontWeight: '800' }]}>
                    SIN PAGAR ({unpaidBills.length})
                  </Text>
                  <MaterialCommunityIcons name={isUnpaidExpanded ? 'chevron-up' : 'chevron-down'} size={20} color={theme.colors.error} />
                </View>
                <AmountDisplay amount={totalUnpaid} size="sm" type="expense" />
              </Pressable>

              {isUnpaidExpanded && (
                <View style={{ paddingVertical: 4 }}>
                  {unpaidBills.length === 0 ? (
                    <Text style={[theme.typography.bodySmall, { padding: 16, opacity: 0.6, textAlign: 'center' }]}>
                      ¡Al día! No tienes facturas pendientes este mes.
                    </Text>
                  ) : (
                    unpaidBills.map(bill => (
                      <List.Item
                        key={bill.id}
                        title={bill.description}
                        titleStyle={{ color: theme.colors.primary, fontWeight: '600' }}
                        onPress={() => openEditDialog(bill)}
                        description={`Vence: ${parseLocalDate(bill.aiMetadata?.dueDate || bill.transactionDate).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })} • ${getBillAccountLabel(bill)}`}
                        left={props => <List.Icon {...props} icon="clock-alert-outline" color={theme.customColors.accent} />}
                        right={() => (
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <AmountDisplay amount={bill.amount} size="sm" type="neutral" style={{ marginRight: 10 }} />
                            <Button
                              mode="contained"
                              compact
                              onPress={() => handlePayBill(bill)}
                              style={{ backgroundColor: '#059669', borderRadius: 8 }}
                              labelStyle={{ fontSize: 10, paddingHorizontal: 4 }}
                            >
                              Pagar
                            </Button>
                          </View>
                        )}
                        style={styles.listItemBottomBorder}
                      />
                    ))
                  )}
                </View>
              )}
            </Surface>

            {/* Grupo 2: PAGADAS (Colapsable, contraído por defecto) */}
            <Surface style={[theme.shadows.sm, { backgroundColor: theme.colors.surface, borderRadius: 16, marginBottom: 16, overflow: 'hidden', borderWidth: 1, borderColor: theme.colors.outline + '20' }]}>
              <Pressable
                onPress={() => setIsPaidExpanded(!isPaidExpanded)}
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: theme.customColors.successLight }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[theme.typography.h4, { color: theme.customColors.success, fontWeight: '800' }]}>
                    PAGADAS ({paidBills.length})
                  </Text>
                  <MaterialCommunityIcons name={isPaidExpanded ? 'chevron-up' : 'chevron-down'} size={20} color={theme.customColors.success} />
                </View>
                <AmountDisplay amount={totalPaid} size="sm" type="expense" />
              </Pressable>

              {isPaidExpanded && (
                <View style={{ paddingVertical: 4 }}>
                  {paidBills.length === 0 ? (
                    <Text style={[theme.typography.bodySmall, { padding: 16, opacity: 0.6, textAlign: 'center' }]}>
                      No has pagado facturas todavía este mes.
                    </Text>
                  ) : (
                    paidBills.map(bill => (
                      <List.Item
                        key={bill.id}
                        title={bill.description}
                        titleStyle={{ color: theme.colors.primary, fontWeight: '600' }}
                        onPress={() => {
                          // Al dar clic en una factura pagada, abre el detalle de la transacción correspondiente
                          router.push({ pathname: '/transaction/new', params: { id: bill.id } });
                        }}
                        description={`Vence: ${parseLocalDate(bill.aiMetadata?.dueDate || bill.transactionDate).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}${bill.transactionDate !== (bill.aiMetadata?.dueDate || bill.transactionDate) ? ` • Pagada el: ${parseLocalDate(bill.transactionDate).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}` : ''} • ${getBillAccountLabel(bill)}`}
                        left={props => <List.Icon {...props} icon="check-circle-outline" color="#059669" />}
                        right={() => (
                          <View style={{ justifyContent: 'center' }}>
                            <AmountDisplay amount={bill.amount} size="sm" type="neutral" />
                          </View>
                        )}
                        style={styles.listItemBottomBorder}
                      />
                    ))
                  )}
                </View>
              )}
            </Surface>

            {/* Grupo 3: FUTURAS PENDIENTES */}
            {futureUnpaid.length > 0 && (
              <Card style={styles.summaryGroupCard}>
                <View style={[styles.summaryGroupHeader, { backgroundColor: theme.colors.surfaceVariant }]}>
                  <Text
                    numberOfLines={2}
                    style={[theme.typography.h4, { color: theme.colors.primary, fontWeight: 'bold', flex: 1, marginRight: 8 }]}
                  >
                    PROYECTADAS / FUTURAS PENDIENTES
                  </Text>
                  <AmountDisplay
                    amount={futureUnpaid.reduce((s, b) => s + b.amount, 0)}
                    size="sm"
                    type="neutral"
                    style={{ flexShrink: 0 }}
                  />
                </View>
                <Card.Content style={{ paddingVertical: 8 }}>
                  {futureUnpaid.map(bill => {
                    const destCardName = accounts.find(a => a.id === bill.transferToAccountId)?.name;
                    const displayTitle = (bill.aiMetadata as any)?.isCCStatement && destCardName
                      ? `Tarjeta ${destCardName}`
                      : (bill.description || 'Factura');
                    const dueLabel = parseLocalDate(bill.aiMetadata?.dueDate || bill.transactionDate).toLocaleDateString('es-CO', {
                      day: 'numeric',
                      month: 'short',
                    });

                    return (
                      <List.Item
                        key={bill.id}
                        title={displayTitle}
                        titleNumberOfLines={1}
                        titleStyle={{ color: theme.colors.primary, fontWeight: '600' }}
                        onPress={() => openEditDialog(bill)}
                        description={`Vence: ${dueLabel}${(bill.aiMetadata as any)?.isCCStatement ? ' • Toca para ver cuotas' : ` • ${getBillAccountLabel(bill)}`}`}
                        descriptionNumberOfLines={1}
                        left={props => <List.Icon {...props} icon="calendar-clock" color={theme.colors.primary} />}
                        right={() => (
                          <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
                            <AmountDisplay amount={bill.amount} size="sm" type="neutral" style={{ marginRight: 10 }} />
                            <Button
                              mode="contained"
                              compact
                              onPress={() => handlePayBill(bill)}
                              style={{ backgroundColor: '#059669', borderRadius: 8 }}
                              labelStyle={{ fontSize: 11, paddingHorizontal: 4 }}
                            >
                              Pagar
                            </Button>
                          </View>
                        )}
                        style={styles.listItemBottomBorder}
                      />
                    );
                  })}
                </Card.Content>
              </Card>
            )}
          </View>
        )}
          </View>
        )}
      </ScrollView>

      {/* FAB Flotante para crear una nueva factura */}
      {subViewMode === 'calendar' && (
        <FAB
          icon="plus"
          label="Nueva Factura"
          style={[styles.fab, { backgroundColor: theme.colors.primary }]}
          color="#FFFFFF"
          onPress={openCreateDialog}
        />
      )}

      {/* ─── MODAL IMPECCABLE: CREAR / EDITAR FACTURA ──────────────── */}
      <CreateBillModal
        visible={isDialogVisible}
        onClose={() => {
          setIsDialogVisible(false);
          setEditingBill(null);
        }}
        onSave={async (data) => {
          const inputData = {
            accountId: data.accountId || (accounts[0]?.id || ''),
            categoryId: data.type === 'expense' ? (data.categoryId || null) : null,
            type: data.type,
            amount: data.amount,
            description: data.description,
            merchantName: data.type === 'expense' ? data.description : null,
            transactionDate: data.date,
            inputMethod: 'manual',
            transferToAccountId: data.type === 'transfer' ? (data.transferToAccountId || null) : null,
            status: 'pending',
            isRecurringInstance: editingBill ? editingBill.isRecurringInstance : false,
            recurringRuleId: editingBill ? editingBill.recurringRuleId : null,
            aiMetadata: {
              rawInput: '',
              parsedAmount: data.amount,
              parsedCategory: null,
              parsedAccount: null,
              parsedMerchant: null,
              confidence: 1,
              corrections: {},
              dueDate: data.date,
              isBill: true,
              occurrenceDate: editingBill ? data.date : undefined,
            }
          } as any;

          if (data.isInstallments && data.installmentsCount && data.installmentsCount > 1) {
            const installmentTransactions = generateInstallmentTransactions(inputData, data.installmentsCount).map((tx) => ({
              ...tx,
              aiMetadata: {
                ...tx.aiMetadata,
                dueDate: tx.transactionDate,
              },
            }));

            if (editingBill) {
              const [first, ...rest] = installmentTransactions;
              await transactionRepo.update(editingBill.id, first as any);
              for (const tx of rest) {
                await transactionRepo.create(tx as any);
              }
            } else {
              for (const tx of installmentTransactions) {
                await transactionRepo.create(tx as any);
              }
            }
          } else {
            if (editingBill) {
              await transactionRepo.update(editingBill.id, inputData);
            } else {
              await transactionRepo.create(inputData);
            }
          }
          setEditingBill(null);
          loadData(true);
        }}
        onDelete={editingBill ? handleDeleteBill : undefined}
        editingBill={editingBill}
        accounts={accounts}
        categories={categories}
      />

      {/* ─── MODAL DETALLE Y AJUSTE DE FACTURA PROYECTADA DE TARJETA ─────── */}
      <Portal>
        <Dialog
          visible={Boolean(selectedCCStatement)}
          onDismiss={() => setSelectedCCStatement(null)}
        >
          <Dialog.Title>
            {selectedCCStatement?.description || 'Factura Proyectada'}
          </Dialog.Title>
          <Dialog.Content style={{ gap: 10 }}>
            {selectedCCStatement && (() => {
              const meta = (selectedCCStatement.aiMetadata || {}) as any;
              const baseSum = Number(meta.installmentsSum || selectedCCStatement.amount || 0);
              const parsedExtra = Number(ccExtraAmountText.replace(/[^0-9.-]/g, '')) || 0;
              const projectedTotal = Math.max(0, baseSum + parsedExtra);
              const detailsList: string[] = Array.isArray(meta.detailsList)
                ? meta.detailsList
                : typeof meta.details === 'string' && meta.details
                ? meta.details.split(', ')
                : [];
              const futureSameCard = allPendingBills
                .filter(
                  (b) =>
                    (b.aiMetadata as any)?.isCCStatement &&
                    b.transferToAccountId === selectedCCStatement.transferToAccountId &&
                    b.transactionDate > selectedCCStatement.transactionDate
                )
                .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

              return (
                <>
                  <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                    Vence: {parseLocalDate(meta.dueDate || selectedCCStatement.transactionDate).toLocaleDateString('es-CO', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </Text>

                  {detailsList.length > 0 && (
                    <View style={{ gap: 4, marginTop: 4 }}>
                      <Text style={[theme.typography.caption, { fontWeight: '700', color: theme.colors.onSurface }]}>
                        Cuotas incluidas (${baseSum.toLocaleString('es-CO')}):
                      </Text>
                      {detailsList.map((d, idx) => (
                        <Text key={idx} style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                          • {d}
                        </Text>
                      ))}
                    </View>
                  )}

                  <TextInput
                    label="Cargos adicionales / ajuste (interés, manejo)"
                    value={ccExtraAmountText}
                    onChangeText={setCcExtraAmountText}
                    keyboardType="numeric"
                    mode="outlined"
                    placeholder="Ej: 18000"
                    dense
                  />
                  <TextInput
                    label="Nota opcional del ajuste"
                    value={ccExtraNote}
                    onChangeText={setCcExtraNote}
                    mode="outlined"
                    placeholder="Ej: Cuota de manejo + interés"
                    dense
                  />

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                    <Text style={[theme.typography.bodySmall, { fontWeight: '700', color: theme.colors.onSurface }]}>
                      Total a pagar:
                    </Text>
                    <Text style={[theme.typography.amountSmall, { color: theme.colors.primary }]}>
                      ${projectedTotal.toLocaleString('es-CO')}
                    </Text>
                  </View>

                  {futureSameCard.length > 0 && (
                    <View style={{ marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: theme.colors.outline + '20', gap: 3 }}>
                      <Text style={[theme.typography.caption, { fontWeight: '700', color: theme.customColors.textSecondary }]}>
                        Próximos meses proyectados:
                      </Text>
                      {futureSameCard.map((fb) => (
                        <Text key={fb.id} style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                          • {parseLocalDate(fb.transactionDate).toLocaleDateString('es-CO', { month: 'short', year: 'numeric' })}: ${fb.amount.toLocaleString('es-CO')}
                        </Text>
                      ))}
                    </View>
                  )}
                </>
              );
            })()}
          </Dialog.Content>
          <Dialog.Actions style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <Button onPress={() => setSelectedCCStatement(null)} disabled={savingCCAdjustment}>
              Cerrar
            </Button>
            <Button onPress={handleSaveCCAdjustment} loading={savingCCAdjustment} disabled={savingCCAdjustment}>
              Guardar ajuste
            </Button>
            {selectedCCStatement && (
              <Button
                mode="contained"
                onPress={() => {
                  const targetBill = selectedCCStatement;
                  setSelectedCCStatement(null);
                  handlePayBill(targetBill);
                }}
                style={{ backgroundColor: '#059669' }}
              >
                Pagar
              </Button>
            )}
          </Dialog.Actions>
        </Dialog>
      </Portal>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'ios' ? 50 : 12,
    paddingBottom: 8,
    paddingHorizontal: 16,
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
  },
  headerControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  headerTitleContainer: {
    marginLeft: 8,
    flex: 1,
  },
  headerAddBtn: {
    margin: 0,
  },
  scrollContent: {
    padding: 16,
    maxWidth: Platform.OS === 'web' ? 880 : '100%',
    width: '100%',
    alignSelf: 'center',
  },
  calendarCard: {
    borderRadius: 16,
    marginBottom: 20,
    overflow: 'hidden',
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  calendarGrid: {
    width: '100%',
  },
  weekDaysRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.03)',
    paddingBottom: 8,
  },
  weekDayText: {
    fontWeight: 'bold',
    width: '14.28%',
    textAlign: 'center',
  },
  calendarRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 8,
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayCellEmpty: {
    width: '14.28%',
    aspectRatio: 1,
  },
  dayCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayText: {
    fontSize: 13,
    fontWeight: '600',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontWeight: 'bold',
    marginVertical: 12,
  },
  clearFilterBtn: {
    alignSelf: 'center',
  },
  billsList: {
    marginBottom: 16,
  },
  billCard: {
    marginBottom: 10,
    borderRadius: 12,
  },
  billCardContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  billInfo: {
    flex: 1,
  },
  billActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  amountCol: {
    alignItems: 'flex-end',
    marginRight: 12,
  },
  statusText: {
    marginTop: 2,
    fontWeight: 'bold',
  },
  payBtn: {
    borderRadius: 8,
  },
  dialogInput: {
    marginBottom: 12,
  },
  dialogSelectLabel: {
    fontWeight: 'bold',
    marginBottom: 6,
    marginTop: 8,
  },
  typesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  typeBtn: {
    marginRight: 6,
    marginBottom: 6,
    borderRadius: 8,
  },
  summaryGroupCard: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  summaryGroupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.03)',
  },
  listItemBottomBorder: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.02)',
  },
  webDateContainer: {
    marginBottom: 12,
  },
  categorySelectBtn: {
    borderRadius: 8,
    marginTop: 4,
    flex: 1,
  },
  fab: {
    position: 'absolute',
    margin: 16,
    right: 0,
    bottom: 16,
    borderRadius: 28,
  },
});

const webStyles = StyleSheet.create({
  dateInput: {
    width: '100%',
    height: 48,
    padding: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    fontFamily: 'Inter',
  } as any,
});
