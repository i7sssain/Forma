import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { Banner, Button, Screen, TextField, Txt } from '@/components/ui';
import { notify } from '@/lib/dialogs';
import { AuthError, completeAuthFromLink, updatePassword } from '@/store/session';
import { spacing, useTheme } from '@/theme';

type Phase = { url: string; status: 'working' | 'recovery' | 'error'; error?: string };

/**
 * Opened by the links in Supabase's emails (forma://auth-callback). Confirms the sign-up or,
 * for a password reset, signs the user in and asks for the new password.
 */
export default function AuthCallback() {
  const { t } = useTranslation();
  const theme = useTheme();
  const url = Linking.useLinkingURL();
  const [phase, setPhase] = useState<Phase | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    completeAuthFromLink(url)
      .then((result) => {
        if (cancelled) return;
        if (result === 'recovery') setPhase({ url, status: 'recovery' });
        else router.replace('/');
      })
      .catch((e: unknown) => {
        if (!cancelled) setPhase({ url, status: 'error', error: e instanceof AuthError ? e.message : 'errors.generic' });
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const current = phase?.url === url ? phase : null;

  if (current?.status === 'error') {
    return (
      <Screen>
        <Banner tone="danger" message={t(current.error ?? 'errors.generic', { defaultValue: t('errors.generic') })} />
        <Button title={t('common.continue')} onPress={() => router.replace('/')} />
      </Screen>
    );
  }

  if (current?.status === 'recovery') {
    const tooShort = password.length > 0 && password.length < 8;
    return (
      <Screen keyboard>
        <Txt variant="title2">{t('auth.newPasswordTitle')}</Txt>
        <Txt variant="body" color="textSecondary">{t('auth.newPasswordBody')}</Txt>
        <TextField
          testID="new-password"
          label={t('auth.newPassword')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
          error={tooShort ? t('auth.errors.passwordLength') : saveError}
        />
        <Button
          testID="save-password"
          title={t('auth.savePassword')}
          loading={busy}
          disabled={password.length < 8 || busy}
          onPress={async () => {
            setBusy(true);
            setSaveError(null);
            try {
              await updatePassword(password);
              notify(t('auth.passwordUpdated'));
              router.replace('/');
            } catch (e) {
              const key = e instanceof AuthError ? e.message : 'errors.generic';
              setSaveError(t(key, { defaultValue: key }));
            } finally {
              setBusy(false);
            }
          }}
        />
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, backgroundColor: theme.background }}>
      <ActivityIndicator color={theme.primary} />
      <Txt variant="footnote" color="textSecondary">{t('auth.linkWorking')}</Txt>
    </View>
  );
}
