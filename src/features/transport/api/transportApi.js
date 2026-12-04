import { getValidAccessToken, refreshAccessTokenOn401 } from '../../../lib/authToken';

const RAILWAY_PROD_URL = 'https://iv-management-system-production.up.railway.app/api';

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api`
  : typeof window !== 'undefined' &&
      !window.location.hostname.includes('localhost') &&
      !window.location.hostname.includes('127.0.0.1')
    ? RAILWAY_PROD_URL
    : '/api';

async function transportRequest(path, options = {}, retried401 = false) {
  const token = await getValidAccessToken();
  const res = await fetch(`${API_BASE}/transport${path}`, {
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
      return transportRequest(path, options, true);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Transport server returned a non-JSON response.');
  }

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.ok) {
    throw new Error(payload?.error || `Request failed (${res.status})`);
  }

  return payload.data;
}

export const transportApi = {
  getOverview() {
    return transportRequest('/overview');
  },

  createUnit(body) {
    return transportRequest('/units', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateUnit(id, body) {
    return transportRequest(`/units/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  deleteUnit(id) {
    return transportRequest(`/units/${id}`, {
      method: 'DELETE',
    });
  },

  getUnitCoaches(unitId) {
    return transportRequest(`/units/${unitId}/coaches`);
  },

  createCoach(unitId, body) {
    return transportRequest(`/units/${unitId}/coaches`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  bulkCreateCoaches(unitId, bulkBody) {
    return transportRequest(`/units/${unitId}/coaches`, {
      method: 'POST',
      body: JSON.stringify({ bulk: bulkBody }),
    });
  },

  updateCoach(coachId, body) {
    return transportRequest(`/coaches/${coachId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  deleteCoach(coachId) {
    return transportRequest(`/coaches/${coachId}`, {
      method: 'DELETE',
    });
  },

  assign(body) {
    return transportRequest('/assign', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  autoAssign(body) {
    return transportRequest('/assign', {
      method: 'POST',
      body: JSON.stringify({ autoAssign: true, ...body }),
    });
  },

  clearAssignment(userId) {
    return transportRequest(`/assign/${userId}`, {
      method: 'DELETE',
    });
  },
};
