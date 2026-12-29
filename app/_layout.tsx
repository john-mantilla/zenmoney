/**
 * ZenMoney — Root Layout & Session Router
 *
 * Configura la inicialización de la sesión de Supabase Auth, carga las fuentes,
 * provee los temas de UI y gestiona la redirección inteligente.
 */

import React, { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { PaperProvider } from 'react-native-paper';
import { useColorScheme, ActivityIndicator, View, StyleSheet, Platform, LogBox, AppState } from 'react-native';
import * as QuickActions from 'expo-quick-actions';
import { useQuickActionRouting } from 'expo-quick-actions/router';
import { useAuthStore } from '@/src/infrastructure/auth/authStore';
import { lightTheme, darkTheme } from '@/src/presentation/theme';
import { AppAlertProvider } from '@/src/presentation/services/AppAlert';
import { LocalDatabase } from '@/src/data/local/LocalDatabase';
import NetInfo from '@react-native-community/netinfo';
import { SyncService } from '@/src/infrastructure/services/SyncService';
import { SyncRealtimeService } from '@/src/infrastructure/services/SyncRealtimeService';
import { NotificationNavigationService } from '@/src/infrastructure/services/NotificationNavigationService';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/src/infrastructure/state/queryClient';
import { AppErrorBoundary } from '@/src/presentation/components';

// Ocultar advertencias inocuas de React Web para librerías nativas de gráficos
if (Platform.OS === 'web') {
  LogBox.ignoreLogs([
    'Unknown event handler property',
    'Received `false` for a non-boolean attribute',
    'collapsable',
  ]);
  
  // Suprimir el mensaje directamente de la consola de Expo/Terminal
  const originalConsoleError = console.error;
  console.error = (...args: any[]) => {
    if (
      typeof args[0] === 'string' &&
      (args[0].includes('Unknown event handler property') ||
        args[0].includes('collapsable') ||
        args[0].includes('non-boolean attribute'))
    ) {
      return;
    }
    originalConsoleError(...args);
  };
}

// Mantener el splash screen visible únicamente en plataformas nativas mientras se cargan los recursos
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
} else if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  // Limpiar preventivamente service workers obsoletos para evitar caché fantasma en PWA/Web
  navigator.serviceWorker.getRegistrations().then(registrations => {
    for (const registration of registrations) {
      registration.unregister();
    }
  }).catch(() => {});
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  useEffect(() => {
    if (fontError) {
      if (Platform.OS === 'web') {
        // En Web, fontfaceobserver puede exceder 12s en frío; no bloquear el renderizado
        console.warn('[Fonts Web Timeout/Error]:', fontError.message);
      } else {
        throw fontError;
      }
    }
  }, [fontError]);

  if (!fontsLoaded && !(Platform.OS === 'web' && fontError)) {
    return null;
  }

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const segments = useSegments();

  const { initialize, isInitialized, isAuthenticated, hasAccounts, userProfile } = useAuthStore();

  // Atajo de app (mantener presionado el ícono): salta directo al registro de gasto,
  // sin pasar por abrir el Dashboard primero. Android lo puede fijar en el home screen;
  // en iOS solo vive en el menú de mantener presionado (no hay "widgets" reales sin Swift).
  useQuickActionRouting();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    QuickActions.setItems([
      {
        id: 'add_expense',
        title: 'Registrar Gasto',
        subtitle: 'Voz o manual',
        icon: 'add_expense',
        params: { href: '/transaction/new' },
      },
      {
        id: 'scan_receipt',
        title: '📷 Escanear Recibo',
        subtitle: 'Foto con IA (OCR)',
        icon: 'scan_receipt',
        params: { href: '/transaction/new?action=camera' },
      },
    ]);
  }, []);

  // 1. Inicializar Base de Datos Local y Auth al arrancar
  useEffect(() => {
    const initApp = async () => {
      if (Platform.OS !== 'web') {
        try {
          await LocalDatabase.init();
          console.log('[SQLite] Local database initialized successfully.');
        } catch (err) {
          console.error('[SQLite] Error initializing database:', err);
        }
      }
      await initialize();
      // Si hay internet al arrancar, ejecutar sincronización bidireccional en segundo plano
      SyncService.fullSync()
        .then(() => {
          if (Platform.OS === 'android') {
            const { BudgetSyncHelper } = require('@/src/infrastructure/services/BudgetSyncHelper');
            BudgetSyncHelper.syncMonthlyBudget().catch(() => {});
          }
        })
        .catch(err => {
          console.warn('[Sync] Background initial sync error:', err);
          if (Platform.OS === 'android') {
            const { BudgetSyncHelper } = require('@/src/infrastructure/services/BudgetSyncHelper');
            BudgetSyncHelper.syncMonthlyBudget().catch(() => {});
          }
        });
    };
    initApp();
  }, []);

  // 2. Suscribir sincronizador al recuperar conexión a internet y periódico cada 5 min
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      if (state.isConnected && state.isInternetReachable !== false) {
        console.log('[NetInfo] Connection restored. Triggering full sync...');
        SyncService.fullSync().catch(err => {
          console.error('[NetInfo] Full sync on connection restored failed:', err);
        });
      }
    });

    const interval = setInterval(() => {
      SyncService.fullSync().catch(err => {
        console.warn('[Sync] Periodic background sync warning:', err);
      });
    }, 5 * 60 * 1000);

    // Al volver de segundo plano en Android/iOS, sincronizar inmediatamente para no mostrar caché viejo
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && Platform.OS !== 'web') {
        SyncService.fullSync().catch(err => {
          console.warn('[AppState] Full sync on resume failed:', err);
        });
      }
    });

    return () => {
      unsubscribe();
      clearInterval(interval);
      appStateSub.remove();
    };
  }, []);

  // 2b. Suscripción permanente a Supabase Realtime para reflejar cambios de la Web en segundos
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (isInitialized && isAuthenticated && userProfile?.familyGroupId) {
      SyncRealtimeService.start(userProfile.familyGroupId);
    } else {
      SyncRealtimeService.stop();
    }
    return () => {
      SyncRealtimeService.stop();
    };
  }, [isInitialized, isAuthenticated, userProfile?.familyGroupId]);

  // Ocultar Splash Screen una vez inicializado (solo en plataformas nativas)
  useEffect(() => {
    if (isInitialized && Platform.OS !== 'web') {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isInitialized]);

  // 3. Sistema de Redirección Automática (Router Guardia)
  useEffect(() => {
    if (!isInitialized) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!isAuthenticated) {
      // Redirigir a login si no está autenticado y no está en la sección de auth
      if (!inAuthGroup) {
        router.replace('/(auth)/login');
      }
    } else {
      // Si está autenticado:
      if (!hasAccounts) {
        // Obligatorio ir al onboarding si no tiene cuentas configuradas
        if (segments[1] !== 'onboarding') {
          router.replace('/(auth)/onboarding');
        }
      } else {
        // Si ya tiene todo configurado y está en auth, enviarlo a las tabs principales
        if (inAuthGroup) {
          router.replace('/(tabs)');
        }
      }
    }
  }, [isInitialized, isAuthenticated, hasAccounts, segments]);

  // 3.1. Escuchar respuestas a notificaciones locales/push para navegar a la pantalla objetivo
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || !hasAccounts) return;

    return NotificationNavigationService.subscribe((route) => {
      router.push(route as any);
    });
  }, [isInitialized, isAuthenticated, hasAccounts, router]);

  // Pantalla de carga sutil mientras se inicializa el estado global de la app
  if (!isInitialized) {
    const theme = colorScheme === 'dark' ? darkTheme : lightTheme;
    return (
      <View style={[styles.loadingContainer, { backgroundColor: theme.colors.background }]}>
        <ActivityIndicator size="small" color={theme.colors.primary} />
      </View>
    );
  }

  // Cargar el tema correspondiente
  const currentTheme = colorScheme === 'dark' ? darkTheme : lightTheme;

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <PaperProvider theme={currentTheme}>
          <AppAlertProvider />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(auth)" options={{ headerShown: false }} />
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen
              name="assistant"
              options={{
                presentation: 'modal',
                animation: 'slide_from_bottom',
              }}
            />
          </Stack>
        </PaperProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
