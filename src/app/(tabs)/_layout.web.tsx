import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/theme';

/**
 * Web version (Home Screen web app): a standard bottom tab bar. The iPhone app uses the
 * native iOS tab bar in _layout.tsx.
 */
const TABS: { name: string; icon: IconName; label: 'today' | 'food' | 'workouts' | 'progress' | 'profile' }[] = [
  { name: 'index', icon: 'today', label: 'today' },
  { name: 'food', icon: 'food', label: 'food' },
  { name: 'workouts', icon: 'workouts', label: 'workouts' },
  { name: 'progress', icon: 'progress', label: 'progress' },
  { name: 'profile', icon: 'profile', label: 'profile' },
];

export default function TabsLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarStyle: { backgroundColor: theme.background, borderTopColor: theme.separator },
      }}>
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{ title: t(`tabs.${tab.label}`), tabBarIcon: ({ color, size }) => <Icon name={tab.icon} color={color} size={size - 2} /> }}
        />
      ))}
    </Tabs>
  );
}
