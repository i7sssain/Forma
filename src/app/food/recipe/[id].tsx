import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { formatQuantity } from '@/components/Diary';
import { NutritionFacts } from '@/components/FoodPanels';
import { Banner, Button, Card, EmptyState, Footer, Icon, NumberField, Screen, Section, TextField, Txt } from '@/components/ui';
import { useRecipeDraft } from '@/features/foodDrafts';
import { deleteRecipe, ingredientNutrients, recipeIngredients, recipeTotals, saveRecipe } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { confirm } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { newId } from '@/lib/ids';
import { getRows } from '@/store/db';
import { spacing, useTheme } from '@/theme';

/** Recipe builder: ingredients come from the regular food search (mode=ingredient). */
export default function RecipeEditor() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { draft, set } = useRecipeDraft();

  // Load the draft once per recipe id (keeps in-progress edits while picking ingredients).
  useEffect(() => {
    if (draft && (draft.id === id || id === 'new')) return;
    const recipe = id !== 'new' ? getRows('recipes').find((r) => r.id === id) : undefined;
    if (recipe) {
      const foods = Object.fromEntries(getRows('food_items').map((f) => [f.id, f]));
      set({
        id: recipe.id,
        name: recipe.name,
        servings: recipe.servings,
        notes: recipe.notes ?? '',
        ingredients: recipeIngredients(recipe.id)
          .filter((ri) => ri.food_item_id && foods[ri.food_item_id])
          .map((ri) => ({ id: ri.id, food: foods[ri.food_item_id!], quantity: ri.quantity, unitKey: ri.unit })),
      });
    } else {
      set({ id: newId(), name: '', servings: 1, notes: '', ingredients: [] });
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!draft) return null;
  const isExisting = getRows('recipes').some((r) => r.id === draft.id);
  const { total, perServing } = recipeTotals(draft.ingredients, draft.servings);
  const canSave = draft.name.trim().length > 0 && draft.ingredients.length > 0 && draft.servings > 0;

  const close = () => {
    set(null);
    router.back();
  };

  return (
    <>
      <Stack.Screen options={{ headerLeft: () => <Button variant="plain" size="sm" full={false} title={t('common.cancel')} onPress={close} /> }} />
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <TextField testID="recipe-name" label={t('recipes.name')} value={draft.name} onChangeText={(name) => set({ ...draft, name })} placeholder={t('recipes.namePlaceholder')} />
        <NumberField label={t('recipes.servings')} value={draft.servings} onChange={(v) => set({ ...draft, servings: v ?? 0 })} min={0.5} max={100} decimals={1} />
        <Section title={t('recipes.ingredients')}>
          {draft.ingredients.length === 0 ? <EmptyState icon="recipe" title={t('recipes.noIngredients')} /> : null}
          {draft.ingredients.map((ing, i) => {
            const n = ingredientNutrients(ing);
            return (
              <View key={`${ing.food.id}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: i ? 0.5 : 0, borderColor: theme.separator }}>
                <View style={{ flex: 1 }}>
                  <Txt variant="body" numberOfLines={1}>{ing.food.name}</Txt>
                  <Txt variant="footnote" color="textSecondary">{formatQuantity({ quantity: ing.quantity, unit: ing.unitKey }, u.num)} · {u.kcal(n.calories)} {t('units.kcal')}</Txt>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={t('common.remove')} hitSlop={10} onPress={() => set({ ...draft, ingredients: draft.ingredients.filter((_, j) => j !== i) })}>
                  <Icon name="minus" color={theme.danger} />
                </Pressable>
              </View>
            );
          })}
          <View style={{ padding: spacing.md }}>
            <Button testID="add-ingredient" variant="tinted" icon="plus" title={t('recipes.addIngredient')} onPress={() => router.push({ pathname: '/food/add', params: { mode: 'ingredient' } })} />
          </View>
        </Section>
        <TextField label={t('recipes.notes')} value={draft.notes} onChangeText={(notes) => set({ ...draft, notes })} multiline placeholder={t('common.optional')} />
        {draft.ingredients.length ? (
          <>
            <NutritionFacts n={perServing} title={t('recipes.perServing')} />
            <Card><Txt variant="footnote" color="textSecondary">{t('recipes.totalLine', { kcal: u.kcal(total.calories), p: u.num(total.protein_g, 1), c: u.num(total.carbs_g, 1), f: u.num(total.fat_g, 1) })}</Txt></Card>
          </>
        ) : (
          <Banner tone="info" message={t('recipes.howTo')} />
        )}
        {isExisting ? (
          <Button
            variant="destructive"
            icon="trash"
            title={t('recipes.delete')}
            onPress={async () => {
              if (await confirm(t('recipes.delete'), draft.name, t('common.delete'))) {
                deleteRecipe(draft.id);
                close();
              }
            }}
          />
        ) : null}
      </Screen>
      <Footer>
        <Button
          testID="save-recipe"
          title={t('common.save')}
          disabled={!canSave}
          onPress={() => {
            saveRecipe({ id: draft.id, name: draft.name, servings: draft.servings, notes: draft.notes || null, ingredients: draft.ingredients });
            haptics.success();
            close();
          }}
        />
      </Footer>
    </>
  );
}
