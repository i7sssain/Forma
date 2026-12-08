import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { IconButton, Txt } from '@/components/ui';
import { formatDateLabel } from '@/i18n';
import { addDays, fromDateKey, today } from '@/lib/dates';
import { useSelectedDate } from '@/store/ui';
import { spacing } from '@/theme';

export function useDayLabel(date: string) {
  const { t } = useTranslation();
  const td = today();
  if (date === td) return t('common.today');
  if (date === addDays(td, -1)) return t('common.yesterday');
  if (date === addDays(td, 1)) return t('common.tomorrow');
  return formatDateLabel(fromDateKey(date), { weekday: 'short', day: 'numeric', month: 'short' });
}

export function DayPicker() {
  const { t } = useTranslation();
  const { date, setDate } = useSelectedDate();
  const label = useDayLabel(date);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <IconButton testID="day-prev" icon="chevronBack" accessibilityLabel={t('common.previousDay')} onPress={() => setDate(addDays(date, -1))} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('common.goToToday')} onPress={() => setDate(today())} style={{ paddingHorizontal: spacing.md }}>
        <Txt testID="day-label" variant="headline" align="center">{label}</Txt>
      </Pressable>
      <IconButton testID="day-next" icon="chevronForward" accessibilityLabel={t('common.nextDay')} onPress={() => setDate(addDays(date, 1))} />
    </View>
  );
}
