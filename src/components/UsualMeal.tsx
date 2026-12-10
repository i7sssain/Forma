import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Card, Chip, Icon, Txt } from '@/components/ui';
import { mealForNow } from '@/features/claudeImport';
import { useUnits } from '@/features/profile';
import { logSaidFoods } from '@/features/sayApply';
import { isYesterday, mealSuggestions, type MealSuggestion } from '@/features/usual';
import { isRTL, shortDate } from '@/i18n';
import { today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { deleteRow, useDb } from '@/store/db';
import { spacing, useTheme } from '@/theme';
import { MEALS, type ISODate, type MealType } from '@/types/models';

/**
 * "Your usual breakfast" on the Today screen: one tap logs what the user usually eats at
 * this meal (or the same as last time). Shown only when that meal is still empty.
 */
export function UsualMeal({ date }: { date: ISODate }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const entries = useDb((s) => s.food_entries);
  const [picked, setPicked] = useState<MealType | null>(null);
  const [logged, setLogged] = useState<{ ids: string[]; label: string; date: ISODate } | null>(null);
  const all = useMemo(() => Object.values(entries), [entries]);
  // Meals still empty on this day that have something to suggest.
  const options = useMemo(
    () => MEALS.filter((m) => !all.some((e) => !e.deleted_at && e.date === date && e.meal === m)).map((m) => ({ meal: m, suggestions: mealSuggestions(all, m, date) })).filter((o) => o.suggestions.length),
    [all, date],
  );
  const now = mealForNow();
  const current = options.find((o) => o.meal === picked) ?? options.find((o) => o.meal === now) ?? options.find((o) => MEALS.indexOf(o.meal) > MEALS.indexOf(now)) ?? options[0];
  const meal = current?.meal ?? now;

  if (logged && logged.date === date) {
    return (
      <Card testID="usual-logged" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="checkCircle" color={theme.success} />
        <Txt variant="subhead" style={{ flex: 1 }}>{t('usual.logged', { what: logged.label })}</Txt>
        <Button testID="usual-undo" size="sm" variant="plain" full={false} title={t('say.undo')}
          onPress={() => { logged.ids.forEach((id) => deleteRow('food_entries', id)); haptics.light(); setLogged(null); }} />
        <Button size="sm" variant="plain" full={false} title={t('common.done')} onPress={() => setLogged(null)} />
      </Card>
    );
  }
  if (date > today() || !current) return null;

  const title = (s: MealSuggestion) =>
    s.kind === 'usual' ? t('usual.usual', { meal: t(`meals.${meal}`) })
      : isYesterday(s.fromDate, date) ? t('usual.yesterday', { meal: t(`meals.${meal}`) })
        : t('usual.last', { meal: t(`meals.${meal}`), date: shortDate(s.fromDate!) });

  const log = (s: MealSuggestion) => {
    const created = logSaidFoods(s.items, [], meal, date);
    haptics.success();
    setLogged({ ids: created.map((e) => e.id), label: title(s), date });
  };

  return (
    <Card testID="usual-card" style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="repeat" color={theme.primary} />
        <Txt variant="headline" style={{ flex: 1 }}>{t('usual.title')}</Txt>
      </View>
      {options.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          {options.map((o) => <Chip key={o.meal} testID={`usual-meal-${o.meal}`} label={t(`meals.${o.meal}`)} selected={o.meal === meal} onPress={() => setPicked(o.meal)} />)}
        </View>
      ) : null}
      {current.suggestions.map((s) => (
        <View key={s.kind} testID={`usual-${s.kind}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="subhead" weight="600">{title(s)}</Txt>
            <Txt variant="footnote" color="textSecondary" numberOfLines={2}>{s.items.map((i) => i.name).join(isRTL() ? '، ' : ', ')}</Txt>
            <Txt variant="caption" color="textTertiary" tabular>{u.kcal(s.calories)} {t('units.kcal')}</Txt>
          </View>
          <Button testID={`usual-log-${s.kind}`} size="sm" variant="tinted" full={false} icon="plus" title={t('usual.log')} onPress={() => log(s)} />
        </View>
      ))}
    </Card>
  );
}
