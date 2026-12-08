import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { TrendChart } from '@/components/Charts';
import { Button, Card, Screen, Segmented, Txt } from '@/components/ui';
import { MEASUREMENT_FIELDS, seriesFor, useMeasurements } from '@/features/body';
import { useUnits } from '@/features/profile';
import { RANGE_KEYS, rangeStart, today, type RangeKey } from '@/lib/dates';
import { dailyMeans } from '@/lib/stats';
import { radius, spacing, useTheme } from '@/theme';
import type { MeasurementField } from '@/types/models';

export default function Measurements() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const rows = useMeasurements();
  const [field, setField] = useState<MeasurementField>('waist_cm');
  const [range, setRange] = useState<RangeKey>('90d');

  const fmtValue = (f: MeasurementField, v: number | null) => (v == null ? '–' : f === 'weight_kg' ? u.weight(v) : f === 'body_fat_pct' ? `${u.num(v, 1)}%` : u.length(v));
  const display = (f: MeasurementField, v: number) => (f === 'weight_kg' ? u.weightValue(v) : f === 'body_fat_pct' ? v : u.lengthValue(v));

  const cards = MEASUREMENT_FIELDS.map((f) => {
    const s = dailyMeans(seriesFor(rows, f));
    const last = s[s.length - 1]?.value ?? null;
    const first = s[0]?.value ?? null;
    return { f, last, change: s.length >= 2 && last != null && first != null ? last - first : null, count: s.length };
  });
  const series = useMemo(() => {
    const s = dailyMeans(seriesFor(rows, field));
    const start = rangeStart(range, today(), s[0]?.date);
    return s.filter((p) => p.date >= start).map((p) => ({ date: p.date, value: display(field, p.value) }));
  }, [rows, field, range]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {cards.map((c) => (
          <Pressable
            key={c.f}
            onPress={() => setField(c.f)}
            accessibilityRole="button"
            accessibilityState={{ selected: field === c.f }}
            style={{ width: '48%', flexGrow: 1, padding: spacing.md, borderRadius: radius.md, backgroundColor: field === c.f ? theme.primarySoft : theme.surface, gap: 2 }}>
            <Txt variant="caption" color="textSecondary">{t(`measurements.${c.f}`)}</Txt>
            <Txt variant="headline" tabular>{fmtValue(c.f, c.last)}</Txt>
            <Txt variant="caption2" color="textTertiary" tabular>
              {c.change == null ? t('progress.entriesCount', { count: c.count }) : t('progress.sinceFirst', { value: `${c.change > 0 ? '+' : c.change < 0 ? '−' : ''}${fmtValue(c.f, Math.abs(c.change))}` })}
            </Txt>
          </Pressable>
        ))}
      </View>
      <Segmented<RangeKey> value={range} onChange={setRange} options={RANGE_KEYS.map((r) => ({ value: r, label: t(`ranges.${r}`) }))} />
      <Card style={{ gap: spacing.sm }}>
        <Txt variant="headline">{t(`measurements.${field}`)}</Txt>
        <TrendChart data={series} color={theme.protein} format={(v) => u.num(v, 1)} />
      </Card>
      <Button icon="plus" title={t('progress.logMeasurement')} onPress={() => router.push('/progress/log')} />
      <Txt variant="caption" color="textTertiary">{t('progress.circumferenceHint')}</Txt>
    </Screen>
  );
}
