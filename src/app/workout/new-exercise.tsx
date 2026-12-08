import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Chip, Footer, Screen, TextField, Txt } from '@/components/ui';
import { createCustomExercise } from '@/features/workouts';
import { haptics } from '@/lib/haptics';
import { spacing } from '@/theme';
import { MUSCLE_GROUPS, type ExerciseType, type MuscleGroup } from '@/types/models';

const TYPES: ExerciseType[] = ['weight_reps', 'bodyweight_reps', 'weighted_bodyweight', 'assisted_bodyweight', 'duration', 'distance_duration'];
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'ez_bar', 'other'];

export default function NewExercise() {
  const { t } = useTranslation();
  const p = useLocalSearchParams<{ name?: string }>();
  const [name, setName] = useState(p.name ?? '');
  const [primary, setPrimary] = useState<MuscleGroup | null>(null);
  const [secondary, setSecondary] = useState<MuscleGroup[]>([]);
  const [equipment, setEquipment] = useState('barbell');
  const [type, setType] = useState<ExerciseType>('weight_reps');
  const valid = name.trim().length > 1 && primary;

  const group = (title: string, children: React.ReactNode) => (
    <View style={{ gap: spacing.sm }}>
      <Txt variant="footnote" color="textSecondary" weight="600">{title}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{children}</View>
    </View>
  );

  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <TextField testID="new-exercise-name" label={t('workouts.exerciseName')} value={name} onChangeText={setName} />
        {group(t('workouts.primaryMuscle'), MUSCLE_GROUPS.map((m) => <Chip key={m} label={t(`muscles.${m}`)} selected={primary === m} onPress={() => { setPrimary(m); setSecondary((s) => s.filter((x) => x !== m)); }} />))}
        {group(t('workouts.secondaryMuscles'), MUSCLE_GROUPS.filter((m) => m !== primary).map((m) => <Chip key={m} label={t(`muscles.${m}`)} selected={secondary.includes(m)} onPress={() => setSecondary((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]))} />))}
        {group(t('workouts.equipmentLabel'), EQUIPMENT.map((e) => <Chip key={e} label={t(`equipment.${e}`)} selected={equipment === e} onPress={() => setEquipment(e)} />))}
        {group(t('workouts.trackingType'), TYPES.map((x) => <Chip key={x} label={t(`exerciseTypes.${x}`)} selected={type === x} onPress={() => setType(x)} />))}
      </Screen>
      <Footer>
        <Button
          testID="save-new-exercise"
          disabled={!valid}
          title={t('common.save')}
          onPress={() => {
            createCustomExercise({ name: name.trim(), primary_muscle: primary!, secondary_muscles: secondary, equipment, exercise_type: type });
            haptics.success();
            router.back();
          }}
        />
      </Footer>
    </>
  );
}
