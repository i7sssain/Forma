import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Card, Icon, IconButton, SourceBadge, Txt } from '@/components/ui';
import { copyYesterday, deleteEntry, duplicateEntry, moveEntry, saveMealFromEntries, type DayNutrition } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { confirm, notify, showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { addDays } from '@/lib/dates';
import { spacing, useTheme } from '@/theme';
import { MEALS, type FoodEntry, type ISODate, type MealType } from '@/types/models';
import i18n from '@/i18n';

export function formatQuantity(e: Pick<FoodEntry, 'quantity' | 'unit'>, num: (n: number, d?: number) => string): string {
  const q = num(e.quantity, 2);
  if (e.unit.startsWith('srv:')) return `${q} × ${e.unit.slice(4)}`;
  if (e.unit === 'serving') return `${q} ${i18n.t('units.serving', { count: e.quantity })}`;
  return `${q} ${i18n.t(`units.${e.unit}`)}`;
}

export function sourceLabel(e: { source: string; is_verified: boolean; is_estimated: boolean }) {
  if (e.is_estimated && e.source !== 'quick_add') return i18n.t('sources.estimated');
  return i18n.t(`sources.${e.source}`);
}

export function entryActions(e: FoodEntry) {
  const t = i18n.t.bind(i18n);
  showActions(e.name, [
    { label: t('common.edit'), onPress: () => router.push(`/food/entry/${e.id}`) },
    { label: t('food.duplicate'), onPress: () => { duplicateEntry(e); haptics.success(); } },
    {
      label: t('food.moveTo'),
      onPress: () => showActions(t('food.moveTo'), MEALS.filter((m) => m !== e.meal).map((m) => ({ label: t(`meals.${m}`), onPress: () => moveEntry(e, m) }))),
    },
    { label: t('food.copyToTomorrow'), onPress: () => { duplicateEntry(e, { date: addDays(e.date, 1) }); haptics.success(); } },
    {
      label: t('common.delete'),
      destructive: true,
      onPress: async () => {
        if (await confirm(t('food.deleteEntryTitle'), e.name, t('common.delete'))) deleteEntry(e);
      },
    },
  ]);
}

function EntryRow({ e }: { e: FoodEntry }) {
  const theme = useTheme();
  const u = useUnits();
  const { t } = useTranslation();
  return (
    <Pressable
      testID={`entry-${e.name}`}
      accessibilityRole="button"
      accessibilityLabel={`${e.name}, ${formatQuantity(e, u.num)}, ${u.kcal(e.calories)} ${t('units.kcal')}`}
      accessibilityHint={t('food.entryHint')}
      onPress={() => router.push(`/food/entry/${e.id}`)}
      onLongPress={() => { haptics.medium(); entryActions(e); }}
      style={({ pressed }) => ({ paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.surfaceMuted : 'transparent', flexDirection: 'row', gap: spacing.md, alignItems: 'center' })}>
      <View style={{ flex: 1, gap: 3 }}>
        <Txt variant="body" numberOfLines={1}>{e.name}</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
          <Txt variant="footnote" color="textSecondary" numberOfLines={1}>
            {[e.brand, formatQuantity(e, u.num)].filter(Boolean).join(' · ')}
          </Txt>
        </View>
        <Txt variant="caption" color="textTertiary" tabular>
          {t('macros.p')} {u.num(e.protein_g, 1)} · {t('macros.c')} {u.num(e.carbs_g, 1)} · {t('macros.f')} {u.num(e.fat_g, 1)}
        </Txt>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Txt variant="headline" tabular>{u.kcal(e.calories)}</Txt>
        <SourceBadge source={e.source} verified={e.is_verified} estimated={e.is_estimated} label={sourceLabel(e)} />
      </View>
      <IconButton icon="more" size={16} color={theme.textTertiary} accessibilityLabel={t('common.moreActions')} onPress={() => entryActions(e)} />
    </Pressable>
  );
}

export function MealSection({ meal, day, date }: { meal: MealType; day: DayNutrition; date: ISODate }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const entries = day.byMeal[meal];
  const totals = day.mealTotals[meal];
  const add = () => router.push({ pathname: '/food/add', params: { meal, date } });
  const mealMenu = () =>
    showActions(t(`meals.${meal}`), [
      { label: t('food.addFood'), onPress: add },
      { label: t('food.quickAdd'), onPress: () => router.push({ pathname: '/food/quick-add', params: { meal, date } }) },
      {
        label: t('food.copyYesterdayMeal', { meal: t(`meals.${meal}`) }),
        onPress: () => {
          const n = copyYesterday(date, meal);
          notify(n ? t('food.copiedN', { count: n }) : t('food.nothingToCopy'));
        },
      },
      ...(entries.length
        ? [{
            label: t('meals.saveAsMeal'),
            onPress: () => {
              saveMealFromEntries(`${t(`meals.${meal}`)} · ${date}`, entries, meal);
              notify(t('meals.saved'));
            },
          }]
        : []),
    ]);
  return (
    <Card padded={false} testID={`meal-${meal}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: entries.length ? spacing.xs : spacing.md, gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Txt variant="headline">{t(`meals.${meal}`)}</Txt>
          {entries.length ? (
            <Txt variant="caption" color="textSecondary" tabular>
              {t('macros.p')} {u.num(totals.protein_g)} · {t('macros.c')} {u.num(totals.carbs_g)} · {t('macros.f')} {u.num(totals.fat_g)}
            </Txt>
          ) : null}
        </View>
        <Txt variant="headline" tabular color="textSecondary">{u.kcal(totals.calories)}</Txt>
        <IconButton icon="more" size={18} color={theme.textSecondary} accessibilityLabel={t('food.mealOptions', { meal: t(`meals.${meal}`) })} onPress={mealMenu} />
      </View>
      {entries.map((e) => (
        <View key={e.id} style={{ borderTopWidth: 0.5, borderColor: theme.separator }}>
          <EntryRow e={e} />
        </View>
      ))}
      <Pressable
        testID={`add-${meal}`}
        accessibilityRole="button"
        accessibilityLabel={t('food.addToMeal', { meal: t(`meals.${meal}`) })}
        onPress={add}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 0.5, borderColor: theme.separator, opacity: pressed ? 0.6 : 1 })}>
        <Icon name="plus" size={15} color={theme.primary} weight="bold" />
        <Txt variant="subhead" color="primary" weight="600">{t('food.addFood')}</Txt>
      </Pressable>
    </Card>
  );
}

export function Diary({ day, date }: { day: DayNutrition; date: ISODate }) {
  return (
    <View style={{ gap: spacing.md }}>
      {MEALS.map((m) => <MealSection key={m} meal={m} day={day} date={date} />)}
    </View>
  );
}
