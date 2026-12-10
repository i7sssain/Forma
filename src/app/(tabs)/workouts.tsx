import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MuscleMap } from '@/components/MuscleMap';
import { Button, Card, EmptyState, Icon, Row, Screen, Section, Txt } from '@/components/ui';
import { useProfile, useUnits } from '@/features/profile';
import { logRepeatAsDone, repeatableWorkouts } from '@/features/usual';
import {
  createSplit, createTemplate, deleteTemplate, repeatWorkout, startWorkout, useActiveSession, useCompletedSessions, useTemplateExercises, useTemplates,
} from '@/features/workouts';
import { addDays, formatDuration, startOfWeek, today, toDateKey } from '@/lib/dates';
import { confirm, showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { useNow } from '@/lib/useNow';
import { shortDate } from '@/i18n';
import { radius, spacing, useTheme } from '@/theme';
import type { WorkoutTemplate } from '@/types/models';

/** Starts a workout, or reopens the unfinished one (only one workout runs at a time). */
async function beginWorkout(t: (k: string) => string, activeId: string | undefined, opts: { name: string; templateId?: string }) {
  if (activeId) {
    if (await confirm(t('workouts.alreadyActive'), t('workouts.alreadyActiveMessage'), t('workouts.resume'), false)) router.push('/workout/active');
    return;
  }
  startWorkout(opts);
  haptics.medium();
  router.push('/workout/active');
}

export default function WorkoutsTab() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const u = useUnits();
  const profile = useProfile();
  const active = useActiveSession();
  const sessions = useCompletedSessions();
  const templates = useTemplates();
  const now = useNow(1000, !!active);

  // Sessions per week for the last 8 weeks (Monday-start weeks).
  const weeks = useMemo(() => {
    const thisWeek = startOfWeek(today());
    return Array.from({ length: 8 }, (_, i) => {
      const start = addDays(thisWeek, -7 * (7 - i));
      const end = addDays(start, 7);
      const count = sessions.filter((s) => {
        const d = toDateKey(new Date(s.started_at));
        return d >= start && d < end;
      }).length;
      return { start, count };
    });
  }, [sessions]);
  const maxCount = Math.max(1, ...weeks.map((w) => w.count), profile.weekly_training_days ?? 0);
  const goalDays = profile.weekly_training_days;

  const newTemplate = () => {
    const tpl = createTemplate(t('workouts.newTemplateName'));
    router.push(`/workout/template/${tpl.id}`);
  };

  const addSplit = () =>
    showActions(t('workouts.addProgram'), [
      { label: t('splits.upper_lower'), onPress: () => createSplit('upper_lower', (k) => t(`splits.days.${k}`)) },
      { label: t('splits.push_pull_legs'), onPress: () => createSplit('push_pull_legs', (k) => t(`splits.days.${k}`)) },
      { label: t('splits.full_body'), onPress: () => createSplit('full_body', (k) => t(`splits.days.${k}`)) },
      { label: t('splits.custom'), onPress: newTemplate },
    ]);

  return (
    <Screen contentContainerStyle={{ paddingTop: insets.top + spacing.sm }}>
      <Txt variant="largeTitle" accessibilityRole="header">{t('tabs.workouts')}</Txt>

      {active ? (
        <Card onPress={() => router.push('/workout/active')} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: theme.strengthSoft }} testID="resume-workout">
          <Icon name="timer" color={theme.strength} size={24} />
          <View style={{ flex: 1 }}>
            <Txt variant="headline">{t('workouts.inProgress')}</Txt>
            <Txt variant="footnote" color="textSecondary">{active.name} · {formatDuration(Math.max(0, Math.round((now - Date.parse(active.started_at)) / 1000)))}</Txt>
          </View>
          <Icon name="chevronForward" color={theme.textTertiary} />
        </Card>
      ) : (
        <Button testID="start-empty-workout" icon="play" title={t('workouts.startEmpty')} onPress={() => beginWorkout(t, undefined, { name: t('workouts.defaultName') })} />
      )}

      <Card style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Txt variant="headline">{t('workouts.weeklyFrequency')}</Txt>
          <Txt variant="footnote" color="textSecondary">{goalDays ? t('workouts.goalPerWeek', { count: goalDays }) : ''}</Txt>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 90, gap: 6 }} accessibilityLabel={t('workouts.frequencyA11y', { counts: weeks.map((w) => w.count).join(', ') })}>
          {weeks.map((w, i) => (
            <View key={w.start} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
              <Txt variant="caption2" color="textSecondary" tabular>{w.count || ''}</Txt>
              <View style={{ width: '100%', height: Math.max(4, (w.count / maxCount) * 60), borderRadius: radius.sm, backgroundColor: w.count ? (goalDays && w.count >= goalDays ? theme.activity : theme.strength) : theme.track, opacity: i === weeks.length - 1 ? 1 : 0.85 }} />
            </View>
          ))}
        </View>
        <Txt variant="caption" color="textTertiary">{t('workouts.last8Weeks')}</Txt>
      </Card>

      <Button testID="workouts-say" variant="tinted" icon="mic" title={t('say.workoutEntry')} onPress={() => router.push('/say')} />

      <RepeatSection activeId={active?.id} />

      <MuscleMap />

      <Section
        title={t('workouts.templates')}
        right={<Button size="sm" variant="plain" full={false} icon="plus" title={t('common.add')} onPress={addSplit} />}>
        {templates.length ? (
          templates.map((tpl) => <TemplateRow key={tpl.id} tpl={tpl} activeId={active?.id} />)
        ) : (
          <EmptyState icon="list" title={t('workouts.noTemplates')} message={t('workouts.noTemplatesHint')} actionLabel={t('workouts.addProgram')} onAction={addSplit} />
        )}
      </Section>

      <Section
        title={t('workouts.recent')}
        right={sessions.length ? <Button size="sm" variant="plain" full={false} title={t('common.seeAll')} onPress={() => router.push('/workout/history')} /> : undefined}>
        {sessions.length ? (
          sessions.slice(0, 5).map((s) => (
            <Row
              key={s.id}
              testID={`history-${s.name}`}
              title={s.name}
              subtitle={`${shortDate(s.started_at)} · ${formatDuration(s.duration_seconds ?? 0)}`}
              value={s.total_volume_kg ? u.weight(s.total_volume_kg, 0) : t('workouts.setsCount', { count: s.total_sets ?? 0 })}
              chevron
              onPress={() => router.push(`/workout/session/${s.id}`)}
            />
          ))
        ) : (
          <EmptyState icon="workouts" title={t('workouts.noHistory')} message={t('workouts.noHistoryHint')} />
        )}
      </Section>

      <Section>
        <Row icon="book" title={t('workouts.exerciseLibrary')} chevron onPress={() => router.push({ pathname: '/workout/exercises', params: { mode: 'browse' } })} />
        <Row icon="sparkles" title={t('claude.entry')} subtitle={t('claude.entryHint')} chevron onPress={() => router.push('/claude')} testID="workouts-add-claude" />
        <Row icon="history" title={t('workouts.history')} chevron onPress={() => router.push('/workout/history')} />
        <Row icon="chart" title={t('analytics.title')} chevron onPress={() => router.push({ pathname: '/progress/analytics', params: { section: 'training' } })} />
      </Section>
    </Screen>
  );
}

/** "Repeat a workout": start the same sets again, or log them as done if you trained without tracking. */
function RepeatSection({ activeId }: { activeId: string | undefined }) {
  const { t } = useTranslation();
  const sessions = useCompletedSessions(); // re-render when workouts change
  const list = useMemo(() => (sessions.length ? repeatableWorkouts(3) : []), [sessions]);
  const [logged, setLogged] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <Section title={t('usual.repeatTitle')} footer={logged ? t('usual.repeatLogged', { name: logged }) : t('usual.repeatHint')}>
      {list.map((s) => (
        <Row
          key={s.id}
          testID={`repeat-${s.name}`}
          icon="repeat"
          title={s.name}
          subtitle={`${shortDate(s.started_at)} · ${t('workouts.setsCount', { count: s.total_sets ?? 0 })}`}
          chevron
          onPress={() =>
            showActions(s.name, [
              {
                label: t('usual.repeatStart'),
                onPress: async () => {
                  if (activeId) {
                    if (await confirm(t('workouts.alreadyActive'), t('workouts.alreadyActiveMessage'), t('workouts.resume'), false)) router.push('/workout/active');
                    return;
                  }
                  repeatWorkout(s.id);
                  haptics.medium();
                  router.push('/workout/active');
                },
              },
              {
                label: t('usual.repeatDone'),
                onPress: () => {
                  if (logRepeatAsDone(s.id)) {
                    haptics.success();
                    setLogged(s.name);
                  }
                },
              },
            ])
          }
        />
      ))}
    </Section>
  );
}

function TemplateRow({ tpl, activeId }: { tpl: WorkoutTemplate; activeId: string | undefined }) {
  const { t } = useTranslation();
  const exercises = useTemplateExercises(tpl.id);
  return (
    <Row
      testID={`template-${tpl.name}`}
      title={tpl.name}
      subtitle={`${t('workouts.exercisesCount', { count: exercises.length })}${tpl.last_used_at ? ' · ' + t('workouts.lastUsed', { date: shortDate(tpl.last_used_at) }) : ''}`}
      chevron
      onPress={() =>
        showActions(tpl.name, [
          { label: t('workouts.startWorkout'), onPress: () => beginWorkout(t, activeId, { name: tpl.name, templateId: tpl.id }) },
          { label: t('common.edit'), onPress: () => router.push(`/workout/template/${tpl.id}`) },
          { label: t('common.delete'), destructive: true, onPress: async () => { if (await confirm(t('workouts.deleteTemplate'), tpl.name, t('common.delete'))) deleteTemplate(tpl.id); } },
        ])
      }
    />
  );
}
