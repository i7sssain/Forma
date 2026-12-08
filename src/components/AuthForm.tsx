import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Banner, Button, Screen, Segmented, TextField, Txt } from '@/components/ui';
import { notify } from '@/lib/dialogs';
import { AuthError, resetPassword, signIn, signUp } from '@/store/session';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function AuthForm({ initialMode = 'signIn', upgrading = false }: { initialMode?: 'signIn' | 'signUp'; upgrading?: boolean }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'signIn' | 'signUp'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const emailError = email && !EMAIL_RE.test(email.trim()) ? t('auth.errors.invalidEmail') : null;
  const passwordError = mode === 'signUp' && password && password.length < 8 ? t('auth.errors.passwordLength') : null;
  const canSubmit = EMAIL_RE.test(email.trim()) && password.length >= (mode === 'signUp' ? 8 : 1) && !busy;

  async function submit() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'signIn') {
        await signIn(email, password);
        if (router.canGoBack()) router.back();
      } else {
        const result = await signUp(email, password);
        if (result === 'confirm_email') setInfo(t('auth.confirmEmail'));
        else if (router.canGoBack()) router.back();
      }
    } catch (e) {
      const key = e instanceof AuthError ? e.message : 'errors.generic';
      setError(t(key, { defaultValue: key }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen keyboard>
      {upgrading ? <Banner tone="info" message={t('auth.upgradeNote')} /> : null}
      <Segmented
        testID="auth-mode"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
        }}
        options={[{ value: 'signIn', label: t('auth.signIn') }, { value: 'signUp', label: t('auth.createAccount') }]}
      />
      <TextField testID="auth-email" label={t('auth.email')} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" error={emailError} placeholder="name@example.com" />
      <TextField
        testID="auth-password"
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
        textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
        error={passwordError}
        onSubmitEditing={() => canSubmit && submit()}
      />
      {error ? <Banner tone="danger" message={error} /> : null}
      {info ? <Banner tone="success" message={info} /> : null}
      <Button testID="auth-submit" title={mode === 'signIn' ? t('auth.signIn') : t('auth.createAccount')} onPress={submit} loading={busy} disabled={!canSubmit} />
      {mode === 'signIn' ? (
        <Button
          variant="plain"
          title={t('auth.forgotPassword')}
          onPress={async () => {
            if (!EMAIL_RE.test(email.trim())) return setError(t('auth.errors.invalidEmail'));
            try {
              await resetPassword(email);
              notify(t('auth.resetSentTitle'), t('auth.resetSentBody'));
            } catch (e) {
              setError(t(e instanceof AuthError ? e.message : 'errors.generic'));
            }
          }}
        />
      ) : (
        <Txt variant="footnote" color="textSecondary" align="center">{t('auth.privacyNote')}</Txt>
      )}
    </Screen>
  );
}
