/**
 * Shared Username Validation, Normalization & Internal Auth Mapping
 * Used by both React frontend and Express backend.
 */

export const INTERNAL_AUTH_EMAIL_DOMAIN = 'users.ivconnect.app';

export const USERNAME_RULES = [
  '3 to 30 characters long',
  'Lowercase letters (a–z), numbers (0–9), hyphens (-), dots (.), and underscores (_) only',
  'Must start and end with a letter or number',
  'No spaces, @ symbols, or consecutive punctuation (--, .., __)',
  'Must be unique across all users',
];

export const USERNAME_RULES_SUMMARY =
  '3–30 chars • letters a–z, numbers 0–9, -, . and _ • start/end with letter or number • no spaces or @';

const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{1,28}[a-z0-9])$/;

/**
 * Normalize raw user input to canonical lowercase trimmed username.
 */
export function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

/**
 * Validate a username against IV Connect rules.
 * Returns { valid: boolean, normalized: string, error: string | null }.
 */
export function validateUsername(raw) {
  const normalized = normalizeUsername(raw);

  if (!normalized) {
    return { valid: false, normalized, error: 'Username is required.' };
  }
  if (normalized.length < 3 || normalized.length > 30) {
    return {
      valid: false,
      normalized,
      error: 'Username must be between 3 and 30 characters long.',
    };
  }
  if (/\s/.test(normalized) || normalized.includes('@')) {
    return {
      valid: false,
      normalized,
      error: 'Username cannot contain spaces or @ symbols.',
    };
  }
  if (/[^a-z0-9._-]/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Username can only contain letters (a-z), numbers (0-9), hyphens (-), dots (.), and underscores (_).',
    };
  }
  if (!/^[a-z0-9]/.test(normalized) || !/[a-z0-9]$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Username must start and end with a letter or number.',
    };
  }
  if (/[._-]{2}/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Username cannot contain consecutive hyphens, dots, or underscores (e.g. --, .., __).',
    };
  }
  if (!USERNAME_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: `Invalid username. Rules: ${USERNAME_RULES_SUMMARY}.`,
    };
  }

  return { valid: true, normalized, error: null };
}

/**
 * Derive a clean valid username from a legacy email or display fallback (for migration/display).
 */
export function deriveUsernameFromEmail(emailOrUsername) {
  const raw = normalizeUsername(emailOrUsername);
  if (!raw) return '';
  if (!raw.includes('@') && validateUsername(raw).valid) return raw;
  if (raw === 'admin@college.edu') return 'admin';

  let local = raw.includes('@') ? raw.split('@')[0] : raw;
  local = local
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/([._-])\1+/g, '$1')
    .replace(/([._-])[._-]+/g, '$1')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (local.length < 3) {
    local = `${local || 'usr'}${'000'.slice(local.length || 0)}`;
  }
  if (local.length > 30) {
    local = local.slice(0, 30).replace(/[._-]+$/g, '') || local.slice(0, 30);
  }
  return local;
}

/**
 * Convert a validated username into the synthetic internal email required by Supabase Auth GoTrue.
 * Never exposed to end users.
 */
export function toInternalAuthEmail(username) {
  const normalized = normalizeUsername(username);
  if (!normalized) return '';
  if (normalized.includes('@')) return normalized;
  return `${normalized}@${INTERNAL_AUTH_EMAIL_DOMAIN}`;
}

/**
 * Derive a readable default full name from a username when none is provided.
 */
export function formatDisplayNameFromUsername(username) {
  const clean = normalizeUsername(username);
  if (!clean) return 'User';
  return clean
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Extract display username from a profile/user object cleanly.
 */
export function getProfileUsername(userObj) {
  if (!userObj) return '';
  if (userObj.username) return normalizeUsername(userObj.username);
  if (userObj.user_metadata?.username) return normalizeUsername(userObj.user_metadata.username);
  if (userObj.email) return deriveUsernameFromEmail(userObj.email);
  return '';
}
