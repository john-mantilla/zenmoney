/**
 * ZenMoney — ZenBottomSheet
 *
 * Contenedor estándar de Bottom Sheet para móvil (anclado abajo con statusBarTranslucent)
 * y modal centrado en Web, con drag handle, cabecera con icono tonal y footer fijo opcional.
 */

import React from 'react';
import { View, StyleSheet, Modal, TouchableWithoutFeedback, ScrollView, Platform } from 'react-native';
import { Surface, Text, IconButton } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/src/presentation/theme';

export interface ZenBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: string;
  iconColor?: string;
  iconBgColor?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: number;
}

export const ZenBottomSheet: React.FC<ZenBottomSheetProps> = ({
  visible,
  onClose,
  title,
  subtitle,
  icon = 'shape-outline',
  iconColor,
  iconBgColor,
  footer,
  children,
  maxWidth = 560,
}) => {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  const resolvedIconColor = iconColor || theme.colors.primary;
  const resolvedIconBg = iconBgColor || theme.colors.primaryContainer;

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
                  maxWidth: Platform.OS === 'web' ? maxWidth : '100%',
                  paddingBottom: Math.max(insets.bottom, 20),
                },
              ]}
              elevation={5}
            >
              {/* Drag Handle */}
              <View style={styles.dragHandleContainer}>
                <View style={[styles.dragHandle, { backgroundColor: theme.colors.outline + '40' }]} />
              </View>

              {/* Header */}
              <View style={styles.headerRow}>
                <View style={styles.headerTitleContainer}>
                  <View style={[styles.headerIconBadge, { backgroundColor: resolvedIconBg }]}>
                    <MaterialCommunityIcons name={icon as any} size={22} color={resolvedIconColor} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[theme.typography.h3, { color: theme.colors.onSurface, fontWeight: '700' }]} numberOfLines={1}>
                      {title}
                    </Text>
                    {subtitle ? (
                      <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]} numberOfLines={1}>
                        {subtitle}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <IconButton icon="close" size={20} onPress={onClose} style={{ margin: 0 }} />
              </View>

              <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {children}
              </ScrollView>

              {footer ? (
                <View style={[styles.footer, { borderTopColor: theme.colors.outline + '15' }]}>
                  {footer}
                </View>
              ) : null}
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
    marginBottom: 14,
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
    paddingBottom: 12,
  },
  footer: {
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 4,
  },
});
