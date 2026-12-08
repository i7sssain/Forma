import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { sourceLabel } from '@/components/Diary';
import { NutritionFacts, UnitPicker } from '@/components/FoodPanels';
import { Button, Chip, EmptyState, Footer, NumberField, Screen, SourceBadge, Txt } from '@/components/ui';
import { deleteEntry, duplicateEntry, updateEntryQuantity } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { confirm } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { findUnit, scaleNutrients, toBaseQuantity, unitOptionsForFood } from '@/lib/nutrition';
import { useDb } from '@/store/db';
import { spacing } from '@/theme';
import { MEALS, type MealType } from '@/types/models';

/** Edit a logged entry: amount, unit and meal. Nutrients are recalculated from the food. */
export default function EditEntry() {
  const { t } = useTranslation();
  const u = useUnits();
  const { id } = useLocalSearchParams<{ id: string }>();
  const entry = useDb((s) => s.food_entries[id]);
  const food = useDb((s) => (entry?.food_item_id ? s.food_items[entry.food_item_id] : undefined));
  const [quantity, setQuantity] = useState<number | null>(entry?.quantity ?? null);
  const [unitKey, setUnitKey] = useState(entry?.unit ?? 'g');
  const [meal, setMeal] = useState<MealType>(entry?.meal ?? 'breakfast');

  if (!entry || entry.deleted_at) {
    return <Screen><EmptyState icon="warning" title={t('food.entryNotFound')} actionLabel={t('common.back')} onAction={() => router.back()} /></Screen>;
  }

  const q = quantity ?? 0;
  // Preview: from the food when we have it, otherwise proportional to the stored snapshot.
  const preview = food
    ? scaleNutrients(food, toBaseQuantity(q, findUnit(food, unitKey)))
    : scaleNutrients({ ...entry, base_amount: 1, base_unit: 'serving', servings: [] }, entry.quantity ? q / entry.quantity : 0);
  const unitText = food ? findUnit(food, unitKey).label ?? t(`units.${findUnit(food, unitKey).key}`) : entry.unit.startsWith('srv:') ? entry.unit.slice(4) : t(`units.${entry.unit}`, { count: q });

  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <View style={{ gap: spacing.xs }}>
          <Txt variant="title2">{entry.name}</Txt>
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', flexWrap: 'wrap' }}>
            {entry.brand ? <Txt variant="subhead" color="textSecondary">{entry.brand}</Txt> : null}
            <SourceBadge source={entry.source} verified={entry.is_verified} estimated={entry.is_estimated} label={sourceLabel(entry)} />
          </View>
        </View>
        <NumberField testID="entry-quantity" label={t('food.amount')} value={quantity} onChange={setQuantity} min={0} max={100000} decimals={2} unit={unitText} selectTextOnFocus />
        {food ? (
          <UnitPicker
            options={unitOptionsForFood(food)}
            value={unitKey}
            onChange={(next) => {
              const cur = findUnit(food, unitKey);
              if (quantity != null && next.kind === cur.kind && next.kind !== 'serving') setQuantity(Math.round(((quantity * cur.factor) / next.factor) * 100) / 100);
              else setQuantity(next.kind === 'serving' ? 1 : 100);
              setUnitKey(next.key);
            }}
          />
        ) : (
          <Txt variant="caption" color="textTertiary">{t('food.scaledProportionally')}</Txt>
        )}
        <View style={{ gap: spacing.sm }}>
          <Txt variant="footnote" color="textSecondary" weight="600">{t('food.meal')}</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
            {MEALS.map((m) => <Chip key={m} label={t(`meals.${m}`)} selected={meal === m} onPress={() => setMeal(m)} />)}
          </ScrollView>
        </View>
        <NutritionFacts n={preview} title={t('food.forAmount', { amount: `${u.num(q, 2)} ${unitText}` })} />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button style={{ flex: 1 }} variant="secondary" icon="copy" title={t('food.duplicate')} onPress={() => { duplicateEntry(entry); haptics.success(); router.back(); }} />
          <Button
            style={{ flex: 1 }}
            variant="destructive"
            icon="trash"
            title={t('common.delete')}
            onPress={async () => {
              if (await confirm(t('food.deleteEntryTitle'), entry.name, t('common.delete'))) {
                deleteEntry(entry);
                router.back();
              }
            }}
          />
        </View>
      </Screen>
      <Footer>
        <Button
          testID="save-entry"
          title={t('common.save')}
          disabled={!q || q <= 0}
          onPress={() => {
            updateEntryQuantity(entry, q, unitKey, meal);
            haptics.success();
            router.back();
          }}
        />
      </Footer>
    </>
  );
}
