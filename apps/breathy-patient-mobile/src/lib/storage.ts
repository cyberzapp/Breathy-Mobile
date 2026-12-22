import 'react-native-get-random-values';
import { createMMKV } from 'react-native-mmkv';
import * as SecureStore from 'expo-secure-store';

const MMKV_KEY = 'mmkv.encryption.key';

function generateSecureKey(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback only if CSPRNG polyfill is unavailable in a test environment
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.slice(0, 32);
}

// Attempt to fetch the secure master key
let secureKey = SecureStore.getItem(MMKV_KEY);

if (!secureKey) {
  // Generate a cryptographically secure 32-char hex key if one doesn't exist
  secureKey = generateSecureKey();
  SecureStore.setItem(MMKV_KEY, secureKey);
}

// Initialize the Encrypted MMKV Instance
export const storage = createMMKV({
  id: 'secure-breathy-storage',
  encryptionKey: secureKey,
});

// A wrapper to use MMKV as a Supabase storage adapter
export const supabaseStorageAdapter = {
  getItem: (key: string) => {
    return storage.getString(key) ?? null;
  },
  setItem: (key: string, value: string) => {
    storage.set(key, value);
  },
  removeItem: (key: string) => {
    storage.remove(key);
  },
};

// A wrapper to use MMKV with Zustand persist middleware
export const zustandStorage = {
  setItem: (name: string, value: string) => {
    return storage.set(name, value);
  },
  getItem: (name: string) => {
    const value = storage.getString(name);
    return value ?? null;
  },
  removeItem: (name: string) => {
    return storage.remove(name);
  },
};

