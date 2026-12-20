import { Loading } from '@/src/components/Loading';
import { APP_FONT_FAMILY } from '@/src/lib/typography';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { subscribeDialog, type DialogNotice } from '@/src/components/ui/toast';
import { ThemeProvider, useTheme } from '@/src/contexts/ThemeContext';
import { useNativeAssistantSync } from '@/src/features/notifications/useNativeAssistant';
import { useAuthInit } from '@/src/features/auth/useAuthInit';
import { useLaunchIntent } from '@/src/features/notifications/useLaunchIntent';
import { useArchiveLaunch } from '@/src/features/inbox/useArchiveLaunch';
import { useNotificationListener } from '@/src/features/notifications';
import { PlayUpdateHomeReady } from '@/src/features/playUpdate/PlayUpdateDialog';
import { store, useAppSelector } from '@/src/store/store';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 2, staleTime: 5 * 60 * 1000 },
  },
});

function InnerLayout() {
  useAuthInit();
  useNativeAssistantSync();
  const { isLoading, isAuthenticated } = useAppSelector((s) => s.auth);
  const { colors } = useTheme();
  const [notice, setNotice] = useState<DialogNotice | null>(null);
  useEffect(() => subscribeDialog(setNotice), []);

  const launchIntent = useLaunchIntent(!isLoading && isAuthenticated);
  useNotificationListener(launchIntent.receive);
  useArchiveLaunch(launchIntent.ready && notice === null);

  return (
    <>
      <StatusBar style={colors.statusBar} />
      <PlayUpdateHomeReady.Provider value={launchIntent.ready && notice === null}>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.headerBackground },
            headerTintColor: colors.text,
            headerTitleStyle: { fontFamily: APP_FONT_FAMILY, fontWeight: '600' },
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="(auth)/sign-in" options={{ title: '로그인', presentation: 'modal' }} />
          <Stack.Screen name="schedule/[id]" options={{ title: '일정 상세' }} />
          <Stack.Screen name="schedule-occurrence" options={{ title: '반복 일정 회차' }} />
          <Stack.Screen name="schedule-search" options={{ title: '전체 일정 검색' }} />
          <Stack.Screen name="inbox-agenda" options={{ title: '알림 일정 요약' }} />
          <Stack.Screen name="ai-models" options={{ headerShown: false }} />
        </Stack>
      </PlayUpdateHomeReady.Provider>
      <AppDialog
        visible={notice !== null}
        title={notice?.title ?? ''}
        message={notice?.message ?? ''}
        confirmLabel={notice?.confirmLabel}
        showCancel={Boolean(notice?.onConfirm)}
        onDismiss={() => setNotice(null)}
        onConfirm={() => {
          const callback = notice?.onConfirm;
          setNotice(null);
          callback?.();
        }}
      />
      {isLoading && <View style={StyleSheet.absoluteFill} accessibilityViewIsModal><Loading /></View>}
    </>
  );
}

export default function RootLayout() {
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <ThemeProvider>
            <InnerLayout />
          </ThemeProvider>
        </SafeAreaProvider>
      </QueryClientProvider>
    </Provider>
  );
}
