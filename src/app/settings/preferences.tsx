import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Banner, NumberField, Row, Screen, Section, Segmented, Toggle, Txt } from '@/components/ui';
import { saveProfile, useProfile } from '@/features/profile';
import { applyLanguage, type Language } from '@/i18n';
import { notify } from '@/lib/dialogs';

export default function Preferences() {
  const { t } = useTranslation();
  const p = useProfile();
  const [water, setWater] = useState<number | null>(p.water_target_ml);
  return (
    <Screen keyboard>
      <Section title={t('settings.units')}>
        <Row title={t('settings.weightUnit')} right={<Segmented testID="pref-unitw" value={p.unit_weight} onChange={(v) => saveProfile({ unit_weight: v })} options={[{ value: 'kg', label: t('units.kg') }, { value: 'lb', label: t('units.lb') }]} />} />
        <Row title={t('settings.lengthUnit')} right={<Segmented value={p.unit_length} onChange={(v) => saveProfile({ unit_length: v })} options={[{ value: 'cm', label: t('units.cm') }, { value: 'in', label: t('units.in') }]} />} />
      </Section>
      <Section title={t('settings.language')} footer={t('settings.languageFooter')}>
        <Row
          title={t('settings.language')}
          right={
            <Segmented<Language>
              testID="pref-language"
              value={p.language}
              onChange={async (lang) => {
                saveProfile({ language: lang });
                const reloading = await applyLanguage(lang);
                if (!reloading && lang === 'ar') notify(t('settings.restartForRtl'));
              }}
              options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]}
            />
          }
        />
      </Section>
      <Section title={t('settings.theme')}>
        <Row
          title={t('settings.appearance')}
          right={<Segmented testID="pref-theme" value={p.theme} onChange={(v) => saveProfile({ theme: v })} options={[{ value: 'system', label: t('settings.themeSystem') }, { value: 'light', label: t('settings.themeLight') }, { value: 'dark', label: t('settings.themeDark') }]} />}
        />
      </Section>
      <Section title={t('water.title')}>
        <NumberField
          testID="pref-water"
          label={t('water.dailyTarget')}
          unit={t('units.ml')}
          value={water}
          decimals={0}
          min={250}
          max={10000}
          onChange={(v) => {
            setWater(v);
            if (v != null && v >= 250 && v <= 10000) saveProfile({ water_target_ml: v });
          }}
        />
      </Section>
      <Section title={t('settings.calorieBudget')} footer={t('settings.exerciseCaloriesFooter')}>
        <Row title={t('settings.addExerciseCalories')} right={<Toggle value={p.add_exercise_calories} onChange={(v) => saveProfile({ add_exercise_calories: v })} accessibilityLabel={t('settings.addExerciseCalories')} />} />
      </Section>
      {p.unit_weight === 'lb' ? <Banner tone="info" message={t('settings.unitsStoredMetric')} /> : <Txt variant="caption" color="textTertiary">{t('settings.unitsStoredMetric')}</Txt>}
    </Screen>
  );
}
