import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DayPicker } from '@/components/DayPicker';
import { Diary } from '@/components/Diary';
import { Card, Icon, Screen, Txt, type IconName } from '@/components/ui';
import { copyYesterday, useDayNutrition, useGoalForDate } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { notify } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { useSelectedDate } from '@/store/ui';
import { radius, spacing, useTheme } from '@/theme';

export default function FoodTab() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const u = useUnits();
  const date = useSelectedDate((s) => s.date);
  const day = useDayNutrition(date);
  const goal = useGoalForDate(date);

  const actions: { key: string; icon: IconName; label: string; onPress: () => void; testID?: string }[] = [
    { key: 'search', icon: 'search', label: t('food.search'), testID: 'food-tab-search', onPress: () => router.push({ pathname: '/food/add', params: { date } }) },
    { key: 'scan', icon: 'barcode', label: t('food.scan'), onPress: () => router.push({ pathname: '/food/scan', params: { date } }) },
    { key: 'quick', icon: 'bolt', label: t('food.quickAdd'), onPress: () => router.push({ pathname: '/food/quick-add', params: { date } }) },
    {
      key: 'copy',
      icon: 'copy',
      label: t('food.copyYesterday'),
      onPress: () => {
        const n = copyYesterday(date);
        if (n) haptics.success();
        notify(n ? t('food.copiedCount', { count: n }) : t('food.nothingToCopy'));
      },
    },
    { key: 'meals', icon: 'meal', label: t('meals.savedMeals'), onPress: () => router.push({ pathname: '/food/meals', params: { date } }) },
    { key: 'plan', icon: 'calendar', label: t('plan.title'), testID: 'food-tab-plan', onPress: () => router.push('/food/plan') },
    { key: 'claude', icon: 'sparkles', label: t('claude.entry'), testID: 'food-tab-claude', onPress: () => router.push('/claude') },
    { key: 'recipes', icon: 'recipe', label: t('recipes.recipes'), onPress: () => router.push('/food/my-foods') },
    { key: 'create', icon: 'edit', label: t('food.createFood'), onPress: () => router.push('/food/custom') },
    { key: 'mine', icon: 'list', label: t('food.myFoods'), onPress: () => router.push('/food/my-foods') },
  ];

  const pct = (v: number, target: number) => (target > 0 ? Math.round((v / target) * 100) : 0);

  return (
    <Screen contentContainerStyle={{ paddingTop: insets.top + spacing.sm }}>
      <Txt variant="largeTitle" accessibilityRole="header">{t('tabs.food')}</Txt>
      <DayPicker />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {actions.map((a) => (
          <Pressable
            key={a.key}
            testID={a.testID}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            onPress={() => { haptics.tap(); a.onPress(); }}
            style={({ pressed }) => ({ width: '23%', flexGrow: 1, alignItems: 'center', gap: 6, paddingVertical: spacing.md, borderRadius: radius.md, backgroundColor: pressed ? theme.surfaceMuted : theme.surface })}>
            <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.primarySoft }}>
              <Icon name={a.icon} color={theme.primary} size={20} />
            </View>
            <Txt variant="caption" align="center" numberOfLines={2}>{a.label}</Txt>
          </Pressable>
        ))}
      </View>
      <Card style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {[
          { label: t('nutrients.calories'), value: `${u.kcal(day.totals.calories)}`, sub: goal ? `${pct(day.totals.calories, goal.calories)}%` : '', color: theme.primary },
          { label: t('macros.protein'), value: `${u.num(day.totals.protein_g)}${t('units.g')}`, sub: goal ? `${pct(day.totals.protein_g, goal.protein_g)}%` : '', color: theme.protein },
          { label: t('macros.carbs'), value: `${u.num(day.totals.carbs_g)}${t('units.g')}`, sub: goal ? `${pct(day.totals.carbs_g, goal.carbs_g)}%` : '', color: theme.carbs },
          { label: t('macros.fat'), value: `${u.num(day.totals.fat_g)}${t('units.g')}`, sub: goal ? `${pct(day.totals.fat_g, goal.fat_g)}%` : '', color: theme.fat },
        ].map((c) => (
          <View key={c.label} style={{ alignItems: 'center', flex: 1 }}>
            <Txt variant="headline" tabular style={{ color: c.color }}>{c.value}</Txt>
            <Txt variant="caption2" color="textSecondary">{c.label}</Txt>
            {c.sub ? <Txt variant="caption2" color="textTertiary" tabular>{t('food.ofTarget', { pct: c.sub })}</Txt> : null}
          </View>
        ))}
      </Card>
      <Diary day={day} date={date} />
    </Screen>
  );
}
