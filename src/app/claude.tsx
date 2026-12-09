import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Banner, Button, Card, Footer, Icon, Screen, SourceBadge, TextField, Txt } from '@/components/ui';
import {
  applyFoods, applyWorkout, CLAUDE_INSTRUCTIONS, displayFoodName, exerciseLibrary, parseClaudeReply, planExercises, previousImportDate, rememberImport,
  workoutStart, type ExercisePlan, type ImportedWorkout, type ParsedImport,
} from '@/features/claudeImport';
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
  const [done, setDone] = useState<{ foods: number; workouts: number; date: string } | null>(null);
  const [seenAt, setSeenAt] = useState<{ fingerprint: string; at: string } | null>(null);
  const customExercises = useRows('exercise_library'); // re-plan if the library changes while open
  const parsed = useMemo(() => (text.trim() ? parseClaudeReply(text) : null), [text]);
  const result = parsed && !('error' in parsed) ? parsed : null;
  const plans = useMemo(
    () => (result ? result.workouts.map((w) => planExercises(w, exerciseLibrary())) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, customExercises],
  );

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
    haptics.success();
    setCopied(true);
  };

  const add = (r: ParsedImport) => {
    if (r.foods.length) applyFoods(r.foods);
    r.workouts.forEach((w, i) => applyWorkout(w, plans[i]));
    void rememberImport(r.fingerprint);
    haptics.success();
    const firstDate = r.foods[0]?.date ?? r.workouts[0]?.date;
    if (firstDate) useSelectedDate.setState({ date: firstDate });
    setDone({ foods: r.foods.length, workouts: r.workouts.length, date: firstDate ?? '' });
    setText('');
  };

  if (done) {
    return (
      <Screen contentContainerStyle={{ gap: spacing.lg }}>
        <Banner tone="success" title={t('claude.addedTitle')} message={t('claude.addedMessage', { foods: done.foods, workouts: done.workouts })} />
        <Button testID="claude-done" title={t('common.done')} onPress={() => router.back()} />
        <Button variant="secondary" title={t('claude.addMore')} onPress={() => setDone(null)} />
      </Screen>
    );
  }

  const count = result ? result.foods.length + result.workouts.length : 0;
  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        {!text ? <HowItWorks copied={copied} onCopy={copyInstructions} /> : null}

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
      </Screen>
      {result && count ? (
        <Footer>
          <Button testID="claude-add" title={t('claude.addItems', { count })} onPress={() => add(result)} />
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
