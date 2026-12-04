import { supabase, isSupabaseConfigured } from './supabaseClient';

let inflightRefreshPromise = null;

function decodeJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

/**
 * Returns true if the token is missing, malformed, or expired (within bufferMs).
 */
export function isTokenExpired(token, bufferMs = 60_000) {
  if (!token || typeof token !== 'string') return true;
  if (token.startsWith('demo_token_')) return isSupabaseConfigured;

  const payload = decodeJwtPayload(token);
  if (!payload || !payload.exp) {
    // Unknown format or opaque token — do not preemptively reject valid tokens
    return false;
  }

  // Signed ivsrv tokens store exp in ms; standard Supabase JWTs store exp in seconds
  const expMs = token.startsWith('ivsrv.') ? payload.exp : payload.exp * 1000;
  return expMs <= Date.now() + bufferMs;
}

async function runDeduplicatedRefresh() {
  if (!isSupabaseConfigured || !supabase) return null;
  if (!inflightRefreshPromise) {
    inflightRefreshPromise = supabase.auth
      .refreshSession()
      .then(({ data, error }) => {
        if (error || !data?.session?.access_token) return null;
        localStorage.setItem('iv_auth_token', data.session.access_token);
        return data.session.access_token;
      })
      .catch(() => null)
      .finally(() => {
        inflightRefreshPromise = null;
      });
  }
  return inflightRefreshPromise;
}

/**
 * Retrieve a non-expired access token for API requests.
 * Automatically triggers a single deduplicated Supabase session refresh when the
 * active JWT is expired or within 60 seconds of expiry.
 */
export async function getValidAccessToken({ forceRefresh = false } = {}) {
  const storedToken = localStorage.getItem('iv_auth_token');

  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const session = data?.session || null;

      if (session?.access_token) {
        const needsRefresh =
          forceRefresh ||
          isTokenExpired(session.access_token, 60_000) ||
          (session.expires_at && session.expires_at * 1000 <= Date.now() + 60_000);

        if (!needsRefresh) {
          localStorage.setItem('iv_auth_token', session.access_token);
          return session.access_token;
        }

        const refreshed = await runDeduplicatedRefresh();
        if (refreshed) return refreshed;

        if (!isTokenExpired(session.access_token, 2_000)) {
          return session.access_token;
        }
      } else if (forceRefresh) {
        const refreshed = await runDeduplicatedRefresh();
        if (refreshed) return refreshed;
      }
    } catch {
      // Fall back to stored fallback token below
    }
  }

  if (storedToken) {
    if (storedToken.startsWith('ivsrv.') && !isTokenExpired(storedToken, 5_000)) {
      return storedToken;
    }
    if (!isSupabaseConfigured && storedToken.startsWith('demo_token_')) {
      return storedToken;
    }
    if (!isTokenExpired(storedToken, 5_000)) {
      return storedToken;
    }
    localStorage.removeItem('iv_auth_token');
  }

  return null;
}

/**
 * Attempt to obtain a fresh access token after a 401 response.
 * Returns the new token only if it differs from the token that just failed.
 */
export async function refreshAccessTokenOn401(previousToken) {
  const fresh = await getValidAccessToken({ forceRefresh: true });
  if (fresh && fresh !== previousToken) {
    return fresh;
  }
  return null;
}
