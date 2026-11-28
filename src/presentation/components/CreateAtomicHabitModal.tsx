/**
 * ZenMoney — CreateAtomicHabitModal
 *
 * Modal interactivo que asiste al usuario en la traducción de un presupuesto mensual
 * hacia un hábito atómico concreto con micro-reglas (tope por ocasión, día sin gasto, frecuencia).
 */

import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, Modal, TouchableWithoutFeedback, Platform } from 'react-native';
import { Surface, Text, TextInput, Button, SegmentedButtons, HelperText, IconButton } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/src/presentation/theme';
import { AtomicHabitType, CueTime } from '@/src/domain/entities/AtomicHabit';
import { CreateAtomicHabit } from '@/src/domain/usecases/CreateAtomicHabit';
import { formatThousandsInput, parseFormattedAmount } from '@/src/domain/utils/financialMath';
import { ZenAmountInput } from './ZenAmountInput';

interface CreateAtomicHabitModalProps {
  visible: boolean;
  budgetId: string;
  categoryId: string;
  categoryName: string;
  monthlyLimit: number;
  onDismiss: () => void;
  onHabitCreated: (habit: ReturnType<typeof CreateAtomicHabit.execute>) => void;
}

export const CreateAtomicHabitModal: React.FC<CreateAtomicHabitModalProps> = ({
  visible,
  budgetId,
  categoryId,
  categoryName,
  monthlyLimit,
  onDismiss,
  onHabitCreated,
}) => {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  const [title, setTitle] = useState('');
  const [type, setType] = useState<AtomicHabitType>('cap_per_occasion');
  const [amountStr, setAmountStr] = useState('');
  const [timeOfDayCue, setTimeOfDayCue] = useState<CueTime>('evening');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    setError(null);
    try {
      const parsedAmount = parseFormattedAmount(amountStr) || 0;

      const ruleConfig = type === 'cap_per_occasion'
        ? { maxCapPerOccasion: parsedAmount }
        : type === 'no_spend_day'
        ? { noSpendDayOfWeek: 2 } // Martes por defecto
        : { dailyAllowance: parsedAmount };

      const habit = CreateAtomicHabit.execute({
        budgetId,
        categoryId,
        title: title || `Hábito de ${categoryName}`,
        type,
        ruleConfig,
        suggestedActionAmount: parsedAmount > 0 ? parsedAmount : undefined,
        timeOfDayCue,
        isEnabled: true,
      });

      onHabitCreated(habit);
      onDismiss();
    } catch (err: any) {
      setError(err.message || 'Error al crear hábito');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onDismiss}>
      <TouchableWithoutFeedback onPress={onDismiss}>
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
                  <View style={[styles.headerIconBadge, { backgroundColor: theme.colors.primaryContainer }]}>
                    <MaterialCommunityIcons name="lightning-bolt" size={22} color={theme.colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[theme.typography.h3, { color: theme.colors.onSurface, fontWeight: '700' }]}>
                      Convertir en Hábito
                    </Text>
                    <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]} numberOfLines={1}>
                      {categoryName} • Límite: ${Math.round(monthlyLimit).toLocaleString('es-CO')}
                    </Text>
                  </View>
                </View>
                <IconButton icon="close" size={20} onPress={onDismiss} style={{ margin: 0 }} />
              </View>

              <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                {/* Tipo de Regla Atómica */}
                <Text style={[styles.sectionTitle, theme.typography.label, { color: theme.customColors.textSecondary }]}>
                  TIPO DE MICRO-REGLA
                </Text>
                <SegmentedButtons
                  value={type}
                  onValueChange={(val) => setType(val as AtomicHabitType)}
                  buttons={[
                    { value: 'cap_per_occasion', label: 'Tope Salida' },
                    { value: 'no_spend_day', label: 'Día Cero' },
                    { value: 'daily_allowance', label: 'Cuota Diaria' },
                  ]}
                  style={{ marginBottom: 16 }}
                />

                <TextInput
                  label="Nombre del Hábito (ej. Almuerzos de oficina)"
                  value={title}
                  onChangeText={setTitle}
                  mode="outlined"
                  style={styles.input}
                />

                {type !== 'no_spend_day' && (
                  <ZenAmountInput
                    label={type === 'cap_per_occasion' ? 'Tope máximo por ocasión ($)' : 'Monto diario ($)'}
                    value={amountStr}
                    onChangeFormatted={setAmountStr}
                    numpadTitle={type === 'cap_per_occasion' ? 'Tope por ocasión' : 'Monto diario'}
                    placeholder="50.000"
                    style={styles.input}
                  />
                )}

                {/* Momento de Disparo (Cue) */}
                <Text style={[styles.sectionTitle, theme.typography.label, { color: theme.customColors.textSecondary }]}>
                  MOMENTO DEL RECORDATORIO
                </Text>
                <SegmentedButtons
                  value={timeOfDayCue}
                  onValueChange={(val) => setTimeOfDayCue(val as CueTime)}
                  buttons={[
                    { value: 'morning', label: 'Mañana' },
                    { value: 'afternoon', label: 'Tarde' },
                    { value: 'evening', label: 'Noche' },
                  ]}
                  style={{ marginBottom: 8 }}
                />

                {error && <HelperText type="error" visible>{error}</HelperText>}
              </ScrollView>

              {/* Footer fijo */}
              <View style={[styles.actions, { borderTopWidth: 1, borderTopColor: theme.colors.outline + '15', paddingTop: 12, marginTop: 4 }]}>
                <Button
                  mode="outlined"
                  onPress={onDismiss}
                  textColor={theme.customColors.textSecondary}
                  style={{ borderRadius: 12, borderColor: theme.colors.outline + '40' }}
                >
                  Cancelar
                </Button>
                <Button
                  mode="contained"
                  buttonColor={theme.colors.primary}
                  onPress={handleSubmit}
                  style={{ borderRadius: 14, flex: 1 }}
                  contentStyle={{ paddingVertical: 4 }}
                >
                  Guardar Hábito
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
    paddingBottom: 16,
  },
  sectionTitle: {
    marginBottom: 8,
  },
  input: {
    marginBottom: 14,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
