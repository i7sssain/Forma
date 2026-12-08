import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { TrendChart } from '@/components/Charts';
import { Banner, Card, EmptyState, Row, Screen, Section, Segmented, Txt } from '@/components/ui';
import { deleteMeasurement, useMeasurements } from '@/features/body';
import { useUnits } from '@/features/profile';
import { shortDate } from '@/i18n';
import { RANGE_KEYS, rangeStart, today, type RangeKey } from '@/lib/dates';
import { confirm, showActions } from '@/lib/dialogs';
import { dailyMeans, mean, rollingAverage, summarizeWeight } from '@/lib/stats';
import { spacing, useTheme } from '@/theme';

/**
 * Weight over time: raw weigh-ins plus a 7-day rolling average. Rate of change is only
 * shown with enough data (≥5 readings over ≥14 days), to avoid reading meaning into water swings.
 */
export default function WeightScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const rows = useMeasurements();
  const [range, setRange] = useState<RangeKey>('30d');
  const td = today();
  const weighIns = useMemo(() => rows.filter((r) => r.weight_kg != null), [rows]);
  const points = useMemo(() => weighIns.map((r) => ({ date: r.date, value: r.weight_kg! })), [weighIns]);
  const start = rangeStart(range, td, points[0]?.date);
  const daily = useMemo(() => dailyMeans(points).filter((p) => p.date >= start), [points, start]);
  // Trend is computed on all data so the first days of a range are not distorted.
  const trend = useMemo(() => rollingAverage(points).filter((p) => p.date >= start), [points, start]);
  const summary = useMemo(() => summarizeWeight(points, td), [points, td]);
  const disp = (p: { date: string; value: number }) => ({ date: p.date, value: u.weightValue(p.value) });
  const values = daily.map((p) => p.value);
  const rangeChange = trend.length >= 2 ? trend[trend.length - 1].value - trend[0].value : null;
  const signed = (v: number | null) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${u.weight(Math.abs(v))}`);

  const stats: [string, string][] = [
    [t('progress.trendWeight'), summary.trend ? u.weight(summary.trend.value) : '–'],
    [t('progress.changeInRange'), signed(rangeChange)],
    [t('progress.average'), values.length ? u.weight(mean(values)) : '–'],
    [t('progress.weeklyRate'), summary.ratePerWeek == null ? t('progress.needMoreData') : `${signed(summary.ratePerWeek)}/${t('units.week')}`],
    [t('progress.lowest'), values.length ? u.weight(Math.min(...values)) : '–'],
    [t('progress.highest'), values.length ? u.weight(Math.max(...values)) : '–'],
  ];

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <Segmented<RangeKey> testID="weight-range" value={range} onChange={setRange} options={RANGE_KEYS.map((r) => ({ value: r, label: t(`ranges.${r}`) }))} />
      <Card style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: 'row', gap: spacing.lg }}>
          <Legend color={theme.primary} label={t('progress.weighIns')} />
          <Legend color={theme.text} label={t('progress.sevenDayAverage')} />
        </View>
        <TrendChart testID="weight-chart" data={daily.map(disp)} secondary={trend.map(disp)} color={theme.primary} secondaryColor={theme.text} format={(v) => u.num(v, 1)} height={220} emptyLabel={t('progress.weightChartEmpty')} />
      </Card>
      <Card style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md }}>
        {stats.map(([label, value]) => (
          <View key={label} style={{ width: '50%', gap: 2 }}>
            <Txt variant="headline" tabular>{value}</Txt>
            <Txt variant="caption" color="textSecondary">{label}</Txt>
          </View>
        ))}
      </Card>
      <Banner tone="info" message={t('progress.waterWeightNote')} />
      <Section title={t('progress.weighIns')} right={<Txt variant="footnote" style={{ color: theme.primary }} onPress={() => router.push('/progress/log')}>{t('common.add')}</Txt>}>
        {weighIns.length ? (
          [...weighIns].reverse().slice(0, 100).map((r) => (
            <Row
              key={r.id}
              title={u.weight(r.weight_kg)}
              subtitle={`${shortDate(r.date, true)}${r.source === 'healthkit' ? ' · ' + t('sources.healthkit') : ''}`}
              chevron
              onPress={() =>
                showActions(u.weight(r.weight_kg), [
                  { label: t('common.edit'), onPress: () => router.push({ pathname: '/progress/log', params: { id: r.id } }) },
                  { label: t('common.delete'), destructive: true, onPress: async () => { if (await confirm(t('progress.deleteEntry'), shortDate(r.date, true), t('common.delete'))) deleteMeasurement(r.id); } },
                ])
              }
            />
          ))
        ) : (
          <EmptyState icon="scale" title={t('progress.noWeighIns')} actionLabel={t('progress.logWeight')} onAction={() => router.push('/progress/log')} />
        )}
      </Section>
    </Screen>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 12, height: 3, borderRadius: 2, backgroundColor: color }} />
      <Txt variant="caption" color="textSecondary">{label}</Txt>
    </View>
  );
}
