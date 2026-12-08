import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Banner, Button, Footer, NumberField, Screen, Section, Segmented, TextField, Txt } from '@/components/ui';
import { createCustomFood } from '@/features/nutrition';
import { haptics } from '@/lib/haptics';
import { caloriesMismatch, validateFoodNutrients } from '@/lib/nutrition';
import { useDb, updateRow } from '@/store/db';
import { spacing } from '@/theme';
import type { FoodItem, Nutrients } from '@/types/models';

type Basis = 'g' | 'ml' | 'serving';

/**
 * Create (or edit) a user food from a nutrition label. Values are exactly what the user enters;
 * the food is marked "user-created" everywhere it appears.
 */
export default function CustomFood() {
  const { t } = useTranslation();
  const p = useLocalSearchParams<{ id?: string; barcode?: string; name?: string; meal?: string; date?: string }>();
  const existing = useDb((s) => (p.id ? s.food_items[p.id] : undefined));
  const [name, setName] = useState(existing?.name ?? p.name ?? '');
  const [brand, setBrand] = useState(existing?.brand ?? '');
  const [barcode, setBarcode] = useState(existing?.barcode ?? p.barcode ?? '');
  const [basis, setBasis] = useState<Basis>(existing?.base_unit ?? 'g');
  const [baseAmount, setBaseAmount] = useState<number | null>(existing?.base_amount ?? 100);
  const [servingLabel, setServingLabel] = useState(existing?.servings[0]?.label ?? '');
  const [servingAmount, setServingAmount] = useState<number | null>(existing?.servings[0]?.amount ?? null);
  const [n, setN] = useState<Record<keyof Nutrients, number | null>>({
    calories: existing?.calories ?? null,
    protein_g: existing?.protein_g ?? null,
    carbs_g: existing?.carbs_g ?? null,
    fat_g: existing?.fat_g ?? null,
    fiber_g: existing?.fiber_g ?? null,
    sugar_g: existing?.sugar_g ?? null,
    sat_fat_g: existing?.sat_fat_g ?? null,
    sodium_mg: existing?.sodium_mg ?? null,
  });
  const [submitted, setSubmitted] = useState(false);
  const set = (k: keyof Nutrients) => (v: number | null) => setN((s) => ({ ...s, [k]: v }));

  const nutrients: Nutrients = {
    calories: n.calories ?? NaN,
    protein_g: n.protein_g ?? 0,
    carbs_g: n.carbs_g ?? 0,
    fat_g: n.fat_g ?? 0,
    fiber_g: n.fiber_g,
    sugar_g: n.sugar_g,
    sat_fat_g: n.sat_fat_g,
    sodium_mg: n.sodium_mg,
  };
  const problems = [...new Set([...(name.trim() ? [] : ['errors.nameRequired']), ...(n.calories == null ? ['errors.caloriesRequired'] : []), ...(baseAmount && baseAmount > 0 ? [] : ['errors.amountRequired']), ...validateFoodNutrients(nutrients)])];
  const mismatch = n.calories != null && caloriesMismatch(nutrients);
  const servingOk = !servingLabel.trim() || (servingAmount != null && servingAmount > 0);

  const save = () => {
    setSubmitted(true);
    if (problems.length || !servingOk) return;
    const fields = {
      name: name.trim(),
      name_ar: null,
      brand: brand.trim() || null,
      brand_id: null,
      barcode: barcode.replace(/\D/g, '') || null,
      is_estimated: false,
      category: null,
      base_amount: basis === 'serving' ? 1 : baseAmount!,
      base_unit: basis,
      servings: servingLabel.trim() && servingAmount ? [{ label: servingLabel.trim(), amount: servingAmount }] : [],
      notes: null,
      ...nutrients,
    } satisfies Partial<FoodItem>;
    let food: FoodItem;
    if (existing) {
      updateRow('food_items', existing.id, fields);
      food = { ...existing, ...fields };
    } else {
      food = createCustomFood(fields);
    }
    haptics.success();
    if (p.meal || p.date) router.replace({ pathname: '/food/detail', params: { foodId: food.id, meal: p.meal, date: p.date } });
    else router.back();
  };

  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <Txt variant="footnote" color="textSecondary">{t('customFood.intro')}</Txt>
        <Section title={t('customFood.details')}>
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <TextField testID="custom-name" label={t('customFood.name')} value={name} onChangeText={setName} error={submitted && !name.trim() ? t('errors.nameRequired') : null} />
            <TextField label={t('customFood.brand')} value={brand} onChangeText={setBrand} placeholder={t('common.optional')} />
            <TextField label={t('customFood.barcode')} value={barcode} onChangeText={setBarcode} keyboardType="number-pad" placeholder={t('common.optional')} />
          </View>
        </Section>
        <Section title={t('customFood.valuesPer')} footer={t('customFood.valuesPerHint')}>
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <Segmented<Basis> value={basis} onChange={setBasis} options={[{ value: 'g', label: t('units.g') }, { value: 'ml', label: t('units.ml') }, { value: 'serving', label: t('units.serving', { count: 1 }) }]} />
            {basis !== 'serving' ? <NumberField testID="custom-base" label={t('customFood.referenceAmount')} value={baseAmount} onChange={setBaseAmount} unit={t(`units.${basis}`)} min={0.1} max={10000} decimals={1} /> : null}
          </View>
        </Section>
        <Section title={t('customFood.nutrition')}>
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <NumberField testID="custom-calories" label={t('nutrients.calories')} value={n.calories} onChange={set('calories')} unit={t('units.kcal')} min={0} max={10000} decimals={1} error={submitted && n.calories == null ? t('errors.caloriesRequired') : null} />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}><NumberField testID="custom-protein" label={t('nutrients.protein')} value={n.protein_g} onChange={set('protein_g')} unit={t('units.g')} min={0} max={1000} decimals={1} /></View>
              <View style={{ flex: 1 }}><NumberField testID="custom-carbs" label={t('nutrients.carbs')} value={n.carbs_g} onChange={set('carbs_g')} unit={t('units.g')} min={0} max={1000} decimals={1} /></View>
              <View style={{ flex: 1 }}><NumberField testID="custom-fat" label={t('nutrients.fat')} value={n.fat_g} onChange={set('fat_g')} unit={t('units.g')} min={0} max={1000} decimals={1} /></View>
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}><NumberField label={t('nutrients.fiber')} value={n.fiber_g} onChange={set('fiber_g')} unit={t('units.g')} min={0} max={1000} decimals={1} placeholder="–" /></View>
              <View style={{ flex: 1 }}><NumberField label={t('nutrients.sugar')} value={n.sugar_g} onChange={set('sugar_g')} unit={t('units.g')} min={0} max={1000} decimals={1} placeholder="–" /></View>
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}><NumberField label={t('nutrients.satFat')} value={n.sat_fat_g} onChange={set('sat_fat_g')} unit={t('units.g')} min={0} max={1000} decimals={1} placeholder="–" /></View>
              <View style={{ flex: 1 }}><NumberField label={t('nutrients.sodium')} value={n.sodium_mg} onChange={set('sodium_mg')} unit={t('units.mg')} min={0} max={100000} decimals={0} placeholder="–" /></View>
            </View>
          </View>
        </Section>
        <Section title={t('customFood.serving')} footer={t('customFood.servingHint')}>
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <TextField label={t('customFood.servingLabel')} value={servingLabel} onChangeText={setServingLabel} placeholder={t('customFood.servingPlaceholder')} />
            {servingLabel.trim() ? (
              <NumberField label={t('customFood.servingAmount', { unit: basis === 'serving' ? t('units.serving', { count: 2 }) : t(`units.${basis}`) })} value={servingAmount} onChange={setServingAmount} min={0.01} max={10000} decimals={2} error={submitted && !servingOk ? t('errors.amountRequired') : null} />
            ) : null}
          </View>
        </Section>
        {submitted && problems.length ? <Banner tone="danger" message={problems.map((k) => t(k)).join('\n')} /> : null}
        {mismatch ? <Banner tone="warning" message={t('customFood.mismatch')} /> : null}
      </Screen>
      <Footer>
        <Button testID="save-custom-food" title={existing ? t('common.save') : t('customFood.create')} onPress={save} />
      </Footer>
    </>
  );
}
