import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { EmptyState, Row, Screen, Section, Txt } from '@/components/ui';
import { logSavedMeal, mealTotals } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { today } from '@/lib/dates';
import { confirm, showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { deleteRow, useRows } from '@/store/db';
import { useSelectedDate } from '@/store/ui';
import { spacing } from '@/theme';
import { MEALS, type SavedMeal } from '@/types/models';

/** Saved meals: groups of foods logged together in one tap. Created from a diary meal's menu. */
export default function SavedMeals() {
  const { t } = useTranslation();
  const u = useUnits();
  const p = useLocalSearchParams<{ date?: string }>();
  const selected = useSelectedDate((s) => s.date);
  const date = p.date ?? selected ?? today();
  const meals = useRows('meals');

  const menu = (m: SavedMeal) =>
    showActions(m.name, [
      ...MEALS.map((meal) => ({
        label: t('meals.logTo', { meal: t(`meals.${meal}`) }),
        onPress: () => {
          logSavedMeal(m, meal, date);
          haptics.success();
          router.back();
        },
      })),
      { label: t('common.delete'), destructive: true, onPress: async () => { if (await confirm(t('meals.deleteTitle'), m.name, t('common.delete'))) deleteRow('meals', m.id); } },
    ]);

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <Txt variant="footnote" color="textSecondary">{t('meals.intro')}</Txt>
      {meals.length ? (
        <Section>
          {meals.map((m) => {
            const tot = mealTotals(m);
            return (
              <Row
                key={m.id}
                title={m.name}
                subtitle={m.items.map((i) => i.name).join(', ')}
                value={`${u.kcal(tot.calories)} ${t('units.kcal')}`}
                chevron
                onPress={() => menu(m)}
              />
            );
          })}
        </Section>
      ) : (
        <EmptyState icon="meal" title={t('meals.none')} message={t('meals.noneHint')} />
      )}
    </Screen>
  );
}
