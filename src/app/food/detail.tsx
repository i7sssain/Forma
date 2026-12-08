import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { sourceLabel } from '@/components/Diary';
import { NutritionFacts, UnitPicker } from '@/components/FoodPanels';
import { Banner, Button, Chip, EmptyState, Footer, IconButton, NumberField, Screen, SourceBadge, Txt } from '@/components/ui';
import { useRecipeDraft, useRemoteFoods } from '@/features/foodDrafts';
import { ensureFoodSaved, logFood, logRecipe, toggleFavorite, useIsFavorite } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { defaultUnit, divideNutrients, findUnit, scaleNutrients, toBaseQuantity, unitOptionsForFood, type FoodLike } from '@/lib/nutrition';
import { commit, useDb } from '@/store/db';
import { spacing, useTheme } from '@/theme';
import { MEALS, type FoodItem, type MealType } from '@/types/models';

/**
 * Food detail: choose amount + unit, see nutrients recalculated live, then log.
 * Works for a saved food (foodId), a search/scan result held in memory (remoteKey) or a recipe.
 * With mode=ingredient the food is added to the recipe being edited instead of the diary.
 */
export default function FoodDetail() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const p = useLocalSearchParams<{ foodId?: string; remoteKey?: string; recipeId?: string; meal?: MealType; date?: string; mode?: string }>();
  const saved = useDb((s) => (p.foodId ? s.food_items[p.foodId] : undefined));
  const remote = useRemoteFoods((s) => (p.remoteKey ? s.foods[p.remoteKey] : undefined));
  const recipe = useDb((s) => (p.recipeId ? s.recipes[p.recipeId] : undefined));
  const ingredientMode = p.mode === 'ingredient';
  const date = p.date ?? today();

  const food: (FoodLike & { name: string; brand: string | null; source: string; is_verified: boolean; is_estimated: boolean; notes?: string | string[] | null }) | null = useMemo(() => {
    if (recipe) {
      const per = divideNutrients(recipe, recipe.servings);
      return { ...per, base_amount: 1, base_unit: 'serving' as const, servings: [], name: recipe.name, brand: null, source: 'recipe', is_verified: false, is_estimated: false };
    }
    return saved ?? remote ?? null;
  }, [saved, remote, recipe]);

  const initial = food ? defaultUnit(food) : null;
  const [unitKey, setUnitKey] = useState(initial?.unit.key ?? 'g');
  const [quantity, setQuantity] = useState<number | null>(initial?.quantity ?? 100);
  const [meal, setMeal] = useState<MealType>(p.meal && MEALS.includes(p.meal) ? p.meal : 'breakfast');
  const favoriteRef = saved?.id ?? null;
  const isFav = useIsFavorite(recipe ? 'recipe' : 'food', recipe?.id ?? favoriteRef ?? undefined);

  if (!food) {
    return <Screen><EmptyState icon="warning" title={t('food.notFound')} actionLabel={t('common.back')} onAction={() => router.back()} /></Screen>;
  }

  const units = unitOptionsForFood(food);
  const unit = findUnit(food, unitKey);
  const q = quantity ?? 0;
  const nutrients = scaleNutrients(food, toBaseQuantity(q, unit));
  const notes = Array.isArray(food.notes) ? food.notes : food.notes ? food.notes.split(',') : [];
  const displayName = i18n.language === 'ar' && 'name_ar' in food && (food as FoodItem).name_ar ? (food as FoodItem).name_ar! : food.name;

  const onFavorite = () => {
    if (recipe) return toggleFavorite('recipe', recipe.id);
    // A search result must be saved locally before it can be a favourite.
    let id = saved?.id;
    if (!id && remote) {
      const res = ensureFoodSaved(remote);
      if (res.change) commit([res.change]);
      id = res.food.id;
      router.setParams({ foodId: id, remoteKey: undefined });
    }
    if (id) toggleFavorite('food', id);
    haptics.light();
  };

  const onAdd = () => {
    if (!q || q <= 0) return;
    if (ingredientMode) {
      let item: FoodItem | undefined = saved;
      if (!item && remote) {
        const res = ensureFoodSaved(remote);
        if (res.change) commit([res.change]);
        item = res.food;
      }
      if (!item) return;
      useRecipeDraft.getState().addIngredient({ food: item, quantity: q, unitKey: unit.key });
      haptics.success();
      // Pop the detail and the search screen, back to the recipe editor.
      router.dismiss(2);
      return;
    }
    if (recipe) logRecipe(recipe, q, meal, date);
    else logFood({ food: (saved ?? remote)!, quantity: q, unitKey: unit.key, meal, date });
    haptics.success();
    // Close the detail and the search sheet, back to where logging started.
    if (router.canDismiss()) router.dismissAll();
    else router.back();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <IconButton testID="favorite-toggle" icon={isFav ? 'starFill' : 'star'} color={isFav ? theme.carbs : theme.primary} accessibilityLabel={isFav ? t('food.unfavorite') : t('food.favorite')} onPress={onFavorite} />
          ),
        }}
      />
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <View style={{ gap: spacing.xs }}>
          <Txt variant="title2" accessibilityRole="header">{displayName}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
            {food.brand ? <Txt variant="subhead" color="textSecondary">{food.brand}</Txt> : null}
            <SourceBadge source={food.source} verified={food.is_verified} estimated={food.is_estimated} label={sourceLabel(food)} />
          </View>
          <Txt variant="caption" color="textTertiary">
            {t('food.referenceValues', { kcal: u.kcal(food.calories), amount: food.base_unit === 'serving' ? t('units.serving', { count: 1 }) : `${food.base_amount} ${t(`units.${food.base_unit}`)}` })}
          </Txt>
        </View>

        {food.is_estimated ? <Banner tone="warning" message={t('food.estimatedWarning')} /> : null}
        {notes.includes('energy_from_kj') ? <Banner tone="info" message={t('food.energyFromKj')} /> : null}
        {notes.includes('missing_macros') ? <Banner tone="info" message={t('food.missingMacros')} /> : null}
        {notes.includes('sodium_from_salt') ? <Banner tone="info" message={t('food.sodiumFromSalt')} /> : null}

        <View style={{ gap: spacing.sm }}>
          <NumberField testID="quantity-input" label={t('food.amount')} value={quantity} onChange={setQuantity} min={0} max={100000} decimals={2} unit={unit.label ?? t(`units.${unit.key}`)} selectTextOnFocus />
          <UnitPicker
            options={units}
            value={unit.key}
            onChange={(next) => {
              // Keep the same physical amount when switching units within the same kind.
              if (quantity != null && next.kind === unit.kind && next.kind !== 'serving') setQuantity(Math.round(((quantity * unit.factor) / next.factor) * 100) / 100);
              else setQuantity(next.kind === 'serving' ? 1 : next.key === 'g' || next.key === 'ml' ? 100 : 1);
              setUnitKey(next.key);
            }}
          />
          {unit.kind === 'serving' && unit.key !== 'serving' ? (
            <Txt variant="caption" color="textTertiary">{t('food.servingEquals', { label: unit.label, amount: `${u.num(unit.factor, 1)} ${t(`units.${food.base_unit}`)}` })}</Txt>
          ) : null}
        </View>

        {!ingredientMode ? (
          <View style={{ gap: spacing.sm }}>
            <Txt variant="footnote" color="textSecondary" weight="600">{t('food.meal')}</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
              {MEALS.map((m) => <Chip key={m} testID={`detail-meal-${m}`} label={t(`meals.${m}`)} selected={meal === m} onPress={() => setMeal(m)} />)}
            </ScrollView>
          </View>
        ) : null}

        <NutritionFacts n={nutrients} title={t('food.forAmount', { amount: `${u.num(q, 2)} ${unit.label ?? t(`units.${unit.key}`)}` })} />
        {remote && !saved ? <Txt variant="caption" color="textTertiary">{t('food.sourceAttribution', { source: t(`sources.${remote.source}`) })}</Txt> : null}
      </Screen>
      <Footer>
        <Button
          testID="add-to-diary"
          icon="plus"
          disabled={!q || q <= 0}
          title={ingredientMode ? t('recipes.addIngredient') : t('food.addToMeal', { meal: t(`meals.${meal}`) })}
          onPress={onAdd}
        />
      </Footer>
    </>
  );
}

