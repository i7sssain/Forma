import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, Row, Screen, Section, Txt } from '@/components/ui';
import { loadBackupInfo, useBackupInfo } from '@/features/backup';
import { latestValue, useMeasurements } from '@/features/body';
import { useGoalForDate } from '@/features/nutrition';
import { useProfile, useUnits } from '@/features/profile';
import { shortDate } from '@/i18n';
import { today } from '@/lib/dates';
import { useSession } from '@/store/session';
import { spacing, useTheme } from '@/theme';

export default function Profile() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const u = useUnits();
  const { mode, email } = useSession();
  const goal = useGoalForDate(today());
  const weight = latestValue(useMeasurements(), 'weight_kg');
  const lastBackup = useBackupInfo((s) => s.lastBackupAt);
  useEffect(() => {
    void loadBackupInfo();
  }, []);
  const initial = (profile.display_name ?? email ?? 'F').trim().charAt(0).toUpperCase();
  return (
    <Screen contentContainerStyle={{ paddingTop: insets.top + spacing.sm }}>
      <Txt variant="largeTitle" accessibilityRole="header">{t('tabs.profile')}</Txt>
      <Card onPress={() => router.push('/settings/personal')} testID="profile-card">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}>
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Txt variant="title2" style={{ color: '#fff' }}>{initial}</Txt>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="title3">{profile.display_name || t('profile.you')}</Txt>
            <Txt variant="footnote" color="textSecondary">{mode === 'cloud' ? email : t('sync.localAccount')}</Txt>
            <Txt variant="footnote" color="textSecondary">
              {[profile.goal ? t(`goals.types.${profile.goal}`) : null, weight ? u.weight(weight) : null].filter(Boolean).join(' · ')}
            </Txt>
          </View>
        </View>
      </Card>
      <Section title={t('profile.goalsSection')}>
        <Row icon="target" title={t('settings.nutritionTargets')} value={goal ? `${u.kcal(goal.calories)} ${t('units.kcal')}` : undefined} chevron onPress={() => router.push('/settings/goals')} testID="row-goals" />
        <Row icon="person" iconColor={theme.protein} title={t('settings.personalInfo')} chevron onPress={() => router.push('/settings/personal')} />
        <Row icon="workouts" iconColor={theme.strength} title={t('settings.workoutPrefs')} chevron onPress={() => router.push('/settings/workout')} />
      </Section>
      <Section title={t('profile.appSection')}>
        <Row icon="units" iconColor={theme.carbs} title={t('settings.preferences')} subtitle={t('settings.preferencesHint')} chevron onPress={() => router.push('/settings/preferences')} testID="row-preferences" />
        <Row icon="bell" iconColor={theme.danger} title={t('settings.notifications')} chevron onPress={() => router.push('/settings/notifications')} />
        <Row icon="heart" iconColor="#FF2D55" title={t('settings.appleHealth')} chevron onPress={() => router.push('/settings/health')} />
        <Row icon="sparkles" iconColor={theme.primary} title={t('claude.entry')} subtitle={t('claude.entryHint')} chevron onPress={() => router.push('/claude')} testID="row-claude" />
        <Row icon="link" iconColor={theme.primary} title={t('connector.entry')} subtitle={t('connector.entryHint')} chevron onPress={() => router.push('/settings/claude-connector')} testID="row-connector" />
      </Section>
      <Section title={t('profile.dataSection')}>
        <Row icon="cloud" iconColor={theme.water} title={t('settings.account')} subtitle={mode === 'cloud' ? email : t('sync.localAccount')} chevron onPress={() => router.push('/settings/account')} testID="row-account" />
        <Row icon="refresh" iconColor={theme.primary} title={t('backup.title')} subtitle={lastBackup ? t('backup.lastBackup', { date: shortDate(lastBackup, true) }) : t('backup.never')} chevron onPress={() => router.push('/settings/backup')} testID="row-backup" />
        <Row icon="download" iconColor={theme.activity} title={t('settings.exportData')} chevron onPress={() => router.push('/settings/export')} />
        <Row icon="shield" iconColor={theme.textSecondary} title={t('settings.privacy')} chevron onPress={() => router.push('/settings/privacy')} />
      </Section>
      <Section title={t('profile.about')} footer={t('profile.attribution')}>
        <Row title={t('profile.version')} value={Constants.expoConfig?.version ?? '1.0.0'} />
      </Section>
    </Screen>
  );
}
