import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { Banner, Button, Card, EmptyState, Loading, Screen, TextField, Txt } from '@/components/ui';
import { rememberRemote } from '@/features/foodDrafts';
import { lookupBarcode, type NormalizedFood } from '@/lib/foodApi';
import { haptics } from '@/lib/haptics';
import { getRows } from '@/store/db';
import { radius, spacing, useTheme } from '@/theme';

type State = { kind: 'scanning' } | { kind: 'looking'; code: string } | { kind: 'notFound'; code: string; failed: string[] } | { kind: 'error'; code: string };

const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;

/** Barcode scanner: camera on device, manual entry fallback (and on web/simulator). */
export default function Scan() {
  const { t } = useTranslation();
  const theme = useTheme();
  const params = useLocalSearchParams<{ meal?: string; date?: string; mode?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const [state, setState] = useState<State>({ kind: 'scanning' });
  const [manual, setManual] = useState('');
  const busy = useRef(false);

  const openFood = (food: { remote?: NormalizedFood; foodId?: string }) => {
    const target = food.foodId ? { foodId: food.foodId } : { remoteKey: rememberRemote(food.remote!) };
    router.replace({ pathname: '/food/detail', params: { ...target, meal: params.meal, date: params.date, mode: params.mode } });
  };

  const lookup = async (raw: string) => {
    const code = raw.replace(/\D/g, '');
    if (busy.current || code.length < 8) return;
    busy.current = true;
    haptics.success();
    setState({ kind: 'looking', code });
    // The user's own foods first (custom foods with a barcode, or previously scanned).
    const own = getRows('food_items').find((f) => f.barcode === code);
    if (own) {
      openFood({ foodId: own.id });
      return;
    }
    try {
      const res = await lookupBarcode(code);
      if (res.food) openFood({ remote: res.food });
      else setState({ kind: 'notFound', code, failed: res.failed });
    } catch {
      setState({ kind: 'error', code });
    } finally {
      busy.current = false;
    }
  };

  const onScanned = (r: BarcodeScanningResult) => {
    if (state.kind !== 'scanning') return;
    void lookup(r.data);
  };

  const cameraSupported = Platform.OS !== 'web';

  return (
    <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
      {state.kind === 'scanning' && cameraSupported ? (
        !permission ? (
          <Loading />
        ) : permission.granted ? (
          <View style={{ height: 320, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000' }}>
            <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }} onBarcodeScanned={onScanned} />
            <View pointerEvents="none" style={{ position: 'absolute', left: '10%', right: '10%', top: '35%', height: '30%', borderWidth: 3, borderColor: theme.primary, borderRadius: radius.md }} />
          </View>
        ) : (
          <Card style={{ gap: spacing.md }}>
            <EmptyState icon="camera" title={t('scan.permissionTitle')} message={t('scan.permissionMessage')} />
            {permission.canAskAgain ? (
              <Button title={t('scan.allowCamera')} onPress={requestPermission} />
            ) : (
              <Button variant="secondary" title={t('common.openSettings')} onPress={() => Linking.openSettings()} />
            )}
          </Card>
        )
      ) : null}
      {state.kind === 'scanning' && !cameraSupported ? <Banner tone="info" message={t('scan.noCamera')} /> : null}
      {state.kind === 'scanning' ? <Txt variant="footnote" color="textSecondary" align="center">{t('scan.hint')}</Txt> : null}

      {state.kind === 'looking' ? <Loading label={t('scan.lookingUp', { code: state.code })} /> : null}

      {state.kind === 'notFound' || state.kind === 'error' ? (
        <Card style={{ gap: spacing.md }}>
          <EmptyState
            icon="barcode"
            title={state.kind === 'notFound' ? t('scan.notFoundTitle') : t('scan.errorTitle')}
            message={state.kind === 'notFound' ? t('scan.notFoundMessage', { code: state.code }) : t('errors.network')}
          />
          {state.kind === 'notFound' && state.failed.length ? <Banner tone="warning" message={t('scan.partialLookup')} /> : null}
          <Button testID="create-from-barcode" icon="edit" title={t('scan.createWithBarcode')} onPress={() => router.replace({ pathname: '/food/custom', params: { barcode: state.code, meal: params.meal, date: params.date } })} />
          <Button variant="secondary" title={t('scan.scanAgain')} onPress={() => setState({ kind: 'scanning' })} />
        </Card>
      ) : null}

      {state.kind === 'scanning' ? (
        <Card style={{ gap: spacing.md }}>
          <Txt variant="headline">{t('scan.manualTitle')}</Txt>
          <TextField testID="manual-barcode" value={manual} onChangeText={setManual} keyboardType="number-pad" placeholder="0123456789012" maxLength={14} accessibilityLabel={t('scan.manualTitle')} onSubmitEditing={() => lookup(manual)} />
          <Button testID="manual-lookup" title={t('scan.lookup')} disabled={manual.replace(/\D/g, '').length < 8} onPress={() => lookup(manual)} />
        </Card>
      ) : null}
    </Screen>
  );
}

