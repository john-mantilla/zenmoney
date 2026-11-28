/**
 * ZenMoney — Entrenador Financiero & Galería de Insignias (Coach Screen)
 *
 * Espacio de entrenamiento financiero basado en Hábitos Atómicos (James Clear).
 * Permite visualizar el avance de micro-desafíos de 7 días, explorar próximas metas
 * y coleccionar las insignias ganadas por logros reales (Impeccable.style design).
 */

import React, { useCallback, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Platform, RefreshControl } from 'react-native';
import { Text, Surface, IconButton, ActivityIndicator, Button } from 'react-native-paper';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '@/src/presentation/theme';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChallengeCard, MicroCelebrationModal } from '@/src/presentation/components';
import { Evaluate7DayChallenge } from '@/src/domain/usecases/Evaluate7DayChallenge';
import { Challenge } from '@/src/domain/entities/Challenge';
import { HybridTransactionRepository } from '@/src/data/repositories/HybridTransactionRepository';
import { HybridChallengeRepository } from '@/src/data/repositories/HybridChallengeRepository';
import { HybridCategoryRepository } from '@/src/data/repositories/HybridCategoryRepository';
import { HybridAccountRepository } from '@/src/data/repositories/HybridAccountRepository';
import { HybridBudgetRepository } from '@/src/data/repositories/HybridBudgetRepository';
import { HybridBadgeRepository } from '@/src/data/repositories/HybridBadgeRepository';
import { useAuthStore } from '@/src/infrastructure/auth/authStore';
import { hapticSuccess, hapticLight } from '@/src/infrastructure/utils/haptics';
import { getLocalDateString } from '@/src/domain/utils/dateUtils';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { EvaluateBadges, BadgeItem } from '@/src/domain/usecases/EvaluateBadges';

export default function CoachScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { userProfile } = useAuthStore();

  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [selectedBadge, setSelectedBadge] = useState<BadgeItem | null>(null);
  const [showChallengeModal, setShowChallengeModal] = useState(false);
  const [badges, setBadges] = useState<BadgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadCoachData = useCallback(async (forceRefresh = false) => {
    try {
      setLoadError(null);
      const todayStr = getLocalDateString();
      const ninetyDaysAgo = new Date();
      ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
      const startDateStr = getLocalDateString(ninetyDaysAgo);

      const transactionRepo = new HybridTransactionRepository();
      const challengeRepo = new HybridChallengeRepository();
      const categoryRepo = new HybridCategoryRepository();
      const accountRepo = new HybridAccountRepository();
      const budgetRepo = new HybridBudgetRepository();
      const badgeRepo = new HybridBadgeRepository();

      const preferCache = !forceRefresh;

      const [allTxs, customChallenges, categories, accounts, budgets, persistedUnlocks] = await Promise.all([
        transactionRepo.getAll(
          {
            startDate: startDateStr,
            endDate: todayStr,
            status: 'confirmed',
          },
          preferCache
        ),
        challengeRepo.getAll(),
        categoryRepo.getAll(true, preferCache),
        accountRepo.getAll(preferCache),
        budgetRepo.getAll(preferCache),
        badgeRepo.getValidUnlocks(todayStr),
      ]);

      const userTxs = userProfile
        ? allTxs.filter((tx) => tx.createdByUserId === userProfile.id)
        : allTxs;

      const activeCustom = customChallenges.find((c) => c.status === 'active');
      let resolvedChallenge: Challenge;

      if (activeCustom) {
        resolvedChallenge = Evaluate7DayChallenge.evaluateChallenge(
          activeCustom,
          userTxs,
          todayStr,
          userProfile?.id
        );
        if (
          resolvedChallenge.status !== activeCustom.status ||
          resolvedChallenge.completedDays !== activeCustom.completedDays
        ) {
          await challengeRepo.update(activeCustom.id, {
            days: resolvedChallenge.days,
            completedDays: resolvedChallenge.completedDays,
            status: resolvedChallenge.status,
          });
        }
      } else {
        resolvedChallenge = Evaluate7DayChallenge.execute(userTxs, todayStr, userProfile?.id);
      }

      setChallenge(resolvedChallenge);
      const evaluatedBadges = EvaluateBadges.execute(userTxs, resolvedChallenge, {
        allTxs,
        categories,
        accounts,
        budgetsCount: budgets.length,
        referenceDateStr: todayStr,
        persistedUnlocks,
      });
      setBadges(evaluatedBadges);
      await badgeRepo.syncUnlockedBadges(evaluatedBadges, todayStr);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'No pudimos cargar tu progreso de entrenamiento.';
      setLoadError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userProfile]);

  useFocusEffect(
    useCallback(() => {
      loadCoachData(false);
    }, [loadCoachData])
  );

  const onRefresh = useCallback(() => {
    hapticLight();
    setRefreshing(true);
    loadCoachData(true);
  }, [loadCoachData]);

  const handleBadgePress = (badge: BadgeItem) => {
    hapticLight();
    if (badge.unlocked) {
      hapticSuccess();
      setSelectedBadge(badge);
    }
  };

  const handleChallengePress = () => {
    if (!challenge) return;
    hapticSuccess();
    setShowChallengeModal(true);
  };

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {/* Cabecera del Entrenador */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.colors.surface,
            borderBottomColor: theme.colors.outline + '30',
            paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 44 : 12),
          },
        ]}
      >
        <IconButton icon="chevron-down" size={26} onPress={() => router.back()} />
        <View style={{ alignItems: 'center' }}>
          <Text style={[styles.headerTitle, theme.typography.h3, { color: theme.colors.onSurface }]}>
            Entrenador Financiero
          </Text>
          <Text style={[theme.typography.caption, { color: theme.customColors.textSecondary }]}>
            Hábitos Atómicos & Insignias
          </Text>
        </View>
        <View style={styles.headerRightBadge}>
          <MaterialCommunityIcons name="trophy-award" size={20} color={theme.colors.primary} />
          <Text style={[theme.typography.caption, { fontWeight: '700', color: theme.colors.primary }]}>
            {unlockedCount}/{badges.length}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
          />
        }
      >
        {/* Banner Motivacional Hero con Gradiente */}
        <Surface style={[styles.heroCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
          <LinearGradient
            colors={[theme.colors.primary + '18', theme.colors.primary + '05']}
            style={styles.heroGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
          >
            <View style={styles.heroRow}>
              <View style={[styles.heroIconBadge, { backgroundColor: theme.colors.primary }]}>
                <MaterialCommunityIcons name="trophy" size={26} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[theme.typography.h3, { fontWeight: '800', color: theme.colors.onSurface }]}>
                  Gimnasio Financiero
                </Text>
                <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary, marginTop: 4, lineHeight: 18 }]}>
                  Micro-desafíos de 7 días basados en victorias de dinero real. Desarrolla hábitos duraderos sin presiones.
                </Text>
              </View>
            </View>
          </LinearGradient>
        </Surface>

        {loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary, marginTop: 12 }]}>
              Evaluando tu racha, desafíos e insignias...
            </Text>
          </View>
        ) : loadError ? (
          <Surface style={[styles.errorCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.error + '40' }]} elevation={1}>
            <MaterialCommunityIcons name="alert-circle-outline" size={32} color={theme.colors.error} />
            <Text style={[theme.typography.body, { color: theme.colors.onSurface, fontWeight: '700', marginTop: 8, textAlign: 'center' }]}>
              No pudimos cargar tu entrenamiento
            </Text>
            <Text style={[theme.typography.bodySmall, { color: theme.customColors.textSecondary, marginTop: 4, textAlign: 'center' }]}>
              {loadError}
            </Text>
            <Button
              mode="contained"
              onPress={() => {
                setLoading(true);
                loadCoachData(true);
              }}
              style={{ marginTop: 14, borderRadius: 12 }}
            >
              Reintentar
            </Button>
          </Surface>
        ) : (
          <>
            {/* ─── SECCIÓN 1: DESAFÍO ACTIVO DE 7 DÍAS ──────────────────────────── */}
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, theme.typography.h3, { color: theme.colors.onSurface }]}>
                🔥 Desafío Activo de la Semana
              </Text>
            </View>
            {challenge && <ChallengeCard challenge={challenge} onPress={handleChallengePress} />}

            {/* ─── SECCIÓN 2: GALERÍA DE INSIGNIAS GANADAS ───────────────────────── */}
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, theme.typography.h3, { color: theme.colors.onSurface }]}>
                🏆 Insignias y Logros
              </Text>
              <Text style={[theme.typography.caption, { color: theme.colors.primary, fontWeight: '700' }]}>
                {unlockedCount} de {badges.length} desbloqueadas
              </Text>
            </View>

            <View style={styles.badgesGrid}>
              {badges.map((badge) => {
                return (
                  <Pressable
                    key={badge.id}
                    onPress={() => handleBadgePress(badge)}
                    style={styles.badgeWrapper}
                  >
                    <Surface
                      style={[
                        styles.badgeCard,
                        {
                          backgroundColor: theme.colors.surface,
                          borderColor: badge.unlocked ? badge.color + '60' : theme.colors.outline + '20',
                          opacity: badge.unlocked ? 1 : 0.6,
                        },
                      ]}
                      elevation={badge.unlocked ? 2 : 0}
                    >
                      <View
                        style={[
                          styles.badgeIconCircle,
                          { backgroundColor: badge.unlocked ? badge.color + '20' : theme.colors.surfaceVariant + '80' },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={(badge.icon as any) || 'trophy'}
                          size={26}
                          color={badge.unlocked ? badge.color : theme.customColors.textTertiary}
                        />
                      </View>

                      <Text style={[styles.badgeTitle, theme.typography.bodySmall, { color: theme.colors.onSurface, fontWeight: '700' }]}>
                        {badge.title}
                      </Text>
                      <Text style={[styles.badgeSub, theme.typography.caption, { color: theme.customColors.textSecondary }]}>
                        {badge.subtitle}
                      </Text>

                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: badge.unlocked ? badge.color + '18' : theme.colors.surfaceVariant },
                        ]}
                      >
                        <Text style={[styles.statusPillText, theme.typography.caption, { color: badge.unlocked ? badge.color : theme.customColors.textTertiary, fontWeight: '700' }]}>
                          {badge.unlocked ? `✓ ${badge.unlockedDate || 'Logrado'}` : '🔒 Por conquistar'}
                        </Text>
                      </View>
                    </Surface>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>

      {/* Modal de Detalle de Insignia Ganada */}
      <MicroCelebrationModal
        visible={!!selectedBadge}
        onDismiss={() => setSelectedBadge(null)}
        type={selectedBadge?.category === 'savings' ? 'investment' : selectedBadge?.category === 'budget' ? 'goal' : 'streak'}
        title={`Insignia: ${selectedBadge?.title || ''}`}
        badgeText="🏆 LOGRO DESBLOQUEADO"
        description={`${selectedBadge?.subtitle || ''}. ¡Sigue acumulando victorias reales en tu día a día!`}
      />

      {/* Modal de Detalle del Desafío Activo */}
      <MicroCelebrationModal
        visible={showChallengeModal && !!challenge}
        onDismiss={() => setShowChallengeModal(false)}
        type={challenge?.status === 'completed' ? 'goal' : 'streak'}
        title={challenge?.title || 'Desafío de 7 Días'}
        badgeText={
          challenge?.status === 'completed'
            ? '🎉 RETO COMPLETADO'
            : `🔥 ${challenge?.completedDays || 0} DE ${challenge?.targetDays || 7} DÍAS`
        }
        description={
          challenge?.description ||
          'Registra al menos un movimiento diario para consolidar tu hábito financiero.'
        }
      />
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
    paddingBottom: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontWeight: '700',
  },
  headerRightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#05966915',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 840 : '100%',
    alignSelf: 'center',
  },
  heroCard: {
    borderRadius: 20,
    overflow: 'hidden',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#E5E7EB30',
  },
  heroGradient: {
    padding: 18,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionTitle: {
    fontWeight: '800',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 12,
  },
  badgesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  badgeWrapper: {
    width: Platform.OS === 'web' ? '31%' : '48%',
    minWidth: 150,
    flexGrow: 1,
  },
  badgeCard: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    flex: 1, // Allow it to fill the wrapper flexibly instead of hard 100% which breaks wrapping
  },
  badgeIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  badgeTitle: {
    textAlign: 'center',
    marginBottom: 4,
  },
  badgeSub: {
    textAlign: 'center',
    lineHeight: 15,
    marginBottom: 12,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    marginTop: 'auto',
  },
  statusPillText: {
    fontSize: 10,
  },
  stateBox: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorCard: {
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    marginTop: 12,
  },
});
