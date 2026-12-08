import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LogoMark } from '@/components/Logo';
import { Banner, Button, Icon, Txt, type IconName } from '@/components/ui';
import { cloudAvailable, continueLocally } from '@/store/session';
import { spacing, useTheme } from '@/theme';

export default function Welcome() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const features: [IconName, string, string][] = [
    ['flame', t('welcome.f1Title'), t('welcome.f1Body')],
    ['workouts', t('welcome.f2Title'), t('welcome.f2Body')],
    ['progress', t('welcome.f3Title'), t('welcome.f3Body')],
  ];
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top + spacing.xxxl, paddingBottom: insets.bottom + spacing.lg, paddingHorizontal: spacing.xl, justifyContent: 'space-between' }}>
      <View style={{ gap: spacing.xxl }}>
        <View style={{ alignItems: 'center', gap: spacing.lg }}>
          <LogoMark size={88} />
          <Txt variant="largeTitle" align="center">{t('app.name')}</Txt>
          <Txt variant="callout" color="textSecondary" align="center">{t('welcome.tagline')}</Txt>
        </View>
        <View style={{ gap: spacing.lg, paddingHorizontal: spacing.sm }}>
          {features.map(([icon, title, body]) => (
            <View key={title} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: theme.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={icon} size={20} color={theme.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="headline">{title}</Txt>
                <Txt variant="subhead" color="textSecondary">{body}</Txt>
              </View>
            </View>
          ))}
        </View>
      </View>
      <View style={{ gap: spacing.md }}>
        {cloudAvailable ? (
          <>
            <Button testID="welcome-create" title={t('auth.createAccount')} onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signUp' } })} />
            <Button testID="welcome-signin" title={t('auth.signIn')} variant="secondary" onPress={() => router.push({ pathname: '/sign-in', params: { mode: 'signIn' } })} />
          </>
        ) : (
          <Banner tone="info" message={t('welcome.noCloud')} />
        )}
        <Button
          testID="welcome-local"
          title={t('welcome.useLocally')}
          variant={cloudAvailable ? 'plain' : 'primary'}
          loading={busy}
          onPress={async () => {
            setBusy(true);
            await continueLocally();
          }}
        />
        {cloudAvailable ? <Txt variant="caption" color="textTertiary" align="center">{t('welcome.localNote')}</Txt> : null}
      </View>
    </View>
  );
}
