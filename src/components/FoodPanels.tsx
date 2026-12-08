import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { Card, Chip, Txt } from '@/components/ui';
import { useUnits } from '@/features/profile';
import { macroSplit, type UnitOption } from '@/lib/nutrition';
import { radius, spacing, useTheme } from '@/theme';
import type { Nutrients } from '@/types/models';

export function unitLabel(u: UnitOption, t: (k: string) => string) {
  return u.label ?? t(`units.${u.key}`);
}

export function UnitPicker({ options, value, onChange }: { options: UnitOption[]; value: string; onChange: (u: UnitOption) => void }) {
  const { t } = useTranslation();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
      {options.map((o) => <Chip key={o.key} testID={`unit-${o.key}`} label={unitLabel(o, t)} selected={o.key === value} onPress={() => onChange(o)} />)}
    </ScrollView>
  );
}

/** Nutrition facts for the chosen amount. Unknown values show "–" rather than 0. */
export function NutritionFacts({ n, title }: { n: Nutrients; title?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const split = macroSplit(n);
  const macro = (key: 'protein' | 'carbs' | 'fat', value: number, color: string, pct: number) => (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }} testID={`facts-${key}`}>
      <Txt variant="title3" tabular style={{ color }}>{u.num(value, 1)}{t('units.g')}</Txt>
      <Txt variant="caption" color="textSecondary">{t(`macros.${key}`)}</Txt>
      <Txt variant="caption2" color="textTertiary" tabular>{u.num(pct)}%</Txt>
    </View>
  );
  const line = (label: string, value: number | null, unit: string, indent = false) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, paddingStart: indent ? spacing.lg : 0, borderTopWidth: 0.5, borderColor: theme.separator }}>
      <Txt variant="subhead" color={indent ? 'textSecondary' : 'text'}>{label}</Txt>
      <Txt variant="subhead" tabular>{value == null ? '–' : `${u.num(value, 1)} ${unit}`}</Txt>
    </View>
  );
  return (
    <Card style={{ gap: spacing.md }}>
      {title ? <Txt variant="footnote" color="textSecondary" weight="600">{title}</Txt> : null}
      <View style={{ alignItems: 'center' }}>
        <Txt testID="facts-calories" variant="display" tabular>{u.kcal(n.calories)}</Txt>
        <Txt variant="footnote" color="textSecondary">{t('units.kcalLong')}</Txt>
      </View>
      <View style={{ flexDirection: 'row', height: 6, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: theme.track }}>
        <View style={{ width: `${split.proteinPct}%`, backgroundColor: theme.protein }} />
        <View style={{ width: `${split.carbsPct}%`, backgroundColor: theme.carbs }} />
        <View style={{ width: `${split.fatPct}%`, backgroundColor: theme.fat }} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {macro('protein', n.protein_g, theme.protein, split.proteinPct)}
        {macro('carbs', n.carbs_g, theme.carbs, split.carbsPct)}
        {macro('fat', n.fat_g, theme.fat, split.fatPct)}
      </View>
      <View>
        {line(t('nutrients.fat'), n.fat_g, t('units.g'))}
        {line(t('nutrients.satFat'), n.sat_fat_g, t('units.g'), true)}
        {line(t('nutrients.carbs'), n.carbs_g, t('units.g'))}
        {line(t('nutrients.fiber'), n.fiber_g, t('units.g'), true)}
        {line(t('nutrients.sugar'), n.sugar_g, t('units.g'), true)}
        {line(t('nutrients.protein'), n.protein_g, t('units.g'))}
        {line(t('nutrients.sodium'), n.sodium_mg, t('units.mg'))}
      </View>
    </Card>
  );
}
