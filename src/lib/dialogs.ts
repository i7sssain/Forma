import { ActionSheetIOS, Alert, Platform } from 'react-native';
import { create } from 'zustand';
import i18n from '@/i18n';

export interface ActionOption {
  label: string;
  destructive?: boolean;
  onPress: () => void;
}

/** State for the in-app action sheet used where no native sheet exists (web previews). */
export const useActionSheet = create<{ title?: string; options: ActionOption[] | null }>()(() => ({ options: null }));

/** Native iOS action sheet; falls back to an in-app sheet elsewhere. */
export function showActions(title: string | undefined, options: ActionOption[]) {
  if (Platform.OS === 'ios') {
    const labels = [...options.map((o) => o.label), i18n.t('common.cancel')];
    const destructive = options.map((o, i) => (o.destructive ? i : -1)).filter((i) => i >= 0);
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: labels, cancelButtonIndex: labels.length - 1, destructiveButtonIndex: destructive },
      (index) => {
        if (index < options.length) options[index].onPress();
      },
    );
    return;
  }
  useActionSheet.setState({ title, options });
}

export function confirm(title: string, message: string, confirmLabel: string, destructive = true): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window !== 'undefined' ? window.confirm(`${title}\n\n${message}`) : false);
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: i18n.t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]);
  });
}

export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}
