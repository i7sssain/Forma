import { router, useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { formatQuantity, sourceLabel } from '@/components/Diary';
import { Banner, Button, Card, Chip, Footer, Icon, NumberField, Screen, SourceBadge, TextField, Toggle, Txt } from '@/components/ui';
import { exerciseLibrary, mealForNow } from '@/features/claudeImport';
import { useUnits } from '@/features/profile';
import { doneExercises, lastWeight, logSaidFoods, logSaidWorkout, type NewFood } from '@/features/sayApply';
import {
  buildCandidates, dateFor, matchWorkoutExercise, parseSentence, portionFor, sumFields, type CandidateMatch, type EntryFields, type FoodQuery, type WorkoutQuery,
} from '@/features/sayLog';
import { discardWorkout } from '@/features/workouts';
import { shortDate } from '@/i18n';
import { today } from '@/lib/dates';
import { showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { deleteRow, useDb } from '@/store/db';
import { useSelectedDate } from '@/store/ui';
import { spacing, useTheme } from '@/theme';
import { MEALS, type Exercise, type MealType } from '@/types/models';

type FoodRow = { key: string; query: FoodQuery; matches: CandidateMatch[] };
type WorkRow = { key: string; query: WorkoutQuery; match: Exercise | null; lastWeight: number | null };

/**
 * Log by sentence: type or dictate "بيضتين وتوست وقهوة" or "بنش 3×10 على 60". Forma matches
 * the words with what the user logged before (their own values), shows what it understood,
 * and logs it after one tap. Nothing is saved before that tap.
 */
export default function SayIt() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const params = useLocalSearchParams<{ meal?: MealType; date?: string }>();
  const selected = params.date ?? useSelectedDate.getState().date ?? today();
  const [text, setText] = useState('');
  const deferred = useDeferredValue(text);
  const [mealOverride, setMealOverride] = useState<MealType | null>(params.meal && MEALS.includes(params.meal) ? params.meal : null);
  const [choice, setChoice] = useState<Record<string, number>>({});
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const [newFoods, setNewFoods] = useState<Record<string, { calories: number | null; protein: number | null; save: boolean }>>({});
  const [done, setDone] = useState<{ summary: string; entryIds: string[]; sessionId: string | null } | null>(null);

  const entries = useDb((s) => s.food_entries);
  const foods = useDb((s) => s.food_items);
  const meals = useDb((s) => s.meals);
  const candidates = useMemo(() => buildCandidates(Object.values(entries), Object.values(foods), Object.values(meals)), [entries, foods, meals]);
  const parsed = useMemo(() => (deferred.trim() ? parseSentence(deferred, candidates) : null), [deferred, candidates]);

  const { foodRows, workRows } = useMemo(() => {
    const f: FoodRow[] = [];
    const w: WorkRow[] = [];
    if (!parsed) return { foodRows: f, workRows: w };
    const done_ = doneExercises();
    const library = exerciseLibrary();
    parsed.items.forEach((item, i) => {
      const key = `${i}|${item.query.raw}`;
      if (item.kind === 'food') f.push({ key, query: item.query, matches: item.matches });
      else {
        const match = matchWorkoutExercise(item.query, done_, library);
        w.push({ key, query: item.query, match, lastWeight: item.query.weightMissing ? lastWeight(match) : null });
      }
    });
    return { foodRows: f, workRows: w };
  }, [parsed]);

  const meal = mealOverride ?? parsed?.context.meal ?? mealForNow();
  const date = parsed ? dateFor(parsed.context, selected) : selected;

  const activeFoods = foodRows.filter((r) => !removed[r.key]);
  const activeWork = workRows.filter((r) => !removed[r.key]);
  const known = activeFoods.filter((r) => r.matches.length);
  const unknown = activeFoods.filter((r) => !r.matches.length);
  const fieldsFor = (r: FoodRow): EntryFields[] => portionFor(r.matches[Math.min(choice[r.key] ?? 0, r.matches.length - 1)].candidate, r.query);
  const knownFields = known.flatMap(fieldsFor);
  const missingCalories = unknown.filter((r) => newFoods[r.key]?.calories == null);
  const total = sumFields([...knownFields, ...unknown.map((r) => ({ calories: (newFoods[r.key]?.calories ?? 0) * (r.query.count ?? 1), protein_g: 0, carbs_g: 0, fat_g: 0 }))]);
  const canAdd = (activeFoods.length > 0 || activeWork.length > 0) && missingCalories.length === 0;

  const add = () => {
    const unknownFoods: NewFood[] = unknown.map((r) => ({
      name: displayName(r.query), count: r.query.count ?? 1, calories: newFoods[r.key]!.calories!, protein_g: newFoods[r.key]?.protein ?? null,
      save: newFoods[r.key]?.save ?? true,
    }));
    const created = activeFoods.length ? logSaidFoods(knownFields, unknownFoods, meal, date) : [];
    const sessionId = activeWork.length
      ? logSaidWorkout(activeWork.map((r) => ({ query: r.query, match: r.match, fillWeight: r.lastWeight })), t('say.workoutName'), date)
      : null;
    haptics.success();
    useSelectedDate.setState({ date });
    const parts = [
      created.length ? t('claude.summary.foods', { count: created.length }) : null,
      sessionId ? t('say.summaryExercises', { count: activeWork.length }) : null,
    ].filter(Boolean);
    setDone({ summary: parts.join(' · '), entryIds: created.map((e) => e.id), sessionId });
    setText('');
    setChoice({});
    setRemoved({});
    setNewFoods({});
  };

  if (done) {
    return (
      <Screen contentContainerStyle={{ gap: spacing.lg }}>
        <Banner tone="success" title={t('claude.addedTitle')} message={t('claude.addedMessage', { summary: done.summary })} />
        <Button testID="say-done" title={t('common.done')} onPress={() => router.back()} />
        <Button testID="say-more" variant="secondary" icon="plus" title={t('say.addMore')} onPress={() => setDone(null)} />
        <Button
          testID="say-undo"
          variant="plain"
          title={t('say.undo')}
          onPress={() => {
            done.entryIds.forEach((id) => deleteRow('food_entries', id));
            if (done.sessionId) discardWorkout(done.sessionId);
            haptics.light();
            setDone(null);
          }}
        />
      </Screen>
    );
  }

  const removeRow = (key: string) => setRemoved((r) => ({ ...r, [key]: true }));

  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <TextField
          testID="say-text"
          value={text}
          onChangeText={setText}
          autoFocus
          multiline
          placeholder={t('say.placeholder')}
          accessibilityLabel={t('say.title')}
          style={{ minHeight: 96, maxHeight: 200, textAlignVertical: 'top', fontSize: 19 }}
        />
        {!text ? (
          <Card style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Icon name="mic" color={theme.primary} />
              <Txt variant="headline" style={{ flex: 1 }}>{t('say.howTitle')}</Txt>
            </View>
            <Txt variant="subhead" color="textSecondary">{t('say.howDictate')}</Txt>
            <Txt variant="subhead" color="textSecondary">{t('say.howExamples')}</Txt>
            <Txt variant="footnote" color="textTertiary">{t('say.howLearns')}</Txt>
          </Card>
        ) : null}

        {activeFoods.length ? (
          <View style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, alignItems: 'center' }}>
              {MEALS.map((m) => <Chip key={m} testID={`say-meal-${m}`} label={t(`meals.${m}`)} selected={m === meal} onPress={() => setMealOverride(m)} />)}
              {date !== today() ? <Txt variant="footnote" color="textSecondary">· {shortDate(date)}</Txt> : null}
            </View>
            {activeFoods.map((r) =>
              r.matches.length ? (
                <KnownFood key={r.key} row={r} index={Math.min(choice[r.key] ?? 0, r.matches.length - 1)} fields={fieldsFor(r)}
                  onChoose={(i) => setChoice((c) => ({ ...c, [r.key]: i }))} onRemove={() => removeRow(r.key)} />
              ) : (
                <UnknownFood key={r.key} row={r} value={newFoods[r.key] ?? { calories: null, protein: null, save: true }}
                  onChange={(v) => setNewFoods((s) => ({ ...s, [r.key]: v }))} onRemove={() => removeRow(r.key)}
                  onSearch={() => router.push({ pathname: '/food/add', params: { meal, date, q: displayName(r.query) } })} />
              ),
            )}
            <Txt testID="say-total" variant="subhead" color="textSecondary" tabular>{t('say.total', { kcal: u.kcal(total.calories), protein: u.num(total.protein_g) })}</Txt>
          </View>
        ) : null}

        {activeWork.length ? (
          <Card style={{ gap: spacing.md }} testID="say-workout">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Icon name="workouts" color={theme.strength} />
              <Txt variant="headline" style={{ flex: 1 }}>{t('say.workoutTitle')}{date !== today() ? ` · ${shortDate(date)}` : ''}</Txt>
            </View>
            {activeWork.map((r) => <WorkoutLine key={r.key} row={r} onRemove={() => removeRow(r.key)} />)}
            <Txt variant="caption" color="textTertiary">{t('say.workoutNote')}</Txt>
          </Card>
        ) : null}
      </Screen>
      {text.trim() ? (
        <Footer>
          {missingCalories.length ? <Txt variant="footnote" color="warning" align="center">{t('say.needCalories', { count: missingCalories.length })}</Txt> : null}
          <Button testID="say-add" icon="check" disabled={!canAdd} title={t('say.add', { count: knownFields.length + unknown.length + activeWork.length })} onPress={add} />
        </Footer>
      ) : null}
    </>
  );
}

const displayName = (q: FoodQuery) => (q.query || q.raw).replace(/^\S/, (c) => c.toUpperCase()).slice(0, 120);

function KnownFood({ row, index, fields, onChoose, onRemove }: { row: FoodRow; index: number; fields: EntryFields[]; onChoose: (i: number) => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const u = useUnits();
  const theme = useTheme();
  const m = row.matches[index];
  const kcal = fields.reduce((s, f) => s + f.calories, 0);
  const first = fields[0];
  const others = row.matches.map((x, i) => ({ x, i })).filter(({ i }) => i !== index);
  return (
    <Card testID={`say-food-${row.query.query}`} style={{ gap: spacing.xs }}
      onPress={() => showActions(row.query.raw, [
        ...others.map(({ x, i }) => ({ label: t('say.useInstead', { name: x.candidate.label }), onPress: () => onChoose(i) })),
        { label: t('common.delete'), destructive: true, onPress: onRemove },
      ])}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="headline" numberOfLines={2}>{m.candidate.label}</Txt>
          <Txt variant="footnote" color="textSecondary">
            {m.candidate.kind === 'meal' ? t('say.savedMeal', { count: fields.length }) : formatQuantity(first, u.num)}
          </Txt>
        </View>
        <Txt variant="headline" tabular>{u.kcal(kcal)} <Txt variant="footnote" color="textSecondary">{t('units.kcal')}</Txt></Txt>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
        <SourceBadge source={first.source} verified={first.is_verified} estimated={first.is_estimated} label={sourceLabel(first)} />
        {!m.complete ? <Txt variant="caption" color="warning">{t('say.check')}</Txt> : null}
        {others.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Txt variant="caption" color="primary">{t('say.otherMatches', { count: others.length })}</Txt>
            <Icon name="chevronDown" size={12} color={theme.primary} />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

function UnknownFood({ row, value, onChange, onRemove, onSearch }: {
  row: FoodRow;
  value: { calories: number | null; protein: number | null; save: boolean };
  onChange: (v: { calories: number | null; protein: number | null; save: boolean }) => void;
  onRemove: () => void;
  onSearch: () => void;
}) {
  const { t } = useTranslation();
  const count = row.query.count ?? 1;
  return (
    <Card testID={`say-unknown-${row.query.query}`} style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Txt variant="headline">{displayName(row.query)}{count !== 1 ? ` × ${count}` : ''}</Txt>
          <Txt variant="footnote" color="warning">{t('say.unknown')}</Txt>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.delete')} onPress={onRemove} hitSlop={10}>
          <Icon name="close" size={18} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <NumberField testID={`say-kcal-${row.query.query}`} label={t('say.kcalEach')} value={value.calories} onChange={(c) => onChange({ ...value, calories: c })} unit={t('units.kcal')} min={0} max={5000} decimals={0} compact />
        </View>
        <View style={{ flex: 1 }}>
          <NumberField label={t('say.proteinEach')} value={value.protein} onChange={(p) => onChange({ ...value, protein: p })} unit={t('units.g')} min={0} max={300} compact />
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Txt variant="subhead" style={{ flex: 1 }}>{t('say.remember')}</Txt>
        <Toggle value={value.save} onChange={(save) => onChange({ ...value, save })} accessibilityLabel={t('say.remember')} />
      </View>
      <Button size="sm" variant="tinted" icon="search" title={t('say.searchInstead')} onPress={onSearch} />
    </Card>
  );
}

function WorkoutLine({ row, onRemove }: { row: WorkRow; onRemove: () => void }) {
  const { t } = useTranslation();
  const u = useUnits();
  const s = row.query.sets[0];
  const weight = s.weight_kg ?? row.lastWeight;
  const parts = [
    s.reps != null ? `${row.query.sets.length} × ${row.query.sets.map((x) => x.reps).filter((x, i, a) => a.indexOf(x) === i).join('/')}` : row.query.sets.length > 1 ? `${row.query.sets.length} ×` : null,
    weight != null ? u.weight(weight) : null,
    s.duration_seconds != null ? s.duration_seconds < 120 ? t('say.seconds', { count: s.duration_seconds }) : t('say.minutes', { count: Math.round(s.duration_seconds / 60) }) : null,
    s.distance_m != null ? `${u.num(s.distance_m / 1000, 2)} ${t('say.km')}` : null,
  ].filter(Boolean);
  return (
    <View testID={`say-exercise-${row.match?.name ?? row.query.query}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="body" weight="600">{row.match?.name ?? row.query.query}</Txt>
        <Txt variant="footnote" color="textSecondary">{parts.join(' · ')}</Txt>
        {!row.match ? <Txt variant="caption" color="warning">{t('say.newExercise')}</Txt> : null}
        {s.weight_kg == null && row.lastWeight != null ? <Txt variant="caption" color="textTertiary">{t('say.lastWeight')}</Txt> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('common.delete')} onPress={onRemove} hitSlop={10}>
        <Icon name="close" size={18} />
      </Pressable>
    </View>
  );
}
