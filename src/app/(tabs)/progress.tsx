import { router } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TrendChart } from '@/components/Charts';
import { Button, Card, Icon, Row, Screen, Section, Txt } from '@/components/ui';
import { latestValue, useMeasurements, useWeightSeries } from '@/features/body';
import { useProfile, useUnits } from '@/features/profile';
import { useCompletedSessions } from '@/features/workouts';
import { addDays, startOfWeek, today, toDateKey } from '@/lib/dates';
import { dailyMeans, rollingAverage, summarizeWeight } from '@/lib/stats';
import { useRows } from '@/store/db';
import { spacing, useTheme } from '@/theme';

export default function ProgressTab() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const u = useUnits();
  const profile = useProfile();
  const weights = useWeightSeries();
  const measurements = useMeasurements();
  const photos = useRows('progress_photos');
  const sessions = useCompletedSessions();
  const td = today();
  const summary = useMemo(() => summarizeWeight(weights, td), [weights, td]);
  const last30 = useMemo(() => dailyMeans(weights).filter((p) => p.date >= addDays(td, -29)).map((p) => ({ date: p.date, value: u.weightValue(p.value) })), [weights, td, u]);
  const trend30 = useMemo(() => rollingAverage(weights).filter((p) => p.date >= addDays(td, -29)).map((p) => ({ date: p.date, value: u.weightValue(p.value) })), [weights, td, u]);
  const weekStart = startOfWeek(td);
  const thisWeek = sessions.filter((s) => toDateKey(new Date(s.started_at)) >= weekStart);
  const change = (v: number | null) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${u.weight(Math.abs(v))}`);
  const toGoal = profile.target_weight_kg != null && summary.trend ? summary.trend.value - profile.target_weight_kg : null;

  return (
    <Screen contentContainerStyle={{ paddingTop: insets.top + spacing.sm }}>
      <Txt variant="largeTitle" accessibilityRole="header">{t('tabs.progress')}</Txt>
      <Button testID="log-measurement" icon="plus" title={t('progress.logWeight')} onPress={() => router.push('/progress/log')} />

      <Card onPress={() => router.push('/progress/weight')} style={{ gap: spacing.md }} testID="weight-card" accessibilityLabel={t('progress.weight')}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View>
            <Txt variant="footnote" color="textSecondary">{t('progress.trendWeight')}</Txt>
            <Txt variant="title1" tabular testID="trend-weight">{summary.trend ? u.weight(summary.trend.value) : '–'}</Txt>
            <Txt variant="caption" color="textTertiary">{summary.latest ? t('progress.lastWeighIn', { value: u.weight(summary.latest.value) }) : t('progress.noWeighIns')}</Txt>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <Txt variant="caption" color="textSecondary">{t('progress.change30d')}</Txt>
            <Txt variant="headline" tabular>{change(summary.change30d)}</Txt>
            {toGoal != null ? <Txt variant="caption" color="textTertiary">{t('progress.toGoal', { value: u.weight(Math.abs(toGoal)) })}</Txt> : null}
          </View>
        </View>
        <TrendChart data={last30} secondary={trend30} color={theme.primary} secondaryColor={theme.text} format={(v) => u.num(v, 1)} height={120} emptyLabel={t('progress.weightChartEmpty')} />
      </Card>

      <Card style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt variant="title3" tabular>{thisWeek.length}</Txt>
          <Txt variant="caption" color="textSecondary">{t('progress.workoutsThisWeek')}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt variant="title3" tabular>{u.weight(thisWeek.reduce((a, s) => a + (s.total_volume_kg ?? 0), 0), 0)}</Txt>
          <Txt variant="caption" color="textSecondary">{t('progress.volumeThisWeek')}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt variant="title3" tabular>{latestValue(measurements, 'body_fat_pct') != null ? `${u.num(latestValue(measurements, 'body_fat_pct'), 1)}%` : '–'}</Txt>
          <Txt variant="caption" color="textSecondary">{t('progress.bodyFat')}</Txt>
        </View>
      </Card>

      <Section>
        <Row icon="calendar" iconColor={theme.strength} title={t('weekly.title')} subtitle={t('weekly.rowHint')} chevron onPress={() => router.push('/progress/weekly')} testID="row-weekly" />
        <Row icon="scale" iconColor={theme.primary} title={t('progress.weight')} value={t('progress.entriesCount', { count: weights.length })} chevron onPress={() => router.push('/progress/weight')} />
        <Row icon="ruler" iconColor={theme.protein} title={t('progress.measurements')} chevron onPress={() => router.push('/progress/measurements')} />
        <Row icon="photo" iconColor={theme.fat} title={t('progress.photos')} value={String(photos.length)} chevron onPress={() => router.push('/progress/photos')} />
        <Row icon="chart" iconColor={theme.activity} title={t('analytics.title')} chevron onPress={() => router.push('/progress/analytics')} />
      </Section>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
        <Icon name="info" size={14} color={theme.textTertiary} />
        <Txt variant="caption" color="textTertiary" style={{ flex: 1 }}>{t('progress.trendExplainer')}</Txt>
      </View>
    </Screen>
  );
}
