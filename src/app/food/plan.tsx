import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Banner, Button, EmptyState, Icon, Row, Screen, Section, Txt } from '@/components/ui';
import { clearMealPlan, loadMealPlan, toggleShoppingItem, useMealPlan } from '@/features/mealPlan';
import { logSavedMeal, mealTotals } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { shortDate } from '@/i18n';
import { nowIso } from '@/lib/dates';
import { confirm, showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { buildUpdate, commit, useDb } from '@/store/db';
import { useSelectedDate } from '@/store/ui';
import { spacing, useTheme } from '@/theme';
import { MEALS, type SavedMeal } from '@/types/models';

/** The meal plan Claude made: its meals (log any in one tap) and the shopping list. */
export default function MealPlanScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const plan = useMealPlan((s) => s.plan);
  const loaded = useMealPlan((s) => s.loadedFor);
  const allMeals = useDb((s) => s.meals);
  const date = useSelectedDate((s) => s.date);
  const [logged, setLogged] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void loadMealPlan();
  }, []);

  const meals = useMemo(
    () => (plan ? plan.mealIds.map((id) => allMeals[id]).filter((m): m is SavedMeal => !!m && !m.deleted_at) : []),
    [plan, allMeals],
  );

  if (!loaded) return null;
  if (!plan) {
    return (
      <Screen>
        <EmptyState icon="meal" title={t('plan.none')} message={t('plan.noneHint')} actionLabel={t('claude.entry')} onAction={() => router.push('/claude')} testID="plan-empty" />
      </Screen>
    );
  }

  const log = (m: SavedMeal) =>
    showActions(m.name, MEALS.map((meal) => ({
      label: t('meals.logTo', { meal: t(`meals.${meal}`) }),
      onPress: () => {
        logSavedMeal(m, meal, date);
        haptics.success();
        setLogged(t('plan.logged', { name: m.name, meal: t(`meals.${meal}`), date: shortDate(date) }));
      },
    })));

  const remaining = plan.shopping.filter((s) => !s.done).map((s) => `- ${s.text}`).join('\n');

  const removePlan = async () => {
    if (!(await confirm(t('plan.removeTitle'), t('plan.removeMessage'), t('common.remove')))) return;
    const now = nowIso();
    commit(meals.map((m) => ({ table: 'meals' as const, row: buildUpdate('meals', m.id, { deleted_at: now })! })));
    await clearMealPlan();
  };

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <View>
        <Txt variant="title2" accessibilityRole="header">{plan.name}</Txt>
        <Txt variant="footnote" color="textSecondary">{t('plan.from', { date: shortDate(plan.createdAt, true) })}</Txt>
      </View>
      {logged ? <Banner tone="success" message={logged} /> : null}

      <Section title={t('plan.meals')} footer={t('plan.mealsFooter')}>
        {meals.map((m) => {
          const tot = mealTotals(m);
          return (
            <Row
              key={m.id}
              testID={`plan-meal-${m.name}`}
              title={m.name}
              subtitle={[m.default_meal ? t(`meals.${m.default_meal}`) : null, m.items.map((i) => i.name).join(', ')].filter(Boolean).join(' · ')}
              value={`${u.kcal(tot.calories)} ${t('units.kcal')}`}
              chevron
              onPress={() => log(m)}
            />
          );
        })}
        {!meals.length ? <Txt variant="footnote" color="textSecondary" style={{ padding: spacing.md }}>{t('plan.mealsDeleted')}</Txt> : null}
      </Section>

      {plan.shopping.length ? (
        <Section title={t('plan.shopping')} right={remaining ? (
          <Button size="sm" variant="plain" full={false} icon={copied ? 'check' : 'copy'} title={copied ? t('plan.listCopied') : t('plan.copyList')}
            onPress={async () => {
              await Clipboard.setStringAsync(remaining);
              setCopied(true);
            }} />
        ) : undefined}>
          {plan.shopping.map((s, i) => (
            <Pressable
              key={`${s.text}-${i}`}
              testID={`shopping-${i}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: s.done }}
              aria-checked={s.done}
              onPress={() => void toggleShoppingItem(i)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg }}>
              <Icon name={s.done ? 'checkCircle' : 'circle'} color={s.done ? theme.success : theme.textTertiary} size={20} />
              <Txt variant="body" color={s.done ? 'textTertiary' : 'text'} style={{ flex: 1, textDecorationLine: s.done ? 'line-through' : 'none' }}>{s.text}</Txt>
            </Pressable>
          ))}
        </Section>
      ) : null}

      <Txt variant="caption" color="textTertiary">{t('plan.estimateNote')}</Txt>
      <Button variant="destructive" title={t('plan.remove')} onPress={removePlan} />
    </Screen>
  );
}
