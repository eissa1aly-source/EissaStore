export interface AdminStatusSnapshot {
  setupRequired: boolean;
  authenticated: boolean;
  token?: string;
}

export interface AdminFetchContext {
  adminToken: string | null;
  onTokenRefreshed?: (token: string) => void;
  onSessionInvalid?: () => void;
}

export function buildAdminHeaders(
  adminToken?: string | null,
  extraHeaders?: HeadersInit,
): Headers {
  const headers = new Headers(extraHeaders);
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (adminToken && adminToken.trim()) {
    headers.set('Authorization', `Bearer ${adminToken.trim()}`);
  }
  return headers;
}

export async function recoverAdminSession(
  currentToken?: string | null,
): Promise<AdminStatusSnapshot> {
  const headers = new Headers({
    'X-Requested-With': 'XMLHttpRequest',
  });
  if (currentToken && currentToken.trim()) {
    headers.set('Authorization', `Bearer ${currentToken.trim()}`);
  }
  const res = await fetch('/api/admin/status', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
  });
  if (!res.ok) {
    return { setupRequired: false, authenticated: false };
  }
  const data = (await res.json()) as {
    setupRequired?: boolean;
    authenticated?: boolean;
    token?: string;
  };
  return {
    setupRequired: Boolean(data.setupRequired),
    authenticated: Boolean(data.authenticated),
    token: typeof data.token === 'string' && data.token.trim() ? data.token.trim() : undefined,
  };
}

export async function adminFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  ctx?: AdminFetchContext,
): Promise<Response> {
  const firstHeaders = buildAdminHeaders(ctx?.adminToken, init.headers);
  const firstRes = await fetch(input, {
    ...init,
    credentials: 'same-origin',
    cache: init.cache ?? 'no-store',
    headers: firstHeaders,
  });

  if (firstRes.status !== 401) {
    return firstRes;
  }

  // Attempt silent recovery via signed HttpOnly cookie before prompting user
  try {
    const recovered = await recoverAdminSession(ctx?.adminToken);
    if (recovered.authenticated && recovered.token) {
      ctx?.onTokenRefreshed?.(recovered.token);
      const retryHeaders = buildAdminHeaders(recovered.token, init.headers);
      const retryRes = await fetch(input, {
        ...init,
        credentials: 'same-origin',
        cache: init.cache ?? 'no-store',
        headers: retryHeaders,
      });
      if (retryRes.status !== 401) {
        return retryRes;
      }
    }
  } catch {
    // Fall through to invalid session notification
  }

  ctx?.onSessionInvalid?.();
  return firstRes;
}
