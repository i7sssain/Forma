import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, View } from 'react-native';

import { Banner, Button, Card, EmptyState, Icon, Screen, Segmented, Txt } from '@/components/ui';
import { deletePhoto, ensureLocalPhoto, localPhotoUri, pickPhoto, savePhoto, usePhotos } from '@/features/photos';
import { useProfile } from '@/features/profile';
import { shortDate } from '@/i18n';
import { confirm, notify, showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { useSession } from '@/store/session';
import { radius, spacing, useTheme } from '@/theme';
import type { PhotoPose, ProgressPhoto } from '@/types/models';

/** Private progress photos (front/side/back) with side-by-side comparison. */
export default function Photos() {
  const { t } = useTranslation();
  const theme = useTheme();
  const profile = useProfile();
  // Photos only go to the cloud when signed in to an account with photo backup on.
  const cloud = useSession((s) => s.mode === 'cloud');
  const all = usePhotos();
  const [pose, setPose] = useState<PhotoPose>('front');
  const [compare, setCompare] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const photos = useMemo(() => Object.values(all).filter((p) => !p.deleted_at && p.pose === pose).sort((a, b) => (a.date < b.date ? 1 : -1)), [all, pose]);
  const comparing = compare.map((id) => all[id]).filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : 1));

  const add = () =>
    showActions(t('photos.add'), [
      { label: t('photos.takePhoto'), onPress: () => capture('camera') },
      { label: t('photos.chooseFromLibrary'), onPress: () => capture('library') },
    ]);

  const capture = async (kind: 'camera' | 'library') => {
    setBusy(true);
    try {
      const asset = await pickPhoto(kind);
      if (asset === 'denied') {
        if (await confirm(t('photos.cameraDenied'), t('photos.cameraDeniedMessage'), t('common.openSettings'), false)) void Linking.openSettings();
        return;
      }
      if (asset) {
        await savePhoto(asset, pose);
        haptics.success();
      }
    } catch {
      notify(t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  const toggleCompare = (p: ProgressPhoto) => setCompare((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c.slice(-1), p.id]));

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <Banner tone="info" icon="shield" message={cloud && profile.privacy_prefs?.sync_photos !== false ? t('photos.privacyCloud') : t('photos.privacyLocal')} />
      <Segmented<PhotoPose> value={pose} onChange={(p) => { setPose(p); setCompare([]); }} options={(['front', 'side', 'back'] as PhotoPose[]).map((p) => ({ value: p, label: t(`photos.${p}`) }))} />
      <Button icon="camera" title={t('photos.addPose', { pose: t(`photos.${pose}`) })} loading={busy} onPress={add} />

      {comparing.length === 2 ? (
        <Card style={{ gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt variant="headline">{t('photos.compare')}</Txt>
            <Txt variant="subhead" style={{ color: theme.primary }} onPress={() => setCompare([])}>{t('common.clear')}</Txt>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {comparing.map((p) => (
              <View key={p.id} style={{ flex: 1, gap: 4 }}>
                <PhotoView photo={p} height={260} />
                <Txt variant="caption" color="textSecondary" align="center">{shortDate(p.date, true)}</Txt>
              </View>
            ))}
          </View>
        </Card>
      ) : photos.length >= 2 ? (
        <Txt variant="footnote" color="textSecondary">{t('photos.compareHint')}</Txt>
      ) : null}

      {photos.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {photos.map((p) => {
            const selected = compare.includes(p.id);
            return (
              <Pressable
                key={p.id}
                style={{ width: '31%', gap: 4 }}
                accessibilityRole="button"
                accessibilityLabel={`${t(`photos.${p.pose}`)}, ${shortDate(p.date, true)}`}
                accessibilityState={{ selected }}
                onPress={() => toggleCompare(p)}
                onLongPress={() =>
                  showActions(shortDate(p.date, true), [
                    { label: t('common.delete'), destructive: true, onPress: async () => { if (await confirm(t('photos.deleteTitle'), t('photos.deleteMessage'), t('common.delete'))) deletePhoto(p); } },
                  ])
                }>
                <View style={{ borderRadius: radius.md, overflow: 'hidden', borderWidth: selected ? 3 : 0, borderColor: theme.primary }}>
                  <PhotoView photo={p} height={150} />
                </View>
                <Txt variant="caption2" color="textSecondary" align="center">{shortDate(p.date, true)}</Txt>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <EmptyState icon="photo" title={t('photos.none')} message={t('photos.noneHint')} />
      )}
      {photos.length ? <Txt variant="caption" color="textTertiary">{t('photos.deleteHint')}</Txt> : null}
    </Screen>
  );
}

function PhotoView({ photo, height }: { photo: ProgressPhoto; height: number }) {
  const theme = useTheme();
  const [uri, setUri] = useState<string | null>(() => localPhotoUri(photo));
  useEffect(() => {
    if (!uri) void ensureLocalPhoto(photo).then(setUri).catch(() => undefined);
  }, [photo, uri]);
  return (
    <View style={{ height, backgroundColor: theme.surfaceMuted, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <Icon name="photo" color={theme.textTertiary} />}
    </View>
  );
}
