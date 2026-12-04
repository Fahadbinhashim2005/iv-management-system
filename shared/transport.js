export const COACH_LABEL_REGEX = /^[A-Za-z0-9]{1,20}$/;
export const BERTH_PATTERN = ['LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL', 'SU'];

export function normalizeCoachLabel(raw) {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

export function isValidCoachLabel(raw) {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  return COACH_LABEL_REGEX.test(clean);
}

export function validateTrackingUrl(raw) {
  if (raw === undefined || raw === null) {
    return { valid: true, value: null };
  }
  const clean = String(raw).trim();
  if (!clean) {
    return { valid: true, value: null };
  }
  if (clean.length > 500) {
    return { valid: false, error: 'Tracking link must be 500 characters or less.' };
  }
  if (!clean.startsWith('https://')) {
    return { valid: false, error: 'Tracking link must start with https://' };
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'Tracking link must use https://' };
    }
    return { valid: true, value: clean };
  } catch {
    return { valid: false, error: 'Tracking link must be a valid https:// URL.' };
  }
}

export function getBerthForSeat(seatNumber, useBerths) {
  if (!useBerths) return null;
  const num = Number(seatNumber);
  if (!Number.isInteger(num) || num < 1) return null;
  return BERTH_PATTERN[(num - 1) % BERTH_PATTERN.length];
}

export function formatSeatLabel(seatNumber, berth) {
  const numStr = String(seatNumber ?? '').trim();
  if (!numStr) return '';
  return berth ? `${numStr} (${berth})` : numStr;
}
