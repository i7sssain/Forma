import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { IconButton, Txt } from '@/components/ui';
import { shortDate } from '@/i18n';
import { addDays } from '@/lib/dates';
import { radius, spacing, useTheme } from '@/theme';
import type { ISODate } from '@/types/models';

/** Date chooser with day and week steps (works the same on device, simulator and web). */
export function DateField({ label, value, onChange, min, max, testID }: { label?: string; value: ISODate; onChange: (d: ISODate) => void; min?: ISODate; max?: ISODate; testID?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const clamp = (d: ISODate) => (max && d > max ? max : min && d < min ? min : d);
  return (
    <View style={{ gap: spacing.xs }} testID={testID}>
      {label ? <Txt variant="footnote" color="textSecondary" weight="600">{label}</Txt> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surfaceMuted, borderRadius: radius.md, paddingHorizontal: spacing.xs }}>
        <IconButton icon="chevronBack" accessibilityLabel={t('common.previousWeek')} onPress={() => onChange(clamp(addDays(value, -7)))} size={14} />
        <IconButton icon="chevronBack" accessibilityLabel={t('common.previousDay')} onPress={() => onChange(clamp(addDays(value, -1)))} />
        <Txt variant="body" tabular align="center" style={{ flex: 1 }}>{shortDate(value, true)}</Txt>
        <IconButton icon="chevronForward" accessibilityLabel={t('common.nextDay')} onPress={() => onChange(clamp(addDays(value, 1)))} />
        <IconButton icon="chevronForward" accessibilityLabel={t('common.nextWeek')} onPress={() => onChange(clamp(addDays(value, 7)))} size={14} />
      </View>
    </View>
  );
}
