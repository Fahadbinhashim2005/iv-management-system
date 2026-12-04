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

/**
 * Parses a comma-separated list of seat numbers and ranges (e.g. "17-22, 25-30, 32")
 * into a sorted, deduplicated array of integers (1..200).
 * Returns { valid: true, seats: number[] } or { valid: false, error: string }.
 */
export function parseSeatNumbersSpec(raw) {
  const text = String(raw ?? '').trim();
  if (!text) {
    return { valid: false, error: 'Enter at least one seat number or range (e.g. 17-22, 25-30).' };
  }

  const parts = text.split(/[\s,]+/).filter(Boolean);
  const seatSet = new Set();

  for (const part of parts) {
    const rangeMatch = /^(\d+)-(\d+)$/.exec(part);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > 200 || start > end) {
        return {
          valid: false,
          error: `Invalid seat range "${part}". Seats must be between 1 and 200.`,
        };
      }
      for (let n = start; n <= end; n++) {
        seatSet.add(n);
      }
      continue;
    }

    if (/^\d+$/.test(part)) {
      const n = Number(part);
      if (!Number.isInteger(n) || n < 1 || n > 200) {
        return {
          valid: false,
          error: `Invalid seat number "${part}". Seats must be between 1 and 200.`,
        };
      }
      seatSet.add(n);
      continue;
    }

    return {
      valid: false,
      error: `Invalid seat token "${part}". Use numbers or ranges like 17-22, 25-30.`,
    };
  }

  const seats = Array.from(seatSet).sort((a, b) => a - b);
  if (seats.length === 0 || seats.length > 200) {
    return { valid: false, error: 'Coach must have between 1 and 200 seats.' };
  }
  return { valid: true, seats };
}
