import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, ScrollView, View } from 'react-native';

import { Button, Chip, EmptyState, Footer, Icon, TextField, Txt } from '@/components/ui';
import { addExercisesToSession, addExercisesToTemplate, searchExercises, useExercises } from '@/features/workouts';
import { haptics } from '@/lib/haptics';
import { spacing, useTheme } from '@/theme';
import { MUSCLE_GROUPS, type Exercise, type MuscleGroup } from '@/types/models';

const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'ez_bar', 'medicine_ball', 'exercise_ball', 'other', 'none'];

/**
 * Exercise library. mode=session|template adds the selection to that workout/template;
 * mode=browse opens exercise details.
 */
export default function ExercisePicker() {
  const { t } = useTranslation();
  const theme = useTheme();
  const p = useLocalSearchParams<{ mode?: 'session' | 'template' | 'browse'; id?: string }>();
  const mode = p.mode ?? 'browse';
  const all = useExercises();
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleGroup | 'all'>('all');
  const [equipment, setEquipment] = useState<string | 'all'>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const list = useMemo(() => searchExercises(all, query, muscle, equipment).sort((a, b) => (a.user_id ? 0 : 1) - (b.user_id ? 0 : 1) || a.name.localeCompare(b.name)), [all, query, muscle, equipment]);

  const toggle = (e: Exercise) => {
    if (mode === 'browse') return router.push(`/workout/exercise/${e.id}`);
    haptics.tap();
    setSelected((s) => (s.includes(e.id) ? s.filter((x) => x !== e.id) : [...s, e.id]));
  };

  const add = () => {
    if (!p.id || !selected.length) return;
    if (mode === 'session') addExercisesToSession(p.id, selected);
    else addExercisesToTemplate(p.id, selected);
    haptics.success();
    router.back();
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={{ padding: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm }}>
        <TextField testID="exercise-search" value={query} onChangeText={setQuery} placeholder={t('workouts.searchExercises')} accessibilityLabel={t('workouts.searchExercises')} autoCorrect={false} clearButtonMode="while-editing" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          <Chip label={t('muscles.all')} selected={muscle === 'all'} onPress={() => setMuscle('all')} />
          {MUSCLE_GROUPS.map((m) => <Chip key={m} testID={`muscle-${m}`} label={t(`muscles.${m}`)} selected={muscle === m} onPress={() => setMuscle(muscle === m ? 'all' : m)} />)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          <Chip label={t('equipment.all')} selected={equipment === 'all'} onPress={() => setEquipment('all')} />
          {EQUIPMENT.map((e) => <Chip key={e} label={t(`equipment.${e}`)} selected={equipment === e} onPress={() => setEquipment(equipment === e ? 'all' : e)} />)}
        </ScrollView>
      </View>
      <FlatList
        data={list}
        keyExtractor={(e) => e.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 120 }}
        initialNumToRender={20}
        ListHeaderComponent={
          <Pressable onPress={() => router.push({ pathname: '/workout/new-exercise', params: { name: query } })} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }} accessibilityRole="button">
            <Icon name="plus" color={theme.primary} />
            <Txt variant="body" style={{ color: theme.primary }}>{t('workouts.createExercise')}</Txt>
          </Pressable>
        }
        ListEmptyComponent={<EmptyState icon="search" title={t('workouts.noExercisesFound')} />}
        renderItem={({ item: e }) => {
          const isSel = selected.includes(e.id);
          return (
            <Pressable
              testID={`exercise-${e.name}`}
              onPress={() => toggle(e)}
              accessibilityRole={mode === 'browse' ? 'button' : 'checkbox'}
              accessibilityState={mode === 'browse' ? undefined : { checked: isSel }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: isSel ? theme.primarySoft : pressed ? theme.surfaceMuted : 'transparent' })}>
              <View style={{ width: 48, height: 48, borderRadius: 10, overflow: 'hidden', backgroundColor: theme.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
                {e.images[0] ? <Image source={{ uri: e.images[0] }} style={{ width: 48, height: 48 }} contentFit="cover" cachePolicy="disk" accessibilityIgnoresInvertColors /> : <Icon name="workouts" color={theme.textTertiary} />}
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="body" numberOfLines={1}>{e.name}</Txt>
                <Txt variant="caption" color="textSecondary">{t(`muscles.${e.primary_muscle}`)} · {t(`equipment.${e.equipment}`)}{e.user_id ? ` · ${t('workouts.custom')}` : ''}</Txt>
              </View>
              {mode !== 'browse' ? <Icon name={isSel ? 'check' : 'plus'} color={isSel ? theme.primary : theme.textTertiary} /> : <Icon name="chevronForward" color={theme.textTertiary} size={14} />}
            </Pressable>
          );
        }}
      />
      {mode !== 'browse' ? (
        <Footer>
          <Button testID="add-selected-exercises" disabled={!selected.length} title={selected.length ? t('workouts.addCount', { count: selected.length }) : t('workouts.selectExercises')} onPress={add} />
        </Footer>
      ) : null}
    </View>
  );
}
