import { Modal, Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useActionSheet } from '@/lib/dialogs';
import { radius, spacing, useTheme } from '@/theme';
import { Txt } from './Txt';

/** In-app action sheet used on platforms without a native one (web previews). */
export function ActionSheetHost() {
  const { title, options } = useActionSheet();
  const theme = useTheme();
  const { t } = useTranslation();
  const close = () => useActionSheet.setState({ options: null, title: undefined });
  return (
    <Modal visible={!!options} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={{ flex: 1, backgroundColor: theme.overlay, justifyContent: 'flex-end', padding: spacing.md }} onPress={close}>
        <View style={{ gap: spacing.sm }}>
          <View style={{ backgroundColor: theme.surfaceElevated, borderRadius: radius.lg, overflow: 'hidden' }}>
            {title ? <Txt variant="footnote" color="textSecondary" align="center" style={{ padding: spacing.md }}>{title}</Txt> : null}
            {options?.map((o) => (
              <Pressable
                key={o.label}
                accessibilityRole="button"
                testID={`action-${o.label}`}
                onPress={() => {
                  close();
                  o.onPress();
                }}
                style={({ pressed }) => ({ padding: spacing.lg, alignItems: 'center', borderTopWidth: 0.5, borderColor: theme.separator, backgroundColor: pressed ? theme.surfaceMuted : undefined })}>
                <Txt variant="body" color={o.destructive ? 'danger' : 'primary'}>{o.label}</Txt>
              </Pressable>
            ))}
          </View>
          <Pressable accessibilityRole="button" onPress={close} style={{ backgroundColor: theme.surfaceElevated, borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center' }}>
            <Txt variant="headline" color="primary">{t('common.cancel')}</Txt>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}
