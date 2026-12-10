import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { sourceLabel } from '@/components/Diary';
import { Banner, Button, Card, Chip, EmptyState, Icon, IconButton, Loading, Screen, Segmented, SourceBadge, TextField, Txt } from '@/components/ui';
import { rememberRemote } from '@/features/foodDrafts';
import {
  clearSearchHistory, loadSearchHistory, logSavedMeal, mealTotals, pushSearchHistory, searchLocalFoods, useFavoriteFoods, useFrequentFoods, useRecentFoods,
} from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { isArabic } from '@/lib/arabicFoods';
import { today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { FoodApiError, searchFoodDatabases, type NormalizedFood } from '@/lib/foodApi';
import { getRows, useRows } from '@/store/db';
import { spacing, useTheme } from '@/theme';
import { MEALS, type FoodItem, type MealType } from '@/types/models';

type Tab = 'recent' | 'favorites' | 'frequent' | 'meals' | 'recipes';
type SearchResult = { query: string; remote: NormalizedFood[]; failed: string[]; translated: string | null; error: string | null };

/** Common searches offered as one-tap starting points (they run a real database search). */
const CATEGORY_QUERIES: Record<string, string[]> = {
  en: ['Chicken breast', 'Eggs', 'Rice, cooked', 'Oats', 'Banana', 'Greek yogurt', 'Salmon', 'Almonds', 'Bread', 'Milk', 'Avocado', 'Potato'],
  ar: ['صدر دجاج', 'بيض', 'أرز', 'شوفان', 'موز', 'لبنة', 'حمص', 'فلافل', 'تمر', 'خبز عربي', 'زيت زيتون', 'تبولة'],
};
const CATEGORIES = ['fruits', 'vegetables', 'meat', 'dairy', 'grains', 'snacks', 'beverages', 'restaurant', 'arabic'] as const;
const CATEGORY_SEARCH: Record<(typeof CATEGORIES)[number], string> = {
  fruits: 'fruit raw', vegetables: 'vegetables raw', meat: 'beef chicken cooked', dairy: 'cheese yogurt milk', grains: 'pasta rice bread',
  snacks: 'chips crackers', beverages: 'juice soda', restaurant: 'restaurant', arabic: 'hummus falafel',
};

export default function AddFood() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const params = useLocalSearchParams<{ meal?: MealType; date?: string; mode?: 'log' | 'ingredient'; q?: string }>();
  const mode = params.mode === 'ingredient' ? 'ingredient' : 'log';
  const date = params.date ?? today();
  const [meal, setMeal] = useState<MealType>(params.meal && MEALS.includes(params.meal) ? params.meal : 'breakfast');
  const [query, setQuery] = useState(params.q ?? '');
  const [tab, setTab] = useState<Tab>('recent');
  const [history, setHistory] = useState<string[]>([]);
  const [result, setResult] = useState<SearchResult | null>(null);

  const allFoods = useRows('food_items');
  const recents = useRecentFoods();
  const favorites = useFavoriteFoods();
  const frequent = useFrequentFoods();
  const meals = useRows('meals');
  const recipes = useRows('recipes');
  const local = useMemo(() => searchLocalFoods(query, allFoods), [query, allFoods]);

  useEffect(() => {
    void loadSearchHistory().then(setHistory);
  }, []);

  // Debounced database search. Results are tagged with their query, so stale responses are ignored
  // and "loading" is simply "no result for the current text yet".
  const trimmed = query.trim();
  useEffect(() => {
    if (trimmed.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await searchFoodDatabases(trimmed, ctrl.signal);
        if (ctrl.signal.aborted) return;
        // Hide database results the user has already saved (they show under "My foods").
        const savedRefs = new Set(getRows('food_items').map((f) => `${f.source}:${f.source_ref}`));
        setResult({
          query: trimmed,
          remote: res.results.filter((r) => !savedRefs.has(`${r.source}:${r.source_ref}`)),
          failed: res.failed,
          translated: res.translatedQuery,
          error: res.failed.length === 2 ? t('food.searchFailed') : null,
        });
        void pushSearchHistory(trimmed).then(setHistory);
      } catch (e) {
        if (!(e instanceof FoodApiError && e.code === 'aborted') && !ctrl.signal.aborted) {
          setResult({ query: trimmed, remote: [], failed: [], translated: null, error: t('food.searchFailed') });
        }
      }
    }, 450);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [trimmed, t]);
  const current = result && result.query === trimmed ? result : null;
  const loading = trimmed.length >= 2 && !current;
  const remote = current?.remote ?? [];
  const failed = current?.failed ?? [];
  const error = current?.error ?? null;
  const translated = current?.translated ?? null;

  const openSaved = (f: FoodItem) => router.push({ pathname: '/food/detail', params: { foodId: f.id, meal, date, mode } });
  const openRemote = (f: NormalizedFood) => router.push({ pathname: '/food/detail', params: { remoteKey: rememberRemote(f), meal, date, mode } });


  const savedRow = (f: FoodItem) => (
    <FoodRow key={f.id} testID={`food-${f.name}`} name={f.name} brand={f.brand} kcal={f.calories} basis={t('food.per', { amount: f.base_unit === 'serving' ? t('units.serving', { count: 1 }) : `${f.base_amount} ${t(`units.${f.base_unit}`)}` })} source={f.source} verified={f.is_verified} estimated={f.is_estimated} onPress={() => openSaved(f)} />
  );

  const q = trimmed;
  const categoryQueries = CATEGORY_QUERIES[i18n.language === 'ar' ? 'ar' : 'en'];

  return (
    <Screen keyboard contentContainerStyle={{ gap: spacing.md }}>
      {mode === 'log' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          {MEALS.map((m) => <Chip key={m} testID={`meal-chip-${m}`} label={t(`meals.${m}`)} selected={meal === m} onPress={() => setMeal(m)} />)}
        </ScrollView>
      ) : (
        <Banner tone="info" message={t('recipes.pickIngredient')} />
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <TextField
            testID="food-search"
            autoFocus
            value={query}
            onChangeText={setQuery}
            placeholder={t('food.searchPlaceholder')}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel={t('food.searchPlaceholder')}
            clearButtonMode="while-editing"
          />
        </View>
        <IconButton testID="open-scanner" icon="barcode" size={24} accessibilityLabel={t('food.scanBarcode')} background={theme.primarySoft} onPress={() => router.push({ pathname: '/food/scan', params: { meal, date, mode } })} />
      </View>

      {q.length === 0 ? (
        <>
          {mode === 'log' ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button style={{ flex: 1 }} size="md" variant="secondary" icon="bolt" title={t('food.quickAdd')} onPress={() => router.push({ pathname: '/food/quick-add', params: { meal, date } })} />
              <Button style={{ flex: 1 }} size="md" variant="secondary" icon="edit" title={t('food.createFood')} onPress={() => router.push({ pathname: '/food/custom', params: { meal, date } })} />
            </View>
          ) : null}
          {history.length ? (
            <View style={{ gap: spacing.sm }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Txt variant="footnote" color="textSecondary" weight="600">{t('food.recentSearches')}</Txt>
                <Button size="sm" variant="plain" full={false} title={t('common.clear')} onPress={async () => { await clearSearchHistory(); setHistory([]); }} />
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {history.slice(0, 8).map((h) => <Chip key={h} label={h} onPress={() => setQuery(h)} />)}
              </View>
            </View>
          ) : null}
          <View style={{ gap: spacing.sm }}>
            <Txt variant="footnote" color="textSecondary" weight="600">{t('food.popularSearches')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {categoryQueries.map((c) => <Chip key={c} testID={`popular-${c}`} label={c} onPress={() => setQuery(c)} />)}
            </View>
          </View>
          <View style={{ gap: spacing.sm }}>
            <Txt variant="footnote" color="textSecondary" weight="600">{t('food.categories')}</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
              {CATEGORIES.map((c) => <Chip key={c} label={t(`food.category.${c}`)} onPress={() => setQuery(CATEGORY_SEARCH[c])} />)}
            </ScrollView>
          </View>
          <Segmented<Tab>
            testID="food-tabs"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'recent', label: t('food.recent') },
              { value: 'favorites', label: t('food.favorites') },
              { value: 'frequent', label: t('food.frequent') },
              ...(mode === 'log' ? [{ value: 'meals' as Tab, label: t('meals.meals') }, { value: 'recipes' as Tab, label: t('recipes.recipes') }] : []),
            ]}
          />
          <Card padded={false}>
            {tab === 'recent' && (recents.length ? recents.map(savedRow) : <EmptyState icon="history" title={t('food.noRecents')} message={t('food.noRecentsHint')} />)}
            {tab === 'favorites' && (favorites.length ? favorites.map(savedRow) : <EmptyState icon="star" title={t('food.noFavorites')} message={t('food.noFavoritesHint')} />)}
            {tab === 'frequent' && (frequent.length ? frequent.map((x) => savedRow(x.food)) : <EmptyState icon="chart" title={t('food.noFrequent')} />)}
            {tab === 'meals' &&
              (meals.length ? (
                meals.map((m) => {
                  const tot = mealTotals(m);
                  return (
                    <FoodRow key={m.id} name={m.name} brand={t('meals.itemsCount', { count: m.items.length })} kcal={tot.calories} basis={t('meals.total')} source="user" verified={false} estimated={false}
                      onPress={() => { const n = logSavedMeal(m, meal, date); haptics.success(); if (n) router.back(); }} />
                  );
                })
              ) : <EmptyState icon="meal" title={t('meals.none')} message={t('meals.noneHint')} />)}
            {tab === 'recipes' &&
              (recipes.length ? (
                recipes.map((r) => (
                  <FoodRow key={r.id} name={r.name} brand={null} kcal={r.calories / r.servings} basis={t('food.per', { amount: t('units.serving', { count: 1 }) })} source="recipe" verified={false} estimated={false}
                    onPress={() => router.push({ pathname: '/food/detail', params: { recipeId: r.id, meal, date } })} />
                ))
              ) : <EmptyState icon="recipe" title={t('recipes.none')} actionLabel={t('recipes.create')} onAction={() => router.push('/food/recipe/new')} />)}
          </Card>
        </>
      ) : (
        <>
          {local.length ? (
            <View style={{ gap: spacing.sm }}>
              <Txt variant="footnote" color="textSecondary" weight="600">{t('food.myFoods')}</Txt>
              <Card padded={false}>{local.map(savedRow)}</Card>
            </View>
          ) : null}
          <View style={{ gap: spacing.sm }}>
            <Txt variant="footnote" color="textSecondary" weight="600">{t('food.databaseResults')}</Txt>
            {translated && isArabic(q) ? <Txt variant="caption" color="textTertiary">{t('food.translatedQuery', { q: translated })}</Txt> : null}
            {error ? <Banner tone="warning" message={error} /> : failed.length === 1 ? <Banner tone="info" message={t('food.partialResults', { source: t(`sources.${failed[0]}`) })} /> : null}
            {loading ? <Loading label={t('food.searching')} /> : null}
            {!loading && remote.length > 0 ? (
              <Card padded={false} testID="remote-results">
                {remote.map((f) => (
                  <FoodRow key={`${f.source}:${f.source_ref}`} testID={`remote-${f.name}`} name={i18n.language === 'ar' && f.name_ar ? f.name_ar : f.name} brand={f.brand} kcal={f.calories} basis={t('food.per', { amount: `100 ${t(`units.${f.base_unit}`)}` })} source={f.source} verified={f.is_verified} estimated={f.is_estimated} onPress={() => openRemote(f)} />
                ))}
              </Card>
            ) : null}
            {!loading && !remote.length && !local.length && !error ? (
              <EmptyState icon="search" title={t('food.noResults', { q })} message={t('food.noResultsHint')} actionLabel={t('food.createFood')} onAction={() => router.push({ pathname: '/food/custom', params: { meal, date, name: q } })} />
            ) : null}
          </View>
          <Txt variant="caption" color="textTertiary">{t('food.sourcesNote')}</Txt>
        </>
      )}
    </Screen>
  );
}

function FoodRow({ name, brand, kcal, basis, source, verified, estimated, onPress, testID }: { name: string; brand: string | null; kcal: number; basis: string; source: string; verified: boolean; estimated: boolean; onPress: () => void; testID?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${name}${brand ? ', ' + brand : ''}, ${Math.round(kcal)} ${t('units.kcal')} ${basis}`} onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.surfaceMuted : 'transparent', borderTopWidth: 0.5, borderColor: theme.separator })}>
      <View style={{ flex: 1, gap: 3 }}>
        <Txt variant="body" numberOfLines={2}>{name}</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
          {brand ? <Txt variant="footnote" color="textSecondary" numberOfLines={1}>{brand}</Txt> : null}
          <SourceBadge source={source} verified={verified} estimated={estimated} label={sourceLabel({ source, is_verified: verified, is_estimated: estimated })} />
        </View>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Txt variant="headline" tabular>{u.kcal(kcal)}</Txt>
        <Txt variant="caption" color="textTertiary">{basis}</Txt>
      </View>
      <Icon name="plus" size={16} color={theme.primary} weight="bold" />
    </Pressable>
  );
}
