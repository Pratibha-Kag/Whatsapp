/**
 * Frontend API Service Layer.
 * Connects directly to the Express + PostgreSQL backend via fetch + HttpOnly refresh cookie.
 */

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

export const isApiAuthEnabled = () => import.meta.env.VITE_USE_API_AUTH === 'true';

const ACCESS_TOKEN_STORAGE_KEY = 'wcrm_access_token';

function readStoredAccessToken() {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

let inMemoryAccessToken = readStoredAccessToken();
let refreshPromise = null;
let lastRefreshFailureReason = null; // 'unauthorized' | 'transient' | null
let authRedirectScheduled = false;

function handleUnauthenticatedSession() {
  clearAccessToken();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('user');
      localStorage.removeItem('role');
      localStorage.removeItem('selectedAccount');
    }
    if (typeof window !== 'undefined' && window.location.pathname !== '/login' && !authRedirectScheduled) {
      authRedirectScheduled = true;
      window.location.assign('/login');
    }
  } catch {
    // Ignore browser storage/navigation errors
  }
}

export const getAccessToken = () => inMemoryAccessToken;
export const setAccessToken = (token) => {
  inMemoryAccessToken = token || null;
  if (inMemoryAccessToken) {
    authRedirectScheduled = false;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (inMemoryAccessToken) {
        sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, inMemoryAccessToken);
      } else {
        sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage errors
  }
};
export const clearAccessToken = () => {
  setAccessToken(null);
};

async function refreshAccessToken() {
  if (!refreshPromise) {
    lastRefreshFailureReason = null;
    refreshPromise = fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            lastRefreshFailureReason = 'unauthorized';
            clearAccessToken();
          } else {
            lastRefreshFailureReason = 'transient';
          }
          return null;
        }
        const payload = await res.json();
        const nextToken = payload?.data?.accessToken || null;
        lastRefreshFailureReason = nextToken ? null : 'unauthorized';
        setAccessToken(nextToken);
        return nextToken;
      })
      .catch(() => {
        lastRefreshFailureReason = 'transient';
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function request(method, url, body, options = {}) {
  const normalizedUrl = url.startsWith('/') ? url : `/${url}`;
  const isAuthEndpoint =
    normalizedUrl.startsWith('/auth/login') ||
    normalizedUrl.startsWith('/auth/refresh') ||
    normalizedUrl.startsWith('/auth/logout');

  if (!isAuthEndpoint && !inMemoryAccessToken && !options.headers?.Authorization) {
    const preRefreshed = await refreshAccessToken();
    if (!preRefreshed && lastRefreshFailureReason === 'unauthorized') {
      handleUnauthenticatedSession();
      throw Object.assign(new Error('Session expired. Please log in again.'), { status: 401 });
    }
  }

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const headers = {
    ...(body !== undefined && !isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  const sentToken = headers.Authorization ? null : inMemoryAccessToken;
  if (inMemoryAccessToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${normalizedUrl}`, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers,
    ...(body !== undefined ? { body: isFormData ? body : JSON.stringify(body) } : {}),
  });

  if (response.status === 401 && !isAuthEndpoint) {
    if (!options._retried) {
      if (inMemoryAccessToken && sentToken !== inMemoryAccessToken) {
        return request(method, normalizedUrl, body, { ...options, _retried: true });
      }
      const newToken = await refreshAccessToken();
      if (newToken) {
        return request(method, normalizedUrl, body, { ...options, _retried: true });
      }
    }
    if (lastRefreshFailureReason === 'unauthorized') {
      handleUnauthenticatedSession();
    }
  }

  const payload = await response.json().catch(() => ({
    success: false,
    error: { code: 'INVALID_RESPONSE', message: 'Unexpected server response' },
  }));

  if (!response.ok || payload?.success === false) {
    const err = new Error(payload?.error?.message || `Request failed with status ${response.status}`);
    err.status = response.status;
    err.code = payload?.error?.code;
    err.details = payload?.error?.details;
    throw err;
  }

  return payload;
}

export const apiRequest = (url, options = {}) => {
  const { method = 'GET', body, ...rest } = options;
  return request(method, url, body, rest);
};

export async function apiDownloadText(url, _retried = false) {
  const normalizedUrl = url.startsWith('/') ? url : `/${url}`;
  const headers = {};
  if (inMemoryAccessToken) {
    headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  const res = await fetch(`${API_BASE_URL}${normalizedUrl}`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers,
  });
  if (res.status === 401 && !_retried) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiDownloadText(normalizedUrl, true);
    }
    if (lastRefreshFailureReason === 'unauthorized') {
      handleUnauthenticatedSession();
    }
  }
  if (!res.ok) {
    const errPayload = await res.json().catch(() => null);
    throw new Error(errPayload?.error?.message || `Download failed with status ${res.status}`);
  }
  return res.text();
}

const api = {
  get: async (url, options) => request('GET', url, undefined, options),
  post: async (url, data, options) => request('POST', url, data, options),
  put: async (url, data, options) => request('PUT', url, data, options),
  patch: async (url, data, options) => request('PATCH', url, data, options),
  delete: async (url, options) => request('DELETE', url, undefined, options),
  interceptors: {
    request: { use: () => {} },
    response: { use: () => {} },
  },
};

export const socket = {
  connected: false,
  on: () => {},
  off: () => {},
  emit: () => {},
  connect: () => {},
  disconnect: () => {},
};

export const connectSocket = () => {};
export const disconnectSocket = () => {};
export const subscribeToRoom = () => {};
export const unsubscribeFromRoom = () => {};

export default api;
