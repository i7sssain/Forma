import { router } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { SectionList, View } from 'react-native';

import { EmptyState, Row, Txt } from '@/components/ui';
import { useUnits } from '@/features/profile';
import { useCompletedSessions } from '@/features/workouts';
import { formatDateLabel, shortDate } from '@/i18n';
import { formatDuration } from '@/lib/dates';
import { spacing, useTheme } from '@/theme';

/** All completed workouts grouped by month. */
export default function History() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const sessions = useCompletedSessions();
  const sections = useMemo(() => {
    const map = new Map<string, typeof sessions>();
    for (const s of sessions) {
      const d = new Date(s.started_at);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    }
    return [...map.values()].map((list) => ({
      title: formatDateLabel(new Date(list[0].started_at), { month: 'long', year: 'numeric' }),
      data: list,
      volume: list.reduce((a, s) => a + (s.total_volume_kg ?? 0), 0),
    }));
  }, [sessions]);

  if (!sessions.length) return <View style={{ flex: 1, backgroundColor: theme.background }}><EmptyState icon="history" title={t('workouts.noHistory')} message={t('workouts.noHistoryHint')} /></View>;

  return (
    <SectionList
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      sections={sections}
      keyExtractor={(s) => s.id}
      renderSectionHeader={({ section }) => (
        <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs, backgroundColor: theme.background, flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt variant="headline">{section.title}</Txt>
          <Txt variant="footnote" color="textSecondary">{t('workouts.workoutsCount', { count: section.data.length })} · {u.weight(section.volume, 0)}</Txt>
        </View>
      )}
      renderItem={({ item: s }) => (
        <View style={{ marginHorizontal: spacing.lg, backgroundColor: theme.surface }}>
          <Row
            title={s.name}
            subtitle={`${shortDate(s.started_at)} · ${formatDuration(s.duration_seconds ?? 0)} · ${t('workouts.setsCount', { count: s.total_sets ?? 0 })}`}
            value={s.total_volume_kg ? u.weight(s.total_volume_kg, 0) : null}
            chevron
            onPress={() => router.push(`/workout/session/${s.id}`)}
          />
        </View>
      )}
    />
  );
}
