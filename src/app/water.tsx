import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Bars } from '@/components/Charts';
import { useDayLabel } from '@/components/DayPicker';
import { Button, Card, EmptyState, IconButton, NumberField, ProgressRing, Row, Screen, Section, Txt } from '@/components/ui';
import { addWater, deleteWater, useWaterForDate } from '@/features/body';
import { useProfile, useUnits } from '@/features/profile';
import { addDays, dateRange } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { useRows } from '@/store/db';
import { useSelectedDate } from '@/store/ui';
import { spacing, useTheme } from '@/theme';

const QUICK = [150, 250, 330, 500, 750];

export default function Water() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const profile = useProfile();
  const date = useSelectedDate((s) => s.date);
  const dayLabel = useDayLabel(date);
  const { entries, total } = useWaterForDate(date);
  const [custom, setCustom] = useState<number | null>(null);
  const target = profile.water_target_ml;
  const all = useRows('water_entries');
  const week = useMemo(() => {
    const days = dateRange(addDays(date, -6), date);
    return days.map((d) => ({ date: d, value: all.filter((w) => w.date === d).reduce((a, w) => a + w.amount_ml, 0) }));
  }, [all, date]);

  const add = (ml: number) => {
    addWater(ml, date);
    haptics.light();
  };

  return (
    <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
      <Card style={{ alignItems: 'center', gap: spacing.md }}>
        <Txt variant="footnote" color="textSecondary">{dayLabel}</Txt>
        <ProgressRing value={target ? total / target : 0} size={150} stroke={14} color={theme.water}>
          <Txt variant="title1" tabular testID="water-total">{u.num(total)}</Txt>
          <Txt variant="caption" color="textSecondary">{t('water.ofTarget', { target: u.num(target) })}</Txt>
        </ProgressRing>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' }}>
          {QUICK.map((ml) => <Button key={ml} testID={`water-${ml}`} size="sm" variant="tinted" full={false} title={`+${ml} ${t('units.ml')}`} onPress={() => add(ml)} />)}
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm, alignSelf: 'stretch', alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}><NumberField value={custom} onChange={setCustom} unit={t('units.ml')} placeholder={t('water.custom')} decimals={0} min={1} max={5000} /></View>
          <Button full={false} title={t('common.add')} disabled={!custom || custom <= 0 || custom > 5000} onPress={() => { add(custom!); setCustom(null); }} />
        </View>
      </Card>
      <Card style={{ gap: spacing.sm }}>
        <Txt variant="headline">{t('water.last7Days')}</Txt>
        <Bars data={week} color={theme.water} target={target} format={(v) => `${u.num(v)} ${t('units.ml')}`} height={120} />
      </Card>
      <Section title={t('water.entries')}>
        {entries.length ? (
          entries.map((w) => (
            <Row
              key={w.id}
              title={`${u.num(w.amount_ml)} ${t('units.ml')}`}
              subtitle={new Date(w.logged_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              right={<IconButton icon="trash" color={theme.danger} accessibilityLabel={t('common.delete')} onPress={() => deleteWater(w.id)} />}
            />
          ))
        ) : (
          <EmptyState icon="water" title={t('water.none')} />
        )}
      </Section>
      <Txt variant="caption" color="textTertiary">{t('water.targetHint')}</Txt>
    </Screen>
  );
}
