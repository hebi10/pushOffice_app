import { useTheme } from '@/src/contexts/ThemeContext';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';
import { Ionicons } from '@expo/vector-icons';
import { AppBrandHeader } from '@/src/components/ui/AppBrandHeader';
import { APP_FONT_FAMILY } from '@/src/lib/typography';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const layout = useAdaptiveLayout();

  return (
    <Tabs
      screenOptions={{
        headerTitle: () => <AppBrandHeader />,
        headerTitleAlign: 'left',
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.headerBackground },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: APP_FONT_FAMILY, fontWeight: '600', fontSize: 17 },
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.tabBarBorder,
          borderTopWidth: 1,
          height: layout.tabHeight + insets.bottom,
          paddingBottom: insets.bottom,
          paddingTop: 4,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: { fontFamily: APP_FONT_FAMILY, fontSize: 12 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: '홈',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={size ?? 22} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="apps"
        options={{
          title: '앱 구분',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'grid' : 'grid-outline'} size={size ?? 22} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: '달력',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'calendar' : 'calendar-outline'} size={size ?? 22} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="my"
        options={{
          title: '마이',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={size ?? 22} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: '설정',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'settings' : 'settings-outline'} size={size ?? 22} color={color} />
          ),
        }}
      />
      <Tabs.Screen name="chatHistory" options={{ href: null }} />
      <Tabs.Screen name="briefing" options={{ href: null }} />
    </Tabs>
  );
}
