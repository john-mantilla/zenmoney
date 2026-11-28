/**
 * ZenMoney — Modal para Crear/Editar Cuentas y Deudas (Impeccable.style)
 *
 * Ofrece una interfaz responsive para web y móvil (tarjeta centrada en web),
 * selección de tipos de cuenta, paleta de colores de marca, campos condicionales
 * de cuota/días de corte y soporte para cuentas privadas.
 */

import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ScrollView, Modal, Pressable, Platform, TouchableWithoutFeedback } from 'react-native';
import { Surface, Text, Button, TextInput, Switch, IconButton, HelperText } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/src/presentation/theme';
import { Account, AccountType } from '@/src/domain/entities/Account';
import { getAccountBrandInfo, inferAccountBrand } from '@/src/presentation/theme/accountBrands';
import { useAccountPreferenceStore } from '@/src/infrastructure/state/accountPreferenceStore';
import { formatThousandsInput, parseFormattedAmount } from '@/src/domain/utils/financialMath';
import { AccountIcon } from './AccountIcon';
import { AccountIconPicker } from './AccountIconPicker';
import { ZenAmountInput } from './ZenAmountInput';

export interface CreateAccountData {
  name: string;
  type: AccountType;
  initialBalance: number;
  currency?: string;
  color?: string;
  icon?: string;
  closingDay?: number;
  paymentDay?: number;
  isPrivate?: boolean;
  isDefault?: boolean;
  hasInstallment?: boolean;
  installmentAmount?: number;
  installmentEndDate?: string;
  installmentSourceAccountId?: string;
}

interface CreateAccountModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (data: CreateAccountData) => Promise<void>;
  editingAccount?: Account | null;
  accounts?: Account[];
}

export const SUPPORTED_CURRENCIES = [
  { code: 'COP', label: 'Pesos', symbol: '$' },
  { code: 'USD', label: 'Dólares', symbol: 'US$' },
  { code: 'EUR', label: 'Euros', symbol: '€' },
];

const ACCOUNT_TYPES: { type: AccountType; label: string; icon: string }[] = [
  { type: 'bank', label: 'Ahorro / Corriente', icon: 'bank' },
  { type: 'credit_card', label: 'Tarjeta de Crédito', icon: 'credit-card' },
  { type: 'cash', label: 'Efectivo', icon: 'cash' },
  { type: 'loan', label: 'Préstamo / Deuda', icon: 'bank-transfer-out' },
  { type: 'investment', label: 'Inversión / CDT', icon: 'chart-line' },
];

const BRAND_COLORS = [
  { name: 'Bancolombia', color: '#FCD34D' },
  { name: 'Nequi', color: '#EC4899' },
  { name: 'Davivienda', color: '#EF4444' },
  { name: 'Nu', color: '#8B5CF6' },
  { name: 'RappiCard', color: '#F97316' },
  { name: 'Lulo Bank', color: '#10B981' },
  { name: 'Falabella', color: '#059669' },
  { name: 'BBVA', color: '#2563EB' },
  { name: 'Azul Noche', color: '#1E293B' },
  { name: 'Gris Grafito', color: '#64748B' },
];

export const CreateAccountModal: React.FC<CreateAccountModalProps> = ({
  visible,
  onClose,
  onSave,
  editingAccount,
  accounts = [],
}) => {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  const [accountName, setAccountName] = useState('');
  const [currency, setCurrency] = useState('COP');
  const [accountType, setAccountType] = useState<AccountType>('bank');
  const [accountColor, setAccountColor] = useState<string>('');
  const [accountIcon, setAccountIcon] = useState<string>('');
  const [isManualIcon, setIsManualIcon] = useState(false);
  const [initialBalanceInput, setInitialBalanceInput] = useState('');
  const [closingDay, setClosingDay] = useState('');
  const [paymentDay, setPaymentDay] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [hasInstallment, setHasInstallment] = useState(false);
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [installmentEndDate, setInstallmentEndDate] = useState('');
  const [installmentSourceAccountId, setInstallmentSourceAccountId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const currentDefaultId = useAccountPreferenceStore.getState().defaultAccountId;
    if (editingAccount) {
      const brand = getAccountBrandInfo(editingAccount);
      setAccountName(editingAccount.name);
      setCurrency(editingAccount.currency || 'COP');
      setAccountType(editingAccount.type);
      setAccountColor(editingAccount.color || brand.color || '');
      setAccountIcon(editingAccount.icon || brand.icon || '');
      setIsManualIcon(Boolean(editingAccount.icon));
      setInitialBalanceInput(editingAccount.initialBalance ? formatThousandsInput(String(Math.round(editingAccount.initialBalance)), true) : '0');
      setClosingDay(editingAccount.closingDay ? String(editingAccount.closingDay) : '');
      setPaymentDay(editingAccount.paymentDay ? String(editingAccount.paymentDay) : '');
      setIsPrivate(!!editingAccount.isPrivate);
      setIsDefault(editingAccount.id === currentDefaultId);
    } else {
      setAccountName('');
      setCurrency('COP');
      setAccountType('bank');
      setAccountColor('');
      setAccountIcon('bank');
      setIsManualIcon(false);
      setInitialBalanceInput('');
      setClosingDay('');
      setPaymentDay('');
      setIsPrivate(false);
      setIsDefault(false);
      setHasInstallment(false);
      setInstallmentAmount('');
      setInstallmentEndDate('');
      setInstallmentSourceAccountId('');
    }
    setErrorMsg(null);
  }, [editingAccount, visible]);

  const handleCurrencyChange = (newCurrency: string) => {
    triggerHaptic();
    setCurrency(newCurrency);
    setErrorMsg(null);
    if (newCurrency !== 'COP') {
      // Regla de Negocio: En moneda diferente a COP solo puede ser inversión
      setAccountType('investment');
      if (!isManualIcon) {
        setAccountIcon('chart-line');
        if (!accountColor) {
          setAccountColor('#059669');
        }
      }
    }
  };

  const handleAccountTypeChange = (newType: AccountType) => {
    if (currency !== 'COP' && newType !== 'investment') {
      setErrorMsg('Las cuentas en moneda extranjera (USD/EUR) solo pueden catalogarse como Inversión / Activo.');
      return;
    }
    setErrorMsg(null);
    triggerHaptic();
    setAccountType(newType);
    if (!isManualIcon) {
      const inferred = inferAccountBrand(accountName, newType);
      setAccountIcon(inferred.icon);
      if (!accountColor) {
        setAccountColor(inferred.color);
      }
    }
  };

  const handleNameChange = (text: string) => {
    setAccountName(text);
    if (!isManualIcon) {
      const inferred = inferAccountBrand(text, accountType);
      if (inferred.isBrandMatch) {
        setAccountIcon(inferred.icon);
        if (!accountColor) {
          setAccountColor(inferred.color);
        }
      }
    }
  };

  const triggerHaptic = () => {
    try {
      if (Platform.OS !== 'web') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    } catch (_) {}
  };

  const handleSave = async () => {
    if (!accountName.trim()) {
      setErrorMsg('Por favor ingresa un nombre para la cuenta.');
      return;
    }

    if (currency !== 'COP' && accountType !== 'investment') {
      setErrorMsg('Las cuentas en moneda diferente a COP solo pueden catalogarse como Inversión / Activo.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const balance = parseFormattedAmount(initialBalanceInput) || 0;
      await onSave({
        name: accountName.trim(),
        type: accountType,
        initialBalance: balance,
        currency,
        color: accountColor || undefined,
        icon: accountIcon || undefined,
        closingDay: closingDay ? parseInt(closingDay, 10) : undefined,
        paymentDay: paymentDay ? parseInt(paymentDay, 10) : undefined,
        isPrivate,
        isDefault,
        hasInstallment,
        installmentAmount: installmentAmount ? parseFloat(installmentAmount) : undefined,
        installmentEndDate: installmentEndDate || undefined,
        installmentSourceAccountId: installmentSourceAccountId || undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar la cuenta.');
    } finally {
      setIsSaving(false);
    }
  };

  const activeColor = accountColor || theme.colors.primary;

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
            <Surface
              style={[
                styles.modalCard,
                {
                  backgroundColor: theme.colors.surface,
                  paddingBottom: Math.max(insets.bottom, 20),
                },
              ]}
              elevation={5}
            >
              {/* Handle Bar */}
              <View style={styles.dragHandleContainer}>
                <View style={[styles.dragHandle, { backgroundColor: theme.colors.outline + '40' }]} />
              </View>

              {/* Header Row */}
              <View style={styles.headerRow}>
                <View style={styles.headerTitleContainer}>
                  <AccountIcon
                    icon={accountIcon}
                    size={42}
                    backgroundColor={activeColor}
                    color="#FFFFFF"
                    style={{ borderRadius: 12 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[theme.typography.h3, { color: theme.colors.onSurface, fontWeight: '700' }]}>
                      {editingAccount ? 'Editar Cuenta' : 'Nueva Cuenta o Deuda'}
                    </Text>
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                      Bancos, tarjetas de crédito, préstamos y efectivo
                    </Text>
                  </View>
                </View>
                <IconButton icon="close" size={20} onPress={onClose} style={{ margin: 0 }} />
              </View>

              <ScrollView
                style={{ flexShrink: 1 }}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
              >
                {errorMsg && (
                  <View style={[styles.errorBanner, { backgroundColor: theme.colors.errorContainer }]}>
                    <Text style={{ color: theme.colors.onErrorContainer, fontSize: 12, fontWeight: '600' }}>
                      {errorMsg}
                    </Text>
                  </View>
                )}

                {/* Nombre de la Cuenta */}
                <TextInput
                  label="Nombre de la cuenta (ej: Bancolombia, Nequi, Nu, Wells Fargo)"
                  value={accountName}
                  onChangeText={handleNameChange}
                  mode="outlined"
                  style={styles.input}
                  disabled={isSaving}
                />

                {/* Moneda de la Cuenta */}
                <Text style={[styles.sectionTitle, theme.typography.label, { color: theme.customColors.textSecondary }]}>
                  MONEDA DE LA CUENTA
                </Text>
                <View style={styles.currencyRow}>
                  {SUPPORTED_CURRENCIES.map((c) => {
                    const isSelected = currency === c.code;
                    return (
                      <Pressable
                        key={c.code}
                        onPress={() => handleCurrencyChange(c.code)}
                        style={[
                          styles.currencyPill,
                          {
                            borderColor: isSelected ? theme.colors.primary : theme.colors.outline + '30',
                            backgroundColor: isSelected ? theme.colors.primary + '15' : theme.colors.surface,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: isSelected ? '700' : '600',
                            color: isSelected ? theme.colors.primary : theme.colors.onSurface,
                          }}
                        >
                          {c.symbol} {c.code}
                        </Text>
                        <Text
                          style={{
                            fontSize: 11,
                            color: isSelected ? theme.colors.primary : theme.customColors.textSecondary,
                            marginLeft: 6,
                          }}
                        >
                          {c.code === 'COP' ? 'Predeterminada' : 'Exterior'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {currency !== 'COP' && (
                  <View style={[styles.infoBanner, { backgroundColor: theme.colors.surfaceVariant, borderColor: theme.colors.outline + '40' }]}>
                    <MaterialCommunityIcons name="information-outline" size={16} color={theme.colors.primary} style={{ marginRight: 8, marginTop: 2 }} />
                    <Text style={{ fontSize: 12, color: theme.colors.onSurface, flex: 1, lineHeight: 17 }}>
                      Las cuentas en <Text style={{ fontWeight: '700' }}>{currency}</Text> se catalogan como <Text style={{ fontWeight: '700' }}>Inversión / Activo</Text> y sus saldos se mantienen independientes para no distorsionar tu saldo líquido en COP.
                    </Text>
                  </View>
                )}

                {/* Tipo de Cuenta (Pills) */}
                <Text style={[styles.sectionTitle, theme.typography.label, { color: theme.customColors.textSecondary }]}>
                  TIPO DE CUENTA
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                  {ACCOUNT_TYPES.map((t) => {
                    const isSelected = accountType === t.type;
                    const isDisabled = currency !== 'COP' && t.type !== 'investment';
                    return (
                      <Pressable
                        key={t.type}
                        disabled={isDisabled}
                        onPress={() => handleAccountTypeChange(t.type)}
                        style={[
                          styles.typePill,
                          {
                            borderColor: isSelected ? theme.colors.primary : theme.colors.outline + '30',
                            backgroundColor: isSelected ? theme.colors.primary + '15' : theme.colors.surface,
                            opacity: isDisabled ? 0.35 : 1,
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={t.icon as any}
                          size={18}
                          color={isSelected ? theme.colors.primary : theme.customColors.textSecondary}
                          style={{ marginRight: 6 }}
                        />
                        <Text
                          style={{
                            fontSize: 13,
                            color: isSelected ? theme.colors.primary : theme.colors.onSurface,
                            fontWeight: isSelected ? '700' : '500',
                          }}
                        >
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Ícono de Cuenta (Catálogo Embebido) */}
                <Text style={[styles.sectionTitle, theme.typography.label, { color: theme.customColors.textSecondary }]}>
                  ÍCONO DE CUENTA
                </Text>
                <AccountIconPicker
                  selectedIcon={accountIcon}
                  onSelectIcon={(iconId) => {
                    setIsManualIcon(true);
                    setAccountIcon(iconId);
                  }}
                  accentColor={activeColor}
                />

                {/* Color de Marca */}
                <Text style={[styles.sectionTitle, theme.typography.label, { color: theme.customColors.textSecondary }]}>
                  COLOR DE MARCA
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                  {BRAND_COLORS.map((c) => {
                    const isSelected = accountColor.toLowerCase() === c.color.toLowerCase();
                    return (
                      <Pressable
                        key={c.color}
                        onPress={() => {
                          triggerHaptic();
                          setAccountColor(c.color);
                        }}
                        style={[
                          styles.colorCircle,
                          {
                            backgroundColor: c.color,
                            borderColor: isSelected ? theme.colors.primary : '#FFFFFF',
                            borderWidth: isSelected ? 3 : 1,
                          },
                        ]}
                      >
                        {isSelected && <MaterialCommunityIcons name="check" size={16} color="#FFFFFF" />}
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Saldo Inicial */}
                {!editingAccount && (
                  <ZenAmountInput
                    label={`Saldo Inicial (${currency === 'COP' ? '$ COP' : `${currency} (${currency === 'USD' ? 'US$' : currency === 'EUR' ? '€' : currency})`})`}
                    value={initialBalanceInput}
                    onChangeFormatted={setInitialBalanceInput}
                    numpadTitle="Saldo Inicial"
                    allowNegative
                    placeholder="0"
                    style={styles.input}
                    disabled={isSaving}
                  />
                )}

                {/* Campos para Tarjeta de Crédito */}
                {accountType === 'credit_card' && (
                  <View style={styles.fieldsGroup}>
                    <TextInput
                      label="Día de corte de facturación (1 - 31)"
                      value={closingDay}
                      onChangeText={(txt) => setClosingDay(txt.replace(/[^0-9]/g, ''))}
                      mode="outlined"
                      keyboardType="numeric"
                      placeholder="15"
                      style={styles.input}
                      disabled={isSaving}
                    />
                    <TextInput
                      label="Día límite de pago (1 - 31)"
                      value={paymentDay}
                      onChangeText={(txt) => setPaymentDay(txt.replace(/[^0-9]/g, ''))}
                      mode="outlined"
                      keyboardType="numeric"
                      placeholder="2"
                      style={styles.input}
                      disabled={isSaving}
                    />
                  </View>
                )}

                {/* Campos para Préstamo */}
                {['loan', 'mortgage'].includes(accountType) && (
                  <TextInput
                    label="Día de pago de la cuota (1 - 31)"
                    value={paymentDay}
                    onChangeText={(txt) => setPaymentDay(txt.replace(/[^0-9]/g, ''))}
                    mode="outlined"
                    keyboardType="numeric"
                    placeholder="5"
                    style={styles.input}
                    disabled={isSaving}
                  />
                )}

                {/* Toggle Cuenta Privada */}
                <View style={[styles.switchRow, { borderColor: theme.colors.outline + '20' }]}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={[theme.typography.body, { fontWeight: '600', color: theme.colors.onSurface }]}>
                      Cuenta Privada 🙈
                    </Text>
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                      Ocultar del patrimonio familiar (solo visible para ti)
                    </Text>
                  </View>
                  <Switch value={isPrivate} onValueChange={setIsPrivate} color={theme.colors.primary} disabled={isSaving} />
                </View>

                {/* Toggle Cuenta Principal / Favorita */}
                <View style={[styles.switchRow, { borderColor: theme.colors.outline + '20' }]}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={[theme.typography.body, { fontWeight: '600', color: theme.colors.onSurface }]}>
                      Cuenta Principal ⭐
                    </Text>
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                      Preseleccionada automáticamente al registrar gastos y facturas
                    </Text>
                  </View>
                  <Switch value={isDefault} onValueChange={setIsDefault} color="#F59E0B" disabled={isSaving} />
                </View>

                <View style={{ height: 8 }} />
              </ScrollView>

              {/* Footer fijo */}
              <View style={{ borderTopWidth: 1, borderTopColor: theme.colors.outline + '15', paddingTop: 12, marginTop: 4 }}>
                <Button
                  mode="contained"
                  onPress={handleSave}
                  loading={isSaving}
                  disabled={isSaving || !accountName.trim()}
                  buttonColor={theme.colors.primary}
                  style={styles.saveBtn}
                  contentStyle={{ paddingVertical: 6 }}
                >
                  {editingAccount ? 'Guardar Cambios' : 'Crear Cuenta'}
                </Button>
              </View>
            </Surface>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: Platform.OS === 'web' ? 'center' : 'flex-end',
    alignItems: Platform.OS === 'web' ? 'center' : 'stretch',
    padding: Platform.OS === 'web' ? 20 : 0,
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderBottomLeftRadius: Platform.OS === 'web' ? 24 : 0,
    borderBottomRightRadius: Platform.OS === 'web' ? 24 : 0,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 620 : '100%',
    maxHeight: Platform.OS === 'web' ? ('85vh' as any) : '90%',
    paddingHorizontal: 20,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  dragHandleContainer: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  dragHandle: {
    width: 40,
    height: 5,
    borderRadius: 3,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  headerIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    paddingBottom: 24,
  },
  sectionTitle: {
    marginBottom: 8,
  },
  input: {
    marginBottom: 14,
  },
  currencyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  currencyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  typePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    marginRight: 8,
  },
  colorCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fieldsGroup: {
    gap: 2,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderTopWidth: 1,
    marginTop: 8,
    marginBottom: 16,
  },
  errorBanner: {
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  saveBtn: {
    borderRadius: 14,
    marginTop: 8,
  },
});
