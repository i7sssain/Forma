import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { sourceLabel } from '@/components/Diary';
import { Button, EmptyState, Row, Screen, Section, Segmented, TextField } from '@/components/ui';
import { deleteRecipe, searchLocalFoods } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { confirm, showActions } from '@/lib/dialogs';
import { deleteRow, useRows } from '@/store/db';
import { spacing } from '@/theme';
import type { FoodItem } from '@/types/models';

type Tab = 'custom' | 'saved' | 'recipes';

/** The user's own foods (created), foods saved from databases, and recipes. */
export default function MyFoods() {
  const { t } = useTranslation();
  const u = useUnits();
  const [tab, setTab] = useState<Tab>('custom');
  const [query, setQuery] = useState('');
  const foods = useRows('food_items');
  const recipes = useRows('recipes');
  const list = useMemo(() => {
    const filtered = query.trim() ? searchLocalFoods(query, foods) : [...foods].sort((a, b) => a.name.localeCompare(b.name));
    return filtered.filter((f) => (tab === 'custom' ? f.source === 'user' : f.source !== 'user'));
  }, [foods, query, tab]);

  const foodMenu = (f: FoodItem) =>
    showActions(f.name, [
      { label: t('food.logThis'), onPress: () => router.push({ pathname: '/food/detail', params: { foodId: f.id } }) },
      ...(f.source === 'user' ? [{ label: t('common.edit'), onPress: () => router.push({ pathname: '/food/custom', params: { id: f.id } }) }] : []),
      {
        label: t('common.delete'),
        destructive: true,
        onPress: async () => {
          // Diary entries keep their own nutrient snapshot, so deleting a food never changes history.
          if (await confirm(t('food.deleteFoodTitle'), t('food.deleteFoodMessage'), t('common.delete'))) deleteRow('food_items', f.id);
        },
      },
    ]);

  return (
    <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
      <Segmented<Tab> value={tab} onChange={setTab} options={[{ value: 'custom', label: t('food.created') }, { value: 'saved', label: t('food.saved') }, { value: 'recipes', label: t('recipes.recipes') }]} />
      {tab !== 'recipes' ? <TextField value={query} onChangeText={setQuery} placeholder={t('common.search')} accessibilityLabel={t('common.search')} /> : null}
      {tab === 'custom' ? <Button variant="tinted" icon="plus" title={t('food.createFood')} onPress={() => router.push('/food/custom')} /> : null}
      {tab === 'recipes' ? <Button variant="tinted" icon="plus" title={t('recipes.create')} onPress={() => router.push('/food/recipe/new')} /> : null}
      {tab !== 'recipes' ? (
        list.length ? (
          <Section>
            {list.map((f) => (
              <Row key={f.id} title={f.name} subtitle={[f.brand, sourceLabel(f)].filter(Boolean).join(' · ')} value={`${u.kcal(f.calories)} ${t('units.kcal')}`} onPress={() => foodMenu(f)} chevron />
            ))}
          </Section>
        ) : (
          <EmptyState icon="food" title={tab === 'custom' ? t('food.noCustomFoods') : t('food.noSavedFoods')} message={tab === 'custom' ? t('food.noCustomFoodsHint') : t('food.noSavedFoodsHint')} />
        )
      ) : recipes.length ? (
        <Section>
          {recipes.map((r) => (
            <Row
              key={r.id}
              title={r.name}
              subtitle={t('recipes.servingsCount', { count: r.servings })}
              value={`${u.kcal(r.calories / r.servings)} ${t('units.kcal')}`}
              chevron
              onPress={() =>
                showActions(r.name, [
                  { label: t('food.logThis'), onPress: () => router.push({ pathname: '/food/detail', params: { recipeId: r.id } }) },
                  { label: t('common.edit'), onPress: () => router.push(`/food/recipe/${r.id}`) },
                  { label: t('common.delete'), destructive: true, onPress: async () => { if (await confirm(t('recipes.delete'), r.name, t('common.delete'))) deleteRecipe(r.id); } },
                ])
              }
            />
          ))}
        </Section>
      ) : (
        <EmptyState icon="recipe" title={t('recipes.none')} message={t('recipes.howTo')} />
      )}
    </Screen>
  );
}
