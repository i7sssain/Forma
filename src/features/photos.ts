import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { today } from '@/lib/dates';
import { newId } from '@/lib/ids';
import { PHOTO_BUCKET, supabase } from '@/lib/supabase';
import { getRows, insertRow, updateRow, useDb } from '@/store/db';
import { useSession } from '@/store/session';
import type { ISODate, PhotoPose, ProgressPhoto } from '@/types/models';
import { getProfile } from './profile';
import { deleteWebPhoto, getWebPhoto, putWebPhoto } from './webPhotoStore';

/** Photos are kept in the app's private Documents folder (excluded from other apps) and,
 *  if enabled, uploaded to the user's private storage folder. Never public. */
const photoDir = () => new Directory(Paths.document, 'progress-photos');
export const localPhotoFile = (id: string) => new File(photoDir(), `${id}.jpg`);

const webUris = new Map<string, string>();

export function localPhotoUri(photo: ProgressPhoto): string | null {
  if (Platform.OS === 'web') return webUris.get(photo.id) ?? null;
  const f = localPhotoFile(photo.id);
  return f.exists ? f.uri : null;
}

export type PhotoSourceKind = 'camera' | 'library';

export async function pickPhoto(kind: PhotoSourceKind): Promise<ImagePicker.ImagePickerAsset | null | 'denied'> {
  if (kind === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return 'denied';
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: false, exif: false });
    return res.canceled ? null : res.assets[0];
  }
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: false, exif: false, selectionLimit: 1 });
  return res.canceled ? null : res.assets[0];
}

export async function savePhoto(asset: ImagePicker.ImagePickerAsset, pose: PhotoPose, date: ISODate = today()): Promise<ProgressPhoto> {
  const id = newId();
  if (Platform.OS === 'web') {
    await putWebPhoto(id, asset.uri);
    webUris.set(id, asset.uri);
  } else {
    const dir = photoDir();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    await new File(asset.uri).copy(localPhotoFile(id));
  }
  const row = insertRow('progress_photos', { id, date, pose, storage_path: null, width: asset.width ?? null, height: asset.height ?? null, notes: null });
  void uploadPendingPhotos();
  return row;
}

export function deletePhoto(photo: ProgressPhoto) {
  updateRow('progress_photos', photo.id, { deleted_at: new Date().toISOString() });
  if (Platform.OS === 'web') {
    webUris.delete(photo.id);
    void deleteWebPhoto(photo.id).catch(() => undefined);
  } else {
    const f = localPhotoFile(photo.id);
    if (f.exists) f.delete();
  }
  if (photo.storage_path && supabase) void supabase.storage.from(PHOTO_BUCKET).remove([photo.storage_path]);
}

let uploading = false;
/** Uploads photos that exist only on this device (if cloud backup of photos is enabled). */
export async function uploadPendingPhotos() {
  if (uploading || !supabase || Platform.OS === 'web') return;
  const { mode, userId } = useSession.getState();
  if (mode !== 'cloud' || !userId || getProfile().privacy_prefs?.sync_photos === false) return;
  uploading = true;
  try {
    for (const p of getRows('progress_photos').filter((x) => !x.storage_path)) {
      const f = localPhotoFile(p.id);
      if (!f.exists) continue;
      const path = `${userId}/${p.id}.jpg`;
      const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, await f.bytes(), { contentType: 'image/jpeg', upsert: true });
      if (error) break;
      updateRow('progress_photos', p.id, { storage_path: path });
    }
  } finally {
    uploading = false;
  }
}

/** Downloads a cloud photo into the private local folder (e.g. on a new device). */
export async function ensureLocalPhoto(photo: ProgressPhoto): Promise<string | null> {
  const existing = localPhotoUri(photo);
  if (existing) return existing;
  if (Platform.OS === 'web') {
    const blob = await getWebPhoto(photo.id);
    if (!blob) return null;
    const uri = URL.createObjectURL(blob);
    webUris.set(photo.id, uri);
    return uri;
  }
  if (!photo.storage_path || !supabase) return null;
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(photo.storage_path, 60);
  if (error || !data) return null;
  const dir = photoDir();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const out = await File.downloadFileAsync(data.signedUrl, localPhotoFile(photo.id), { idempotent: true });
  return out.uri;
}

export function usePhotos() {
  return useDb((s) => s.progress_photos);
}
