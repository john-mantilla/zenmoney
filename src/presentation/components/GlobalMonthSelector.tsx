import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Modal, TouchableWithoutFeedback, Platform } from 'react-native';
import { Text, IconButton, Surface, Button } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useDateStore } from '@/src/infrastructure/state/useDateStore';
import { useAppTheme } from '@/src/presentation/theme';

const MONTH_NAMES_SHORT = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

export const GlobalMonthSelector = () => {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { selectedYear, selectedMonth, prevMonth, nextMonth, setMonth, resetToCurrent } = useDateStore();

  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerYear, setPickerYear] = useState(selectedYear);

  const now = new Date();
  const currentRealYear = now.getFullYear();
  const currentRealMonth = now.getMonth() + 1;
  const isAlreadyCurrent = selectedYear === currentRealYear && selectedMonth === currentRealMonth;

  const triggerHaptic = () => {
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    }
  };

  const openPicker = () => {
    triggerHaptic();
    setPickerYear(selectedYear);
    setPickerVisible(true);
  };

  const handleSelectMonth = (monthIndex: number) => {
    triggerHaptic();
    setMonth(pickerYear, monthIndex);
    setPickerVisible(false);
  };

  const handleResetToCurrent = () => {
    triggerHaptic();
    resetToCurrent();
    setPickerVisible(false);
  };

  return (
    <>
      <View style={styles.container}>
        <IconButton
          icon="chevron-left"
          size={20}
          onPress={prevMonth}
          iconColor={theme.colors.onSurface}
          style={styles.iconButton}
          accessibilityLabel="Mes anterior"
        />
        <TouchableOpacity
          onPress={openPicker}
          activeOpacity={0.7}
          style={styles.labelButton}
          accessibilityRole="button"
          accessibilityLabel={`Seleccionar mes y año, actual ${MONTH_NAMES_SHORT[selectedMonth - 1]} ${selectedYear}`}
        >
          <Text style={[styles.text, theme.typography.body, { color: theme.colors.onSurface, fontWeight: '700' }]}>
            {MONTH_NAMES_SHORT[selectedMonth - 1]} {selectedYear}
          </Text>
          <MaterialCommunityIcons
            name="chevron-down"
            size={14}
            color={theme.customColors.textSecondary}
            style={{ marginLeft: 2 }}
          />
        </TouchableOpacity>
        <IconButton
          icon="chevron-right"
          size={20}
          onPress={nextMonth}
          iconColor={theme.colors.onSurface}
          style={styles.iconButton}
          accessibilityLabel="Mes siguiente"
        />
      </View>

      <Modal
        visible={pickerVisible}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setPickerVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setPickerVisible(false)}>
          <View style={styles.backdrop}>
            <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
              <Surface
                style={[
                  styles.sheetCard,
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

                {/* Header */}
                <View style={styles.sheetHeader}>
                  <View style={styles.headerTitleRow}>
                    <View style={[styles.headerIconBadge, { backgroundColor: theme.colors.primary + '18' }]}>
                      <MaterialCommunityIcons name="calendar-month-outline" size={22} color={theme.colors.primary} />
                    </View>
                    <View>
                      <Text style={[theme.typography.h3, { color: theme.colors.onSurface, fontWeight: '700' }]}>
                        Seleccionar Período
                      </Text>
                      <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                        Salta directo a cualquier mes y año
                      </Text>
                    </View>
                  </View>
                  <IconButton icon="close" size={20} onPress={() => setPickerVisible(false)} style={{ margin: 0 }} />
                </View>

                {/* Selector de Año */}
                <View style={[styles.yearRow, { backgroundColor: theme.colors.surfaceVariant + '50' }]}>
                  <IconButton
                    icon="chevron-left"
                    size={22}
                    onPress={() => {
                      triggerHaptic();
                      setPickerYear((y) => y - 1);
                    }}
                    iconColor={theme.colors.onSurface}
                  />
                  <Text style={[theme.typography.h3, { color: theme.colors.onSurface, fontWeight: '800' }]}>
                    {pickerYear}
                  </Text>
                  <IconButton
                    icon="chevron-right"
                    size={22}
                    onPress={() => {
                      triggerHaptic();
                      setPickerYear((y) => y + 1);
                    }}
                    iconColor={theme.colors.onSurface}
                  />
                </View>

                {/* Grilla 3x4 de Meses */}
                <View style={styles.monthGrid}>
                  {MONTH_NAMES_SHORT.map((label, idx) => {
                    const monthNum = idx + 1;
                    const isSelected = pickerYear === selectedYear && monthNum === selectedMonth;
                    const isTodayMonth = pickerYear === currentRealYear && monthNum === currentRealMonth;

                    return (
                      <TouchableOpacity
                        key={label}
                        activeOpacity={0.75}
                        onPress={() => handleSelectMonth(monthNum)}
                        style={[
                          styles.monthCell,
                          {
                            backgroundColor: isSelected
                              ? theme.colors.primary
                              : theme.colors.surfaceVariant + '35',
                            borderColor: isSelected
                              ? theme.colors.primary
                              : isTodayMonth
                              ? theme.colors.primary + '70'
                              : theme.colors.outline + '25',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            theme.typography.body,
                            {
                              fontWeight: isSelected || isTodayMonth ? '700' : '600',
                              color: isSelected
                                ? '#FFFFFF'
                                : isTodayMonth
                                ? theme.colors.primary
                                : theme.colors.onSurface,
                            },
                          ]}
                        >
                          {label}
                        </Text>
                        {isTodayMonth && !isSelected && (
                          <View style={[styles.todayDot, { backgroundColor: theme.colors.primary }]} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Atajo rápido al mes actual */}
                <View style={styles.footerRow}>
                  <Button
                    mode="outlined"
                    icon="calendar-today"
                    onPress={handleResetToCurrent}
                    disabled={isAlreadyCurrent}
                    style={{ flex: 1, borderRadius: 14 }}
                  >
                    Ir al mes actual ({MONTH_NAMES_SHORT[currentRealMonth - 1]} {currentRealYear})
                  </Button>
                </View>
              </Surface>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  iconButton: {
    margin: 0,
  },
  labelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 10,
  },
  text: {
    textAlign: 'center',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 500,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderBottomLeftRadius: Platform.OS === 'web' ? 24 : 0,
    borderBottomRightRadius: Platform.OS === 'web' ? 24 : 0,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  dragHandleContainer: {
    alignItems: 'center',
    marginBottom: 8,
  },
  dragHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 14,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 16,
  },
  monthCell: {
    width: '22.5%',
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    marginTop: 4,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
