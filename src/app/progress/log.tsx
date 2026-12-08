import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { DateField } from '@/components/DateField';
import { Banner, Button, Footer, NumberField, Screen, Section, TextField, Txt } from '@/components/ui';
import { addMeasurement, MEASUREMENT_FIELDS, MEASUREMENT_LIMITS, updateMeasurement, validateMeasurement, type MeasurementInput } from '@/features/body';
import { writeWeight } from '@/features/health';
import { useUnits } from '@/features/profile';
import { today } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { cmToDisplay, displayToCm, displayToKg, kgToDisplay, round } from '@/lib/units';
import { useDb } from '@/store/db';
import { spacing } from '@/theme';
import type { MeasurementField } from '@/types/models';

const CIRCUMFERENCES: MeasurementField[] = ['waist_cm', 'chest_cm', 'arms_cm', 'thighs_cm', 'hips_cm', 'neck_cm'];

/** Log (or edit) weight, body fat and circumferences. Values are shown in the user's units, stored metric. */
export default function LogMeasurement() {
  const { t } = useTranslation();
  const u = useUnits();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useDb((s) => (id ? s.body_measurements[id] : undefined));
  const toDisplay = (f: MeasurementField, v: number | null | undefined) =>
    v == null ? null : f === 'weight_kg' ? round(kgToDisplay(v, u.weightUnit), 2) : f === 'body_fat_pct' ? v : round(cmToDisplay(v, u.lengthUnit), 1);
  const fromDisplay = (f: MeasurementField, v: number | null) =>
    v == null ? null : f === 'weight_kg' ? round(displayToKg(v, u.weightUnit), 3) : f === 'body_fat_pct' ? v : round(displayToCm(v, u.lengthUnit), 2);

  const [date, setDate] = useState(existing?.date ?? today());
  const [values, setValues] = useState<Record<MeasurementField, number | null>>(
    () => Object.fromEntries(MEASUREMENT_FIELDS.map((f) => [f, toDisplay(f, existing?.[f])])) as Record<MeasurementField, number | null>,
  );
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);
  const input: MeasurementInput = Object.fromEntries(MEASUREMENT_FIELDS.map((f) => [f, fromDisplay(f, values[f])]));
  const invalid = validateMeasurement(input);
  const empty = MEASUREMENT_FIELDS.every((f) => values[f] == null);

  const unitFor = (f: MeasurementField) => (f === 'weight_kg' ? u.weightLabel : f === 'body_fat_pct' ? '%' : u.lengthLabel);
  const limitText = (f: MeasurementField) => {
    const [lo, hi] = MEASUREMENT_LIMITS[f];
    return t('progress.allowedRange', { min: u.num(toDisplay(f, lo), 0), max: u.num(toDisplay(f, hi), 0), unit: unitFor(f) });
  };
  const field = (f: MeasurementField, testID?: string) => (
    <NumberField
      key={f}
      testID={testID}
      label={t(`measurements.${f}`)}
      value={values[f]}
      onChange={(v) => setValues((s) => ({ ...s, [f]: v }))}
      unit={unitFor(f)}
      decimals={f === 'weight_kg' ? 2 : 1}
      error={invalid.includes(f) && values[f] != null ? limitText(f) : null}
    />
  );

  const save = () => {
    setSubmitted(true);
    if (invalid.length || empty) return;
    if (existing) updateMeasurement(existing.id, { ...input, date, notes: notes || null });
    else {
      const row = addMeasurement({ ...input, date, notes: notes || null });
      void writeWeight(row).catch(() => undefined);
    }
    haptics.success();
    router.back();
  };

  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <DateField label={t('common.date')} value={date} onChange={setDate} max={today()} />
        <Section title={t('progress.body')}>
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            {field('weight_kg', 'weight-input')}
            {field('body_fat_pct')}
          </View>
        </Section>
        <Section title={t('progress.circumferences')} footer={t('progress.circumferenceHint')}>
          <View style={{ padding: spacing.lg, gap: spacing.md }}>{CIRCUMFERENCES.map((f) => field(f))}</View>
        </Section>
        <TextField label={t('workouts.notes')} value={notes} onChangeText={setNotes} placeholder={t('common.optional')} multiline />
        {submitted && empty ? <Banner tone="warning" message={t('progress.enterAValue')} /> : null}
        <Txt variant="caption" color="textTertiary">{t('progress.weighTip')}</Txt>
      </Screen>
      <Footer>
        <Button testID="save-measurement" title={t('common.save')} disabled={!!invalid.length} onPress={save} />
      </Footer>
    </>
  );
}
