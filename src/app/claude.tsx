import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Banner, Button, Card, Footer, Icon, Screen, SourceBadge, TextField, Toggle, Txt } from '@/components/ui';
import {
  applyFoods, applyMealPlan, applyMeasurements, applyProgram, applyWorkout, CLAUDE_INSTRUCTIONS, displayFoodName, exerciseLibrary, instructionsOutdated,
  markInstructionsCopied, parseClaudeReply, planExercises, planMealName, planProgram, previousImportDate, rememberImport, templateName, workoutStart,
  type ExercisePlan, type ImportedMealPlan, type ImportedMeasurement, type ImportedWorkout, type ParsedImport, type ProgramPlan,
} from '@/features/claudeImport';
import { loadMealPlan, saveMealPlan, useMealPlan } from '@/features/mealPlan';
import { useUnits } from '@/features/profile';
import { shortDate } from '@/i18n';
import { haptics } from '@/lib/haptics';
import { useRows } from '@/store/db';
import { useSelectedDate } from '@/store/ui';
import { spacing, useTheme } from '@/theme';

/**
 * Add from Claude: paste the block Claude wrote, check the preview, confirm.
 * Nothing is saved until the user taps the add button.
 */
export default function AddFromClaude() {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [pasteFailed, setPasteFailed] = useState(false);
  const [done, setDone] = useState<{ summary: string; plan: boolean; programs: boolean } | null>(null);
  const [outdated, setOutdated] = useState(false);
  const [replacePlan, setReplacePlan] = useState(true);
  const existingPlan = useMealPlan((s) => s.plan);
  const [seenAt, setSeenAt] = useState<{ fingerprint: string; at: string } | null>(null);
  const customExercises = useRows('exercise_library'); // re-plan if the library changes while open
  const parsed = useMemo(() => (text.trim() ? parseClaudeReply(text) : null), [text]);
  const result = parsed && !('error' in parsed) ? parsed : null;
  const plans = useMemo(
    () => (result ? result.workouts.map((w) => planExercises(w, exerciseLibrary())) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, customExercises],
  );
  const programPlans = useMemo(
    () => (result ? result.programs.map((p) => planProgram(p, exerciseLibrary())) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, customExercises],
  );

  useEffect(() => {
    void loadMealPlan();
    void instructionsOutdated().then(setOutdated);
  }, []);

  const fingerprint = result?.fingerprint;
  useEffect(() => {
    if (!fingerprint) return;
    let cancelled = false;
    void previousImportDate(fingerprint).then((at) => {
      if (!cancelled && at) setSeenAt({ fingerprint, at });
    });
    return () => {
      cancelled = true;
    };
  }, [fingerprint]);
  const duplicateOf = seenAt && seenAt.fingerprint === fingerprint ? seenAt.at : null;

  const paste = async () => {
    setPasteFailed(false);
    try {
      const value = await Clipboard.getStringAsync();
      if (value.trim()) setText(value);
      else setPasteFailed(true);
    } catch {
      setPasteFailed(true);
    }
  };

  const copyInstructions = async () => {
    await Clipboard.setStringAsync(CLAUDE_INSTRUCTIONS);
    await markInstructionsCopied();
    haptics.success();
    setCopied(true);
    setOutdated(false);
  };

  const add = async (r: ParsedImport) => {
    if (r.foods.length) applyFoods(r.foods);
    r.workouts.forEach((w, i) => applyWorkout(w, plans[i]));
    if (r.measurements.length) applyMeasurements(r.measurements);
    programPlans.forEach((p) => applyProgram(p));
    if (r.mealPlan) {
      const saved = applyMealPlan(r.mealPlan, replacePlan && existingPlan ? existingPlan.mealIds : []);
      await saveMealPlan(r.mealPlan.name, saved.map((m) => m.id), r.mealPlan.shopping);
    }
    void rememberImport(r.fingerprint);
    haptics.success();
    const firstDate = r.foods[0]?.date ?? r.workouts[0]?.date;
    if (firstDate) useSelectedDate.setState({ date: firstDate });
    const parts = [
      r.foods.length ? t('claude.summary.foods', { count: r.foods.length }) : null,
      r.workouts.length ? t('claude.summary.workouts', { count: r.workouts.length }) : null,
      r.measurements.length ? t('claude.summary.measurements', { count: r.measurements.length }) : null,
      r.programs.length ? t('claude.summary.routines', { count: r.programs.reduce((n, p) => n + p.days.length, 0) }) : null,
      r.mealPlan ? t('claude.summary.planMeals', { count: r.mealPlan.meals.length }) : null,
    ].filter(Boolean);
    setDone({ summary: parts.join(' · '), plan: !!r.mealPlan, programs: r.programs.length > 0 });
    setText('');
  };

  if (done) {
    return (
      <Screen contentContainerStyle={{ gap: spacing.lg }}>
        <Banner tone="success" title={t('claude.addedTitle')} message={t('claude.addedMessage', { summary: done.summary })} />
        {done.plan ? <Button testID="claude-open-plan" variant="tinted" icon="calendar" title={t('plan.open')} onPress={() => router.replace('/food/plan')} /> : null}
        {done.programs ? <Button variant="tinted" icon="workouts" title={t('claude.openRoutines')} onPress={() => { router.back(); router.navigate('/workouts'); }} /> : null}
        <Button testID="claude-done" title={t('common.done')} onPress={() => router.back()} />
        <Button variant="secondary" title={t('claude.addMore')} onPress={() => setDone(null)} />
      </Screen>
    );
  }

  const count = result ? result.foods.length + result.workouts.length + result.measurements.length + result.programs.length + (result.mealPlan ? 1 : 0) : 0;
  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        {outdated && !copied ? <Banner tone="info" icon="sparkles" title={t('claude.updatedTitle')} message={t('claude.updatedMessage')} /> : null}
        {!text || outdated ? <HowItWorks copied={copied} onCopy={copyInstructions} /> : null}

        <Button testID="claude-paste" icon="paste" title={t('claude.paste')} onPress={paste} />
        {pasteFailed ? <Banner tone="warning" message={t('claude.pasteFailed')} /> : null}
        <TextField
          testID="claude-text"
          label={t('claude.replyLabel')}
          value={text}
          onChangeText={setText}
          placeholder={t('claude.replyPlaceholder')}
          multiline
          autoCorrect={false}
          autoCapitalize="none"
          style={{ minHeight: 96, maxHeight: 180, textAlignVertical: 'top' }}
        />
        {text ? <Button size="sm" variant="plain" full={false} title={t('claude.clear')} onPress={() => setText('')} /> : null}

        {parsed && 'error' in parsed ? <Banner tone="danger" title={t('claude.cantRead')} message={t(`claude.errors.${parsed.error}`)} /> : null}
        {result ? <Preview result={result} plans={plans} duplicateOf={duplicateOf} /> : null}
        {result?.measurements.length ? <MeasurementsPreview list={result.measurements} /> : null}
        {programPlans.map((p, i) => <ProgramPreview key={`${p.program.name}-${i}`} plan={p} index={i} />)}
        {result?.mealPlan ? <MealPlanPreview plan={result.mealPlan} replacing={existingPlan ? existingPlan.name : null} replace={replacePlan} onReplace={setReplacePlan} /> : null}
      </Screen>
      {result && count ? (
        <Footer>
          <Button testID="claude-add" title={t('claude.addItems', { count })} onPress={() => void add(result)} />
        </Footer>
      ) : null}
    </>
  );
}

function HowItWorks({ copied, onCopy }: { copied: boolean; onCopy: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const steps = [t('claude.step1'), t('claude.step2'), t('claude.step3')];
  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="sparkles" color={theme.primary} />
        <Txt variant="headline">{t('claude.howTitle')}</Txt>
      </View>
      {steps.map((s, i) => (
        <View key={s} style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Txt variant="subhead" weight="600" color="primary">{i + 1}.</Txt>
          <Txt variant="subhead" style={{ flex: 1 }}>{s}</Txt>
        </View>
      ))}
      <Button testID="claude-copy-instructions" variant="tinted" icon={copied ? 'check' : 'copy'} title={copied ? t('claude.copied') : t('claude.copyInstructions')} onPress={onCopy} />
      <Txt variant="caption" color="textSecondary">{t('claude.instructionsHint')}</Txt>
    </Card>
  );
}

function Preview({ result, plans, duplicateOf }: { result: ParsedImport; plans: ExercisePlan[][]; duplicateOf: string | null }) {
  const { t } = useTranslation();
  const u = useUnits();
  const total = result.foods.reduce((s, f) => s + f.calories, 0);
  return (
    <View style={{ gap: spacing.md }} testID="claude-preview">
      {duplicateOf ? <Banner tone="warning" message={t('claude.duplicate', { date: shortDate(duplicateOf) })} /> : null}
      {result.problems.length ? (
        <Banner tone="warning" title={t('claude.skipped', { count: result.problems.length })} message={result.problems.join('\n')} />
      ) : null}

      {result.foods.length ? (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Txt variant="title3" accessibilityRole="header">{t('claude.foods')}</Txt>
            <Txt variant="subhead" color="textSecondary" tabular>{`${u.kcal(total)} ${t('units.kcal')}`}</Txt>
          </View>
          {result.foods.map((f, i) => (
            <Card key={`${f.name}-${i}`} style={{ gap: 6 }} testID={`claude-food-${i}`}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
                <Txt variant="headline" style={{ flex: 1 }}>{displayFoodName(f)}</Txt>
                <Txt variant="headline" tabular>{`${u.kcal(f.calories)} ${t('units.kcal')}`}</Txt>
              </View>
              <Txt variant="footnote" color="textSecondary">
                {`${t(`meals.${f.meal}`)} · ${shortDate(f.date)} · ${t('macros.p')} ${u.num(f.protein_g)} · ${t('macros.c')} ${u.num(f.carbs_g)} · ${t('macros.f')} ${u.num(f.fat_g)} ${t('units.g')}`}
              </Txt>
              <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
                <SourceBadge source="user" estimated={!f.fromLabel} label={f.fromLabel ? t('claude.fromLabel') : t('claude.estimated')} />
                {f.save ? <SourceBadge source="user" label={t('claude.savedToMyFoods')} /> : null}
              </View>
            </Card>
          ))}
          <Txt variant="caption" color="textTertiary">{t('claude.estimateNote')}</Txt>
        </>
      ) : null}

      {result.workouts.map((w, i) => <WorkoutPreview key={`${w.name}-${i}`} w={w} plans={plans[i] ?? []} index={i} />)}
    </View>
  );
}

function WorkoutPreview({ w, plans, index }: { w: ImportedWorkout; plans: ExercisePlan[]; index: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const start = workoutStart(w);
  const time = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <Card style={{ gap: spacing.md }} testID={`claude-workout-${index}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="workouts" color={theme.strength} />
        <Txt variant="headline" style={{ flex: 1 }}>{w.name}</Txt>
      </View>
      <Txt variant="footnote" color="textSecondary">
        {[shortDate(w.date), w.startTime ? time : null, w.durationMin ? t('claude.minutes', { count: w.durationMin }) : t('claude.noDuration')].filter(Boolean).join(' · ')}
      </Txt>
      {plans.map(({ imported, match }, i) => (
        <View key={`${imported.name}-${i}`} style={{ gap: 2 }}>
          <Txt variant="subhead" weight="600">{match ? match.name : imported.name}</Txt>
          <Txt variant="caption" color="textSecondary">
            {imported.sets
              .map((s) =>
                s.reps != null
                  ? s.weight_kg ? `${u.weight(s.weight_kg)} × ${s.reps}` : `${s.reps} ${t('claude.reps')}`
                  : s.distance_m != null ? `${u.num(s.distance_m / 1000, 2)} km` : `${s.duration_seconds ?? 0} s`,
              )
              .join(' · ')}
          </Txt>
          {match ? (
            normalize(match.name) !== normalize(imported.name) ? <Txt variant="caption2" color="textTertiary">{t('claude.matchedAs', { name: imported.name })}</Txt> : null
          ) : (
            <Txt variant="caption2" color="warning">
              {imported.muscle ? t('claude.newExercise', { muscle: t(`muscles.${imported.muscle}`) }) : t('claude.newExerciseNoMuscle')}
            </Txt>
          )}
        </View>
      ))}
    </Card>
  );
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

function MeasurementsPreview({ list }: { list: ImportedMeasurement[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  return (
    <Card style={{ gap: spacing.sm }} testID="claude-measurements">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="scale" color={theme.activity} />
        <Txt variant="headline">{t('claude.measurements')}</Txt>
      </View>
      {list.map((m, i) => (
        <Txt key={`${m.date}-${i}`} variant="subhead">
          {[shortDate(m.date), ...Object.entries(m.values).map(([field, v]) =>
            field === 'weight_kg' ? u.weight(v) : field === 'body_fat_pct' ? `${t('measurements.body_fat_pct')} ${u.num(v, 1)} %` : `${t(`measurements.${field}`)} ${u.length(v)}`,
          )].join(' · ')}
        </Txt>
      ))}
    </Card>
  );
}

function ProgramPreview({ plan, index }: { plan: ProgramPlan; index: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Card style={{ gap: spacing.md }} testID={`claude-program-${index}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="list" color={theme.strength} />
        <Txt variant="headline" style={{ flex: 1 }}>{plan.program.name}</Txt>
      </View>
      <Txt variant="footnote" color="textSecondary">{t('claude.programNote', { count: plan.program.days.length })}</Txt>
      {plan.program.days.map((day, d) => (
        <View key={`${day.name}-${d}`} style={{ gap: 4 }}>
          <Txt variant="subhead" weight="600">{templateName(plan.program, day)}</Txt>
          {day.exercises.map((e, i) => {
            const match = plan.matches[d][i];
            const reps = e.repRange ?? (e.sets[0]?.reps != null ? String(e.sets[0].reps) : '–');
            return (
              <Txt key={`${e.name}-${i}`} variant="caption" color={match ? 'textSecondary' : 'warning'}>
                {`${match ? match.name : `${e.name} (${t('claude.newShort')})`} · ${e.sets.length} × ${reps}`}
              </Txt>
            );
          })}
        </View>
      ))}
    </Card>
  );
}

function MealPlanPreview({ plan, replacing, replace, onReplace }: { plan: ImportedMealPlan; replacing: string | null; replace: boolean; onReplace: (v: boolean) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  return (
    <Card style={{ gap: spacing.md }} testID="claude-meal-plan">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="calendar" color={theme.primary} />
        <Txt variant="headline" style={{ flex: 1 }}>{plan.name}</Txt>
      </View>
      {plan.meals.map((m, i) => (
        <View key={`${m.day}-${m.name}-${i}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
          <Txt variant="subhead" style={{ flex: 1 }}>{`${planMealName(m)} · ${t(`meals.${m.meal}`)}`}</Txt>
          <Txt variant="subhead" tabular>{`${u.kcal(m.foods.reduce((n, f) => n + f.calories, 0))} ${t('units.kcal')}`}</Txt>
        </View>
      ))}
      <Txt variant="footnote" color="textSecondary">
        {plan.shopping.length ? t('claude.planShopping', { count: plan.shopping.length }) : t('claude.planNoShopping')}
      </Txt>
      <Txt variant="caption" color="textTertiary">{t('claude.planNote')}</Txt>
      {replacing ? (
        <Pressable onPress={() => onReplace(!replace)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Txt variant="subhead" style={{ flex: 1 }}>{t('claude.replacePlan', { name: replacing })}</Txt>
          <Toggle value={replace} onChange={onReplace} testID="claude-replace-plan" accessibilityLabel={t('claude.replacePlan', { name: replacing })} />
        </Pressable>
      ) : null}
    </Card>
  );
}
