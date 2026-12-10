import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Appearance, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ActionSheetHost } from '@/components/ui';
import { refreshFromHealth } from '@/features/health';
import { rescheduleReminders } from '@/features/notifications';
import { uploadPendingPhotos } from '@/features/photos';
import { useProfile } from '@/features/profile';
// Importing i18n initialises translations before any screen renders.
import { applyLanguage } from '@/i18n';
import { useDb } from '@/store/db';
import { initSession, useSession } from '@/store/session';
import { useSyncStatus } from '@/store/sync';
import { useTheme, useThemePreference } from '@/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const mode = useSession((s) => s.mode);
  const hydrated = useDb((s) => s.hydrated);
  const profile = useProfile();
  const theme = useTheme();
  const pref = useThemePreference();
  const { t } = useTranslation();
  const lastSyncedAt = useSyncStatus((s) => s.lastSyncedAt);

  useEffect(() => {
    void initSession();
  }, []);

  useEffect(() => {
    if (mode !== 'loading') void SplashScreen.hideAsync().catch(() => undefined);
  }, [mode]);

  // Language + RTL follow the user's saved preference (English by default).
  useEffect(() => {
    if (hydrated) void applyLanguage(profile.language ?? 'en');
  }, [hydrated, profile.language]);

  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(pref === 'system' ? 'unspecified' : pref);
  }, [pref]);

  // Integrations refresh when the user is signed in and their data is loaded.
  useEffect(() => {
    if (!hydrated || !profile.onboarding_completed) return;
    void refreshFromHealth();
    void rescheduleReminders(profile.notification_prefs ?? {}).catch(() => undefined);
  }, [hydrated, profile.onboarding_completed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (lastSyncedAt) void uploadPendingPhotos();
  }, [lastSyncedAt]);

  if (mode === 'loading') return null;

  const signedIn = mode === 'local' || mode === 'cloud';
  const onboarded = signedIn && hydrated && profile.onboarding_completed;
  const navTheme = theme.scheme === 'dark' ? DarkTheme : DefaultTheme;
  const modal = { presentation: 'modal' as const, headerShown: true };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider
          value={{
            ...navTheme,
            colors: { ...navTheme.colors, primary: theme.primary, background: theme.background, card: theme.background, text: theme.text, border: theme.separator },
          }}>
          <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
          <Stack
            screenOptions={{
              headerTintColor: theme.primary,
              headerTitleStyle: { color: theme.text },
              headerStyle: { backgroundColor: theme.background },
              headerShadowVisible: false,
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: theme.background },
            }}>
            <Stack.Protected guard={!signedIn} redirectTo={onboarded ? '/' : '/onboarding'}>
              <Stack.Screen name="welcome" options={{ headerShown: false }} />
              <Stack.Screen name="sign-in" options={{ ...modal, title: t('auth.signIn') }} />
            </Stack.Protected>
            <Stack.Protected guard={signedIn && !onboarded} redirectTo={signedIn ? '/' : '/welcome'}>
              <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
            </Stack.Protected>
            {/* A guarded route sends the user to the screen for their state (a signed-out cold start lands on Welcome). */}
            <Stack.Protected guard={!!onboarded} redirectTo={signedIn ? '/onboarding' : '/welcome'}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t('tabs.today') }} />
              <Stack.Screen name="food/add" options={{ ...modal, title: t('food.addFood') }} />
              <Stack.Screen name="food/detail" options={{ title: '' }} />
              <Stack.Screen name="food/entry/[id]" options={{ ...modal, title: t('food.editEntry') }} />
              <Stack.Screen name="food/scan" options={{ ...modal, title: t('food.scanBarcode') }} />
              <Stack.Screen name="food/custom" options={{ ...modal, title: t('food.customFood') }} />
              <Stack.Screen name="food/quick-add" options={{ ...modal, title: t('food.quickAdd') }} />
              <Stack.Screen name="food/recipe/[id]" options={{ ...modal, title: t('recipes.recipe') }} />
              <Stack.Screen name="food/my-foods" options={{ title: t('food.myFoods') }} />
              <Stack.Screen name="food/meals" options={{ title: t('meals.savedMeals') }} />
              <Stack.Screen name="food/plan" options={{ title: t('plan.title') }} />
              <Stack.Screen name="workout/active" options={{ ...modal, headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="workout/exercises" options={{ ...modal, title: t('workouts.addExercises') }} />
              <Stack.Screen name="workout/exercise/[id]" options={{ title: '' }} />
              <Stack.Screen name="workout/session/[id]" options={{ title: t('workouts.workout') }} />
              <Stack.Screen name="workout/template/[id]" options={{ title: t('workouts.template') }} />
              <Stack.Screen name="workout/new-exercise" options={{ ...modal, title: t('workouts.newExercise') }} />
              <Stack.Screen name="workout/history" options={{ title: t('workouts.history') }} />
              <Stack.Screen name="progress/weight" options={{ title: t('progress.weight') }} />
              <Stack.Screen name="progress/log" options={{ ...modal, title: t('progress.logMeasurement') }} />
              <Stack.Screen name="progress/measurements" options={{ title: t('progress.measurements') }} />
              <Stack.Screen name="progress/photos" options={{ title: t('progress.photos') }} />
              <Stack.Screen name="progress/analytics" options={{ title: t('analytics.title') }} />
              <Stack.Screen name="progress/weekly" options={{ title: t('weekly.title') }} />
              <Stack.Screen name="claude" options={{ ...modal, title: t('claude.title') }} />
              <Stack.Screen name="say" options={{ ...modal, title: t('say.title') }} />
              <Stack.Screen name="water" options={{ ...modal, title: t('water.title') }} />
              <Stack.Screen name="activity" options={{ ...modal, title: t('activity.title') }} />
              <Stack.Screen name="settings/goals" options={{ title: t('settings.nutritionTargets') }} />
              <Stack.Screen name="settings/personal" options={{ title: t('settings.personalInfo') }} />
              <Stack.Screen name="settings/preferences" options={{ title: t('settings.preferences') }} />
              <Stack.Screen name="settings/workout" options={{ title: t('settings.workoutPrefs') }} />
              <Stack.Screen name="settings/notifications" options={{ title: t('settings.notifications') }} />
              <Stack.Screen name="settings/health" options={{ title: t('settings.appleHealth') }} />
              <Stack.Screen name="settings/account" options={{ title: t('settings.account') }} />
              <Stack.Screen name="settings/privacy" options={{ title: t('settings.privacy') }} />
              <Stack.Screen name="settings/export" options={{ title: t('settings.exportData') }} />
              <Stack.Screen name="settings/backup" options={{ title: t('backup.title') }} />
              <Stack.Screen name="settings/claude-connector" options={{ title: t('connector.title') }} />
              <Stack.Screen name="sign-in-upgrade" options={{ ...modal, title: t('auth.createAccount') }} />
            </Stack.Protected>
            {/* Email links (confirm sign-up, reset password) work in every state. */}
            <Stack.Screen name="auth-callback" options={{ headerShown: false, gestureEnabled: false }} />
          </Stack>
          <ActionSheetHost />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
