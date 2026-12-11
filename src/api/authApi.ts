import type { AuthUser } from '../types/contributions';

// Keep Supabase JWT tokens strictly in JS memory (never localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let inMemoryRefreshToken: string | null = null;

export class AuthApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.code = code;
  }
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAuthTokens(accessToken: string | null, refreshToken?: string | null): void {
  inMemoryAccessToken = accessToken;
  if (refreshToken !== undefined) {
    inMemoryRefreshToken = refreshToken;
  }
}

export function clearAuthTokens(): void {
  inMemoryAccessToken = null;
  inMemoryRefreshToken = null;
}

const TECHNICAL_ERROR_PATTERN =
  /supabase|postgres|pgrst|jwt|token|gotrue|failed to fetch|networkerror|unexpected token|econnrefused|sql|rls|env|secret/i;

function sanitizeUserAuthMessage(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed || TECHNICAL_ERROR_PATTERN.test(trimmed)) {
    if (trimmed) {
      console.error('[authApi] Suppressed technical auth error:', trimmed);
    }
    return fallback;
  }
  return trimmed;
}

function parseErrorBody(payload: unknown, fallback: string): { message: string; code: string } {
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const errVal = record.error;
    if (typeof errVal === 'string' && errVal.trim()) {
      return {
        message: sanitizeUserAuthMessage(errVal, fallback),
        code: typeof record.code === 'string' ? record.code : 'AUTH_ERROR',
      };
    }
    if (errVal && typeof errVal === 'object') {
      const nested = errVal as Record<string, unknown>;
      if (typeof nested.message === 'string' && nested.message.trim()) {
        return {
          message: sanitizeUserAuthMessage(nested.message, fallback),
          code: typeof nested.code === 'string' ? nested.code : 'AUTH_ERROR',
        };
      }
    }
  }
  return { message: fallback, code: 'AUTH_ERROR' };
}

export interface AuthStatusResponse {
  authConfigured: boolean;
  user: AuthUser | null;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (inMemoryAccessToken) {
    headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  const res = await fetch('/api/auth', { method: 'GET', headers });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = parseErrorBody(payload, 'Couldn’t check your sign-in status.');
    throw new AuthApiError(parsed.message, res.status, parsed.code);
  }
  return payload as AuthStatusResponse;
}

export async function loginWithSupabase(
  email: string,
  password: string,
): Promise<AuthUser> {
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ action: 'login', email, password }),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = parseErrorBody(payload, 'Couldn’t sign you in. Try again.');
    throw new AuthApiError(parsed.message, res.status, parsed.code);
  }
  const data = payload as {
    accessToken: string;
    refreshToken?: string | null;
    user: AuthUser;
  };
  setAuthTokens(data.accessToken, data.refreshToken ?? null);
  return data.user;
}

export interface SignUpResult {
  emailConfirmationRequired: boolean;
  message?: string;
  user?: AuthUser;
}

export async function signUpWithSupabase(
  name: string,
  email: string,
  password: string,
): Promise<SignUpResult> {
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ action: 'signup', name, email, password }),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = parseErrorBody(payload, 'Couldn’t create your account. Try again.');
    throw new AuthApiError(parsed.message, res.status, parsed.code);
  }
  const data = payload as {
    emailConfirmationRequired?: boolean;
    message?: string;
    accessToken?: string;
    refreshToken?: string | null;
    user?: AuthUser;
  };
  if (data.accessToken && data.user) {
    setAuthTokens(data.accessToken, data.refreshToken ?? null);
    return { emailConfirmationRequired: false, user: data.user };
  }
  return {
    emailConfirmationRequired: true,
    message:
      data.message ||
      'Account created. Confirm your email address before signing in.',
  };
}

export async function logoutFromSupabase(): Promise<void> {
  const token = inMemoryAccessToken;
  clearAuthTokens();
  try {
    await fetch('/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action: 'logout' }),
    });
  } catch {
    // Ignore network failures on sign-out after clearing local session
  }
}

export async function requestPasswordReset(email: string): Promise<string> {
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ action: 'reset-password', email }),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = parseErrorBody(
      payload,
      'Couldn’t send the password reset link. Try again.',
    );
    throw new AuthApiError(parsed.message, res.status, parsed.code);
  }
  return (payload as { message?: string })?.message || 'Password reset instructions sent.';
}

export async function refreshInMemorySession(): Promise<AuthUser | null> {
  if (!inMemoryRefreshToken) return null;
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ action: 'refresh', refreshToken: inMemoryRefreshToken }),
  });
  if (!res.ok) {
    clearAuthTokens();
    return null;
  }
  const data = (await res.json()) as {
    accessToken: string;
    refreshToken?: string | null;
    user: AuthUser;
  };
  setAuthTokens(data.accessToken, data.refreshToken ?? null);
  return data.user;
}
