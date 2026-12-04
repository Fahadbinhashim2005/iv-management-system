import { getValidAccessToken, refreshAccessTokenOn401 } from '../../../lib/authToken';

const RAILWAY_PROD_URL = 'https://iv-management-system-production.up.railway.app/api';

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api`
  : typeof window !== 'undefined' &&
      !window.location.hostname.includes('localhost') &&
      !window.location.hostname.includes('127.0.0.1')
    ? RAILWAY_PROD_URL
    : '/api';

async function updatesRequest(path, options = {}, retried401 = false) {
  const token = await getValidAccessToken();
  const res = await fetch(`${API_BASE}/announcements${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (res.status === 401 && !retried401) {
    const fresh = await refreshAccessTokenOn401(token);
    if (fresh) {
      return updatesRequest(path, options, true);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Updates server returned a non-JSON response.');
  }

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.ok) {
    throw new Error(payload?.error?.message || payload?.error || `Request failed (${res.status})`);
  }

  return payload.data;
}

export const updatesApi = {
  getAll() {
    return updatesRequest('');
  },

  broadcast(body) {
    return updatesRequest('', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async broadcastWithStatus(body, retried401 = false) {
    const token = await getValidAccessToken();
    const res = await fetch(`${API_BASE}/announcements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

    if (res.status === 401 && !retried401) {
      const fresh = await refreshAccessTokenOn401(token);
      if (fresh) {
        return this.broadcastWithStatus(body, true);
      }
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('Updates server returned a non-JSON response.');
    }

    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.ok) {
      throw new Error(payload?.error?.message || payload?.error || `Request failed (${res.status})`);
    }

    return { announcement: payload.data, push: payload.push || null };
  },

  togglePin(id, isPinned) {
    return updatesRequest(`/${id}/pin`, {
      method: 'PATCH',
      body: JSON.stringify({ isPinned }),
    });
  },

  remove(id) {
    return updatesRequest(`/${id}`, {
      method: 'DELETE',
    });
  },
};
