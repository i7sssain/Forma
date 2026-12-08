import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { Banner, Button, Chip, Footer, NumberField, Screen, TextField, Txt } from '@/components/ui';
import { quickAdd } from '@/features/nutrition';
import { today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { caloriesMismatch } from '@/lib/nutrition';
import { spacing } from '@/theme';
import { MEALS, type MealType } from '@/types/models';

/** Quick add: log calories (and optional macros) without a food. Stored as "quick add / estimated". */
export default function QuickAdd() {
  const { t } = useTranslation();
  const p = useLocalSearchParams<{ meal?: MealType; date?: string }>();
  const [meal, setMeal] = useState<MealType>(p.meal && MEALS.includes(p.meal) ? p.meal : 'breakfast');
  const [name, setName] = useState('');
  const [kcal, setKcal] = useState<number | null>(null);
  const [protein, setProtein] = useState<number | null>(null);
  const [carbs, setCarbs] = useState<number | null>(null);
  const [fat, setFat] = useState<number | null>(null);
  const fromMacros = (protein ?? 0) * 4 + (carbs ?? 0) * 4 + (fat ?? 0) * 9;
  const mismatch = kcal != null && (protein != null || carbs != null || fat != null) && caloriesMismatch({ calories: kcal, protein_g: protein ?? 0, carbs_g: carbs ?? 0, fat_g: fat ?? 0 });

  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <Txt variant="footnote" color="textSecondary">{t('quickAdd.intro')}</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          {MEALS.map((m) => <Chip key={m} label={t(`meals.${m}`)} selected={meal === m} onPress={() => setMeal(m)} />)}
        </ScrollView>
        <TextField label={t('quickAdd.description')} value={name} onChangeText={setName} placeholder={t('quickAdd.descriptionPlaceholder')} />
        <NumberField testID="quick-kcal" label={t('nutrients.calories')} value={kcal} onChange={setKcal} unit={t('units.kcal')} min={0} max={10000} decimals={0} autoFocus />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <View style={{ flex: 1 }}><NumberField label={t('nutrients.protein')} value={protein} onChange={setProtein} unit={t('units.g')} min={0} max={1000} decimals={1} placeholder={t('common.optional')} /></View>
          <View style={{ flex: 1 }}><NumberField label={t('nutrients.carbs')} value={carbs} onChange={setCarbs} unit={t('units.g')} min={0} max={1000} decimals={1} placeholder={t('common.optional')} /></View>
          <View style={{ flex: 1 }}><NumberField label={t('nutrients.fat')} value={fat} onChange={setFat} unit={t('units.g')} min={0} max={1000} decimals={1} placeholder={t('common.optional')} /></View>
        </View>
        {kcal == null && fromMacros > 0 ? (
          <Button variant="tinted" size="sm" title={t('quickAdd.useMacroCalories', { kcal: Math.round(fromMacros) })} onPress={() => setKcal(Math.round(fromMacros))} />
        ) : null}
        {mismatch ? <Banner tone="warning" message={t('quickAdd.mismatch', { kcal: Math.round(fromMacros) })} /> : null}
      </Screen>
      <Footer>
        <Button
          testID="quick-add-save"
          title={t('food.addToMeal', { meal: t(`meals.${meal}`) })}
          disabled={kcal == null}
          onPress={() => {
            quickAdd({ meal, date: p.date ?? today(), name: name || t('quickAdd.defaultName'), calories: kcal!, protein_g: protein, carbs_g: carbs, fat_g: fat });
            haptics.success();
            if (router.canDismiss()) router.dismissAll();
            else router.back();
          }}
        />
      </Footer>
    </>
  );
}
