/**
 * Claude connector keys (see supabase/functions/claude-mcp). A key lets the owner's Claude chats
 * read and log their own Forma data. It is shown once; only its SHA-256 goes to the database.
 * Needs a cloud account: the connector works on the cloud copy of the data, which syncs here.
 */
import * as Crypto from 'expo-crypto';

import { supabase } from '@/lib/supabase';

export interface ConnectorKey {
  id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url without padding. */
export function base64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6));
    for (let k = 0; k < chars; k++) out += B64URL[(n >> (18 - 6 * k)) & 63];
  }
  return out;
}

/** "forma_" + 43 url-safe characters (32 random bytes). Matches TOKEN_PATTERN on the server. */
export function newConnectorKey(): string {
  return `forma_${base64Url(Crypto.getRandomBytes(32))}`;
}

export const hashKey = (key: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, key, { encoding: Crypto.CryptoEncoding.HEX });

/** The address to paste into Claude, or null when this build has no cloud. */
export function connectorUrl(): string | null {
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
  return base && /^https:\/\//.test(base) ? `${base.replace(/\/+$/, '')}/functions/v1/claude-mcp` : null;
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export async function listConnectorKeys(): Promise<ConnectorKey[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('connector_tokens')
    .select('id,label,created_at,last_used_at,revoked_at')
    .is('revoked_at', null)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as ConnectorKey[];
}

/** Makes a key and returns it (the only time it can be seen). */
export async function createConnectorKey(label: string): Promise<string> {
  if (!supabase) throw new Error('not_configured');
  const key = newConnectorKey();
  const { error } = await supabase
    .from('connector_tokens')
    .insert({ token_hash: await hashKey(key), label: label.slice(0, 60) || 'Claude', timezone: deviceTimeZone() });
  if (error) throw new Error(/too many/i.test(error.message) ? 'too_many' : error.message);
  return key;
}

export async function revokeConnectorKey(id: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('connector_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}
