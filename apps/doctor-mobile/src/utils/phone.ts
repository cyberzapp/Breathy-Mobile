// ---------------------------------------------------------------------------
// Doctor Phone & Name Normalization Helpers
// ---------------------------------------------------------------------------
// Doctors can enter/update their mobile number directly without OTP
// verification. Empty inputs normalize to `null` (never "") so PostgreSQL
// UNIQUE constraints on `doctors.phone_no` never collide across users.
// ---------------------------------------------------------------------------

const COUNTRY_CODE = '+91';

/**
 * Extracts the 10-digit Indian local number from stored values like
 * "+919876543210", "+91 9876543210", "919876543210", or "9876543210".
 */
export function extractIndianLocalPhone(raw?: string | null): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length > 10 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  return digits.slice(0, 10);
}

/**
 * Validates and normalizes a doctor's optional mobile number input.
 * - Blank -> { value: null, error: null }
 * - 10 digits -> { value: "+91XXXXXXXXXX", error: null }
 * - 12 digits starting with 91 -> { value: "+91XXXXXXXXXX", error: null }
 * - International E.164 (+[1-9]\d{9,14}) -> { value: cleaned, error: null }
 */
export function normalizeDoctorPhone(raw?: string | null): {
  value: string | null;
  error: string | null;
} {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { value: null, error: null };
  }

  const compact = trimmed.replace(/[\s\-()]/g, '');

  if (/^\d{10}$/.test(compact)) {
    return { value: `${COUNTRY_CODE}${compact}`, error: null };
  }

  if (/^91\d{10}$/.test(compact)) {
    return { value: `+${compact}`, error: null };
  }

  if (/^\+[1-9]\d{9,14}$/.test(compact)) {
    return { value: compact, error: null };
  }

  return {
    value: null,
    error: 'Please enter a valid 10-digit mobile number, or leave it blank.',
  };
}

/**
 * Formats a stored phone number for UI display (e.g., "+91 9876543210").
 */
export function formatDoctorPhone(raw?: string | null): string {
  if (!raw) return '';
  const compact = raw.replace(/[\s\-()]/g, '');
  if (/^\+91\d{10}$/.test(compact)) {
    return `+91 ${compact.slice(3)}`;
  }
  if (/^91\d{10}$/.test(compact)) {
    return `+91 ${compact.slice(2)}`;
  }
  if (/^\d{10}$/.test(compact)) {
    return `+91 ${compact}`;
  }
  return raw;
}

/**
 * Strips any leading "Dr." or "Prof." prefix from OAuth display names
 * so onboarding does not produce "Dr. Dr. Name".
 */
export function splitDoctorPrefix(rawName?: string | null): {
  prefix: 'Dr.' | 'Prof.';
  name: string;
} {
  const trimmed = (rawName ?? '').trim();
  if (/^prof\.?\s+/i.test(trimmed)) {
    return { prefix: 'Prof.', name: trimmed.replace(/^prof\.?\s+/i, '').trim() };
  }
  if (/^dr\.?\s+/i.test(trimmed)) {
    return { prefix: 'Dr.', name: trimmed.replace(/^dr\.?\s+/i, '').trim() };
  }
  return { prefix: 'Dr.', name: trimmed };
}
