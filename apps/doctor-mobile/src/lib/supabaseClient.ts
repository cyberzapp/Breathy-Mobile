import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

// ---------------------------------------------------------------------------
// Chunked SecureStore Adapter for Supabase
// ---------------------------------------------------------------------------
// Uses expo-secure-store to persist the Supabase session token in the device's
// encrypted keychain (iOS Keychain / Android Keystore).
//
// expo-secure-store enforces a 2048-byte limit per key; Google OAuth sessions
// regularly exceed 2048 bytes due to user_metadata & identities. This adapter
// transparently splits larger values across encrypted chunks while staying
// 100% backward-compatible with existing single-key sessions.
// ---------------------------------------------------------------------------

const CHUNK_SIZE = 1800;
const CHUNK_PREFIX = '__CHUNKED__:';

const getChunkKey = (key: string, index: number) => `${key}.__chunk_${index}`;

const ExpoSecureStoreAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw) return null;

    if (!raw.startsWith(CHUNK_PREFIX)) {
      return raw;
    }

    const chunkCount = parseInt(raw.slice(CHUNK_PREFIX.length), 10);
    if (!Number.isFinite(chunkCount) || chunkCount <= 0) {
      return null;
    }

    const chunks = await Promise.all(
      Array.from({ length: chunkCount }, (_, i) =>
        SecureStore.getItemAsync(getChunkKey(key, i))
      )
    );

    if (chunks.some((c) => c === null)) {
      return null;
    }

    return chunks.join('');
  },

  setItem: async (key: string, value: string): Promise<void> => {
    // Check if an older chunked entry exists so we can clean up stale chunks
    const existing = await SecureStore.getItemAsync(key);
    const prevCount =
      existing && existing.startsWith(CHUNK_PREFIX)
        ? parseInt(existing.slice(CHUNK_PREFIX.length), 10) || 0
        : 0;

    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      if (prevCount > 0) {
        await Promise.all(
          Array.from({ length: prevCount }, (_, i) =>
            SecureStore.deleteItemAsync(getChunkKey(key, i)).catch(() => {})
          )
        );
      }
      return;
    }

    const chunkCount = Math.ceil(value.length / CHUNK_SIZE);
    // Write all chunks first before updating the index marker
    await Promise.all(
      Array.from({ length: chunkCount }, (_, i) =>
        SecureStore.setItemAsync(
          getChunkKey(key, i),
          value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
        )
      )
    );
    await SecureStore.setItemAsync(key, `${CHUNK_PREFIX}${chunkCount}`);

    // Clean up any leftover chunks if the new value has fewer chunks than before
    if (prevCount > chunkCount) {
      await Promise.all(
        Array.from({ length: prevCount - chunkCount }, (_, idx) =>
          SecureStore.deleteItemAsync(getChunkKey(key, chunkCount + idx)).catch(() => {})
        )
      );
    }
  },

  removeItem: async (key: string): Promise<void> => {
    const existing = await SecureStore.getItemAsync(key);
    if (existing && existing.startsWith(CHUNK_PREFIX)) {
      const chunkCount = parseInt(existing.slice(CHUNK_PREFIX.length), 10) || 0;
      await Promise.all(
        Array.from({ length: chunkCount }, (_, i) =>
          SecureStore.deleteItemAsync(getChunkKey(key, i)).catch(() => {})
        )
      );
    }
    await SecureStore.deleteItemAsync(key);
  },
};

// ---------------------------------------------------------------------------
// Supabase Configuration
// ---------------------------------------------------------------------------
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn('Supabase URL or Anon Key is missing. Check your environment variables.');
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false, // Must be false for React Native
    flowType: 'pkce',
  },
});
