import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { adoptLocalData, flushToDisk, hydrate, resetMemory, useDb, wipeUserData } from './db';
import { LOCAL_USER_ID, scheduleSync, startSyncEngine, syncNow, useSyncStatus } from './sync';

export type AuthMode = 'loading' | 'signedOut' | 'local' | 'cloud';

interface SessionState {
  mode: AuthMode;
  userId: string | null;
  email: string | null;
}

export const useSession = create<SessionState>()(() => ({ mode: 'loading', userId: null, email: null }));

const LOCAL_MODE_KEY = 'forma:local-mode';

async function activate(mode: 'local' | 'cloud', userId: string, email: string | null) {
  await hydrate(userId);
  if (mode === 'cloud') {
    startSyncEngine();
    // On a fresh device, wait briefly for the first pull so the profile (and onboarding
    // state) is known before the UI appears. Offline, this times out and the cache is used.
    const firstSync = syncNow();
    if (!useDb.getState().user_profiles[userId]) await Promise.race([firstSync, new Promise((r) => setTimeout(r, 6000))]);
    useSession.setState({ mode, userId, email });
  } else {
    useSession.setState({ mode, userId, email });
    useSyncStatus.setState({ state: 'disabled' });
  }
}

let initialized = false;
export async function initSession() {
  if (initialized) return;
  initialized = true;
  if (supabase) {
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (useSession.getState().mode === 'cloud') {
          resetMemory();
          useSession.setState({ mode: 'signedOut', userId: null, email: null });
        }
      } else if (event === 'TOKEN_REFRESHED' && session) {
        scheduleSync(500);
      }
    });
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      await activate('cloud', data.session.user.id, data.session.user.email ?? null);
      return;
    }
  }
  if ((await AsyncStorage.getItem(LOCAL_MODE_KEY)) === '1') {
    await activate('local', LOCAL_USER_ID, null);
    return;
  }
  useSession.setState({ mode: 'signedOut' });
}

export async function continueLocally() {
  await AsyncStorage.setItem(LOCAL_MODE_KEY, '1');
  await activate('local', LOCAL_USER_ID, null);
}

export class AuthError extends Error {}

function friendlyAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'auth.errors.invalidCredentials';
  if (/email not confirmed/i.test(message)) return 'auth.errors.emailNotConfirmed';
  if (/already registered|already exists/i.test(message)) return 'auth.errors.alreadyRegistered';
  if (/password/i.test(message)) return 'auth.errors.weakPassword';
  if (/network|fetch/i.test(message)) return 'errors.network';
  return message;
}

async function afterCloudSignIn(userId: string, email: string | null) {
  const wasLocal = useSession.getState().mode === 'local';
  if (wasLocal) {
    await flushToDisk();
    await adoptLocalData(LOCAL_USER_ID, userId);
    await AsyncStorage.removeItem(LOCAL_MODE_KEY);
  }
  await activate('cloud', userId, email);
}

export async function signIn(email: string, password: string) {
  if (!supabase) throw new AuthError('auth.errors.notConfigured');
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error || !data.session) throw new AuthError(friendlyAuthError(error?.message ?? 'unknown'));
  await afterCloudSignIn(data.session.user.id, data.session.user.email ?? null);
}

/** Returns 'signed_in' or 'confirm_email' (when the project requires email confirmation). */
export async function signUp(email: string, password: string): Promise<'signed_in' | 'confirm_email'> {
  if (!supabase) throw new AuthError('auth.errors.notConfigured');
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: AUTH_REDIRECT_URL } });
  if (error) throw new AuthError(friendlyAuthError(error.message));
  if (!data.session) return 'confirm_email';
  await afterCloudSignIn(data.session.user.id, data.session.user.email ?? null);
  return 'signed_in';
}

/** Where Supabase email links (confirm sign-up, reset password) return. Listed in supabase/config.toml. */
// On the web app the links come back to the site itself (e.g. https://…/Forma/auth-callback).
export const AUTH_REDIRECT_URL =
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}${process.env.EXPO_BASE_URL ?? ''}/auth-callback`
    : 'forma://auth-callback';

export async function resetPassword(email: string) {
  if (!supabase) throw new AuthError('auth.errors.notConfigured');
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: AUTH_REDIRECT_URL });
  if (error) throw new AuthError(friendlyAuthError(error.message));
}

/** Reads the parameters Supabase puts in the query string and/or fragment of an email link. */
export function parseAuthLink(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const query = url.split('#')[0].split('?')[1] ?? '';
  const fragment = url.split('#')[1] ?? '';
  for (const part of [query, fragment]) new URLSearchParams(part).forEach((v, k) => (out[k] = v));
  return out;
}

/**
 * Completes sign-in from an email link (sign-up confirmation or password recovery).
 * Returns 'recovery' when the user still has to choose a new password.
 */
export async function completeAuthFromLink(url: string): Promise<'recovery' | 'signed_in'> {
  if (!supabase) throw new AuthError('auth.errors.notConfigured');
  const p = parseAuthLink(url);
  if (p.error || p.error_code) throw new AuthError('auth.errors.linkInvalid');
  let result;
  if (p.code) result = await supabase.auth.exchangeCodeForSession(p.code);
  else if (p.access_token && p.refresh_token) result = await supabase.auth.setSession({ access_token: p.access_token, refresh_token: p.refresh_token });
  else throw new AuthError('auth.errors.linkInvalid');
  const session = result.data.session;
  if (result.error || !session) throw new AuthError('auth.errors.linkInvalid');
  await afterCloudSignIn(session.user.id, session.user.email ?? null);
  return p.type === 'recovery' ? 'recovery' : 'signed_in';
}

export async function updatePassword(password: string) {
  if (!supabase) throw new AuthError('auth.errors.notConfigured');
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new AuthError(friendlyAuthError(error.message));
}

/** Signs out. Cloud data stays on the server; the local cache for this account is cleared. */
export async function signOut() {
  const { mode, userId } = useSession.getState();
  await flushToDisk();
  if (mode === 'cloud' && supabase) {
    await syncNow().catch(() => undefined);
    await supabase.auth.signOut();
    if (userId) await wipeUserData(userId);
  }
  if (mode === 'local') await AsyncStorage.removeItem(LOCAL_MODE_KEY);
  resetMemory();
  useSession.setState({ mode: 'signedOut', userId: null, email: null });
}

/** Permanently deletes the account (server + device) or, in local mode, all local data. */
export async function deleteAccount() {
  const { mode, userId } = useSession.getState();
  if (mode === 'cloud' && supabase) {
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    if (error) throw new AuthError('errors.deleteFailed');
    await supabase.auth.signOut().catch(() => undefined);
  }
  if (userId) await wipeUserData(userId);
  await AsyncStorage.removeItem(LOCAL_MODE_KEY);
  resetMemory();
  useSession.setState({ mode: 'signedOut', userId: null, email: null });
}

export const cloudAvailable = isSupabaseConfigured;
export const currentUserId = () => useDb.getState().userId;
