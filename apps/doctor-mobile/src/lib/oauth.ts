import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

// Ensures any in-progress browser auth session closes properly on redirect
WebBrowser.maybeCompleteAuthSession();

const DEFAULT_REDIRECT_URL = 'breathy-doctor://auth/callback';

// Deduplicate PKCE auth codes in case both WebBrowser and Linking receive the URL
const handledAuthCodes = new Set<string>();

export function getAuthRedirectUrl(): string {
  const url = Linking.createURL('auth/callback');
  if (!url || url.startsWith(':///')) {
    return DEFAULT_REDIRECT_URL;
  }
  return url;
}

function parseCallbackParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const extract = (segment: string) => {
    if (!segment) return;
    const sp = new URLSearchParams(segment);
    sp.forEach((value, key) => {
      params[key] = value;
    });
  };

  const hashIndex = url.indexOf('#');
  const queryIndex = url.indexOf('?');

  if (queryIndex !== -1) {
    const queryEnd = hashIndex !== -1 && hashIndex > queryIndex ? hashIndex : url.length;
    extract(url.slice(queryIndex + 1, queryEnd));
  }

  if (hashIndex !== -1) {
    extract(url.slice(hashIndex + 1));
  }

  return params;
}

export async function completeOAuthFromUrl(
  url: string
): Promise<{ session: Session; user: User } | null> {
  if (!url) return null;

  const params = parseCallbackParams(url);

  if (params.error || params.error_description) {
    const message = params.error_description
      ? decodeURIComponent(params.error_description.replace(/\+/g, ' '))
      : params.error;
    throw new Error(message || 'Google sign-in failed.');
  }

  // 1. PKCE flow (?code=...)
  if (params.code) {
    if (handledAuthCodes.has(params.code)) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        return { session: data.session, user: data.session.user };
      }
      return null;
    }

    handledAuthCodes.add(params.code);
    const { data, error } = await supabase.auth.exchangeCodeForSession(params.code);
    if (error) {
      handledAuthCodes.delete(params.code);
      throw error;
    }
    if (!data.session || !data.user) {
      throw new Error('Could not establish session after Google sign-in.');
    }
    return { session: data.session, user: data.user };
  }

  // 2. Implicit flow fallback (#access_token=...&refresh_token=...)
  if (params.access_token && params.refresh_token) {
    const { data, error } = await supabase.auth.setSession({
      access_token: params.access_token,
      refresh_token: params.refresh_token,
    });
    if (error) throw error;
    if (!data.session || !data.user) {
      throw new Error('Could not establish session after Google sign-in.');
    }
    return { session: data.session, user: data.user };
  }

  return null;
}

export type GoogleSignInResult =
  | { status: 'success'; session: Session; user: User }
  | { status: 'cancelled' };

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  const redirectTo = getAuthRedirectUrl();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });

  if (error) throw error;
  if (!data?.url) {
    throw new Error('Unable to start Google sign-in. Please try again.');
  }

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);

  if (result.type === 'success' && result.url) {
    const completed = await completeOAuthFromUrl(result.url);
    if (completed) {
      return { status: 'success', ...completed };
    }
    throw new Error('Google sign-in returned an invalid response. Please try again.');
  }

  // On some Android devices, the custom scheme intent wakes Linking before
  // openAuthSessionAsync resolves, causing it to return 'dismiss'.
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user) {
    return {
      status: 'success',
      session: sessionData.session,
      user: sessionData.session.user,
    };
  }

  return { status: 'cancelled' };
}
