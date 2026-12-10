import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Banner, Button, Card, Row, Screen, Section, Txt } from '@/components/ui';
import { connectorUrl, createConnectorKey, listConnectorKeys, revokeConnectorKey, type ConnectorKey } from '@/features/connector';
import { shortDate } from '@/i18n';
import { confirm } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { cloudAvailable, useSession } from '@/store/session';
import { radius, spacing, useTheme } from '@/theme';

/** Shows a value the user must copy into Claude, with a Copy button. */
function CopyField({ label, value, testID }: { label: string; value: string; testID: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ gap: spacing.xs }}>
      <Txt variant="footnote" color="textSecondary">{label}</Txt>
      <View style={{ backgroundColor: theme.surfaceMuted, borderRadius: radius.md, padding: spacing.md }}>
        <Txt variant="subhead" selectable testID={testID} style={{ fontFamily: 'Menlo', writingDirection: 'ltr', textAlign: 'left' }}>{value}</Txt>
      </View>
      <Button
        testID={`${testID}-copy`}
        variant="secondary"
        icon={copied ? 'check' : 'copy'}
        title={copied ? t('connector.copied') : t('connector.copy')}
        onPress={async () => {
          await Clipboard.setStringAsync(value);
          haptics.success();
          setCopied(true);
        }}
      />
    </View>
  );
}

function Steps() {
  const { t } = useTranslation();
  const steps = [t('connector.step1'), t('connector.step2'), t('connector.step3'), t('connector.step4'), t('connector.step5')];
  return (
    <Card style={{ gap: spacing.sm }}>
      <Txt variant="headline">{t('connector.howTitle')}</Txt>
      {steps.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Txt variant="subhead" weight="600" tabular>{i + 1}.</Txt>
          <Txt variant="subhead" style={{ flex: 1 }}>{s}</Txt>
        </View>
      ))}
      <Txt variant="footnote" color="textSecondary">{t('connector.tryIt')}</Txt>
    </Card>
  );
}

export default function ClaudeConnector() {
  const { t } = useTranslation();
  const mode = useSession((s) => s.mode);
  const url = connectorUrl();
  const [keys, setKeys] = useState<ConnectorKey[] | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setKeys(await listConnectorKeys());
    } catch {
      setError(t('errors.network'));
    }
  }, [t]);

  useEffect(() => {
    if (mode !== 'cloud') return;
    let live = true;
    listConnectorKeys()
      .then((k) => live && setKeys(k))
      .catch(() => live && setError(t('errors.network')));
    return () => {
      live = false;
    };
  }, [mode, t]);

  const intro = (
    <Card style={{ gap: spacing.sm }}>
      <Txt variant="headline">{t('connector.title')}</Txt>
      <Txt variant="subhead" color="textSecondary">{t('connector.intro')}</Txt>
      <Txt variant="footnote" color="textSecondary">{t('connector.examples')}</Txt>
    </Card>
  );

  if (!cloudAvailable || !url) {
    return (
      <Screen contentContainerStyle={{ gap: spacing.lg }}>
        {intro}
        <View testID="connector-not-configured">
          <Banner tone="info" title={t('connector.notReadyTitle')} message={t('connector.notConfigured')} />
        </View>
      </Screen>
    );
  }

  if (mode !== 'cloud') {
    return (
      <Screen contentContainerStyle={{ gap: spacing.lg }}>
        {intro}
        <Banner tone="info" title={t('connector.needsAccountTitle')} message={t('connector.needsAccount')} />
        <Button testID="connector-upgrade" title={t('connector.moveToCloud')} onPress={() => router.push('/sign-in-upgrade')} />
      </Screen>
    );
  }

  const make = async () => {
    setError(null);
    setBusy(true);
    try {
      setNewKey(await createConnectorKey('Claude'));
      haptics.success();
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message === 'too_many' ? t('connector.tooMany') : t('errors.network'));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (k: ConnectorKey) => {
    if (!(await confirm(t('connector.revokeTitle'), t('connector.revokeMessage'), t('connector.revoke')))) return;
    try {
      await revokeConnectorKey(k.id);
      await load();
    } catch {
      setError(t('errors.network'));
    }
  };

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      {intro}
      {newKey ? (
        <Card style={{ gap: spacing.md }} testID="connector-new-key">
          <Txt variant="headline">{t('connector.newKeyTitle')}</Txt>
          <Banner tone="warning" message={t('connector.newKeyWarning')} />
          <CopyField label={t('connector.urlLabel')} value={url} testID="connector-url" />
          <CopyField label={t('connector.keyLabel')} value={newKey} testID="connector-key" />
          <Button variant="plain" title={t('common.done')} onPress={() => setNewKey(null)} />
        </Card>
      ) : null}
      <Steps />
      {error ? <Banner tone="danger" message={error} /> : null}
      <Section title={t('connector.keysTitle')} footer={t('connector.keysFooter')}>
        {keys === null ? <Row title={t('common.working')} /> : null}
        {keys?.length === 0 ? <Row title={t('connector.noKeys')} /> : null}
        {keys?.map((k) => (
          <Row
            key={k.id}
            testID={`connector-key-${k.id}`}
            icon="link"
            title={t('connector.keyRow', { label: k.label, date: shortDate(k.created_at, true) })}
            subtitle={k.last_used_at ? t('connector.lastUsed', { date: shortDate(k.last_used_at) }) : t('connector.neverUsed')}
            right={<Button testID={`connector-revoke-${k.id}`} variant="plain" size="sm" full={false} title={t('connector.revoke')} onPress={() => revoke(k)} />}
          />
        ))}
      </Section>
      {!newKey ? <Button testID="connector-make-key" icon="plus" title={t('connector.makeKey')} loading={busy} onPress={make} /> : null}
      <Txt variant="caption" color="textTertiary">{t('connector.privacy')}</Txt>
    </Screen>
  );
}
