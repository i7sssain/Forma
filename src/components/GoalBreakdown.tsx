import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Banner, Card, Txt } from '@/components/ui';
import { useUnits } from '@/features/profile';
import type { GoalResult } from '@/lib/goals';
import { spacing, useTheme } from '@/theme';

/** Shows every step of the target calculation so the numbers are never a black box. */
export function GoalBreakdown({ r }: { r: GoalResult }) {
  const { t } = useTranslation();
  const u = useUnits();
  const theme = useTheme();
  const line = (label: string, value: string, sub?: string, strong?: boolean) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 6, gap: spacing.md }}>
      <View style={{ flex: 1 }}>
        <Txt variant={strong ? 'headline' : 'subhead'}>{label}</Txt>
        {sub ? <Txt variant="caption" color="textSecondary">{sub}</Txt> : null}
      </View>
      <Txt variant={strong ? 'headline' : 'subhead'} tabular color={strong ? 'primary' : 'text'}>{value}</Txt>
    </View>
  );
  return (
    <Card testID="goal-breakdown" style={{ gap: 2 }}>
      {line(t('goals.bmr'), `${u.kcal(r.bmr)} ${t('units.kcal')}`, t('goals.bmrHint'))}
      {line(t('goals.tdee'), `${u.kcal(r.tdee)} ${t('units.kcal')}`, t('goals.tdeeHint', { factor: r.activityFactor }))}
      {line(t('goals.adjustment'), `${r.adjustment > 0 ? '+' : ''}${u.kcal(r.adjustment)} ${t('units.kcal')}`, t('goals.adjustmentHint'))}
      <View style={{ height: 1, backgroundColor: theme.separator, marginVertical: spacing.xs }} />
      {line(t('goals.dailyCalories'), `${u.kcal(r.calories)} ${t('units.kcal')}`, undefined, true)}
      {line(t('macros.protein'), u.grams(r.protein_g), t('goals.proteinHint', { perKg: r.proteinPerKg, kg: u.weight(r.proteinReferenceKg, 0) }))}
      {line(t('macros.fat'), u.grams(r.fat_g), t('goals.fatHint', { pct: r.fatPct }))}
      {line(t('macros.carbs'), u.grams(r.carbs_g), t('goals.carbsHint'))}
      <Txt variant="caption" color="textTertiary" style={{ marginTop: spacing.xs }}>{t('goals.macroCheck', { kcal: u.kcal(r.macroCalories) })}</Txt>
      {r.floorApplied ? <View style={{ marginTop: spacing.sm }}><Banner tone="warning" message={t('goals.floorApplied', { min: r.minimumCalories })} /></View> : null}
    </Card>
  );
}
