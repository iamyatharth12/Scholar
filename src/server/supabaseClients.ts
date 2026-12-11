import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { AuthUser } from '../types/contributions.ts';
import type { ApiRequest } from './httpHelpers.ts';
import {
  appendVaryHeader,
  clearSessionCookies,
  getSessionCookies,
  setSessionCookies,
} from './sessionCookies.ts';

export interface AuthenticatedContext {
  user: AuthUser;
  accessToken: string;
}

interface RefreshedSessionResult {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
  user: User;
}

const inflightRefreshes = new Map<string, Promise<RefreshedSessionResult | null>>();

export function getSupabaseUrl(): string | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  return url || null;
}

export function getSupabaseAnonKey(): string | null {
  const key = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )?.trim();
  return key || null;
}

export function getSupabaseServiceRoleKey(): string | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return key || null;
}

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey());
}

export function isSupabaseServiceConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseServiceRoleKey());
}

export function createAnonSupabaseClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createUserSupabaseClient(accessToken: string): SupabaseClient | null {
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export function createServiceSupabaseClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const serviceKey = getSupabaseServiceRoleKey();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function deriveDisplayName(user: Pick<User, 'email' | 'user_metadata'>): string {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    '';
  if (rawName) return rawName.slice(0, 120);
  const email = user.email ?? 'Scholar Member';
  return email
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .slice(0, 120);
}

export function extractBearerToken(authHeader: string | string[] | undefined): string | null {
  const value = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!value || typeof value !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  const token = match?.[1]?.trim();
  return token && token.length >= 20 ? token : null;
}

export async function resolveUserRoles(
  userId: string,
  accessToken?: string,
): Promise<{ isModerator: boolean; staffSchoolIds: string[] }> {
  const client =
    createServiceSupabaseClient() ??
    (accessToken ? createUserSupabaseClient(accessToken) : null);

  if (!client) {
    return { isModerator: false, staffSchoolIds: [] };
  }

  let isModerator = false;
  let staffSchoolIds: string[] = [];

  try {
    const { data: roleRows, error: roleErr } = await client
      .from('user_roles')
      .select('role')
      .eq('user_id', userId);
    if (!roleErr && Array.isArray(roleRows)) {
      isModerator = roleRows.some(
        (r: { role?: string }) => r.role === 'moderator' || r.role === 'admin',
      );
    }
  } catch {
    // Table may not be migrated yet; default cleanly to non-moderator
  }

  try {
    const { data: staffRows, error: staffErr } = await client
      .from('school_staff_assignments')
      .select('school_id')
      .eq('user_id', userId);
    if (!staffErr && Array.isArray(staffRows)) {
      staffSchoolIds = staffRows
        .map((r: { school_id?: string }) => String(r.school_id ?? '').trim())
        .filter(Boolean);
    }
  } catch {
    // Table may not be migrated yet; default cleanly to empty assignments
  }

  return { isModerator, staffSchoolIds };
}

async function buildAuthenticatedContext(
  user: User,
  accessToken: string,
): Promise<AuthenticatedContext> {
  const roles = await resolveUserRoles(user.id, accessToken);
  return {
    accessToken,
    user: {
      id: user.id,
      email: user.email ?? '',
      name: deriveDisplayName(user),
      isModerator: roles.isModerator,
      staffSchoolIds: roles.staffSchoolIds,
    },
  };
}

async function verifyAccessToken(token: string): Promise<AuthenticatedContext | null> {
  const client = createAnonSupabaseClient();
  if (!client) return null;

  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) {
    return null;
  }

  return buildAuthenticatedContext(data.user, token);
}

async function refreshWithTokenDeduplicated(
  refreshToken: string,
): Promise<RefreshedSessionResult | null> {
  const key = createHash('sha256').update(refreshToken).digest('hex');
  const existing = inflightRefreshes.get(key);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<RefreshedSessionResult | null> => {
    const client = createAnonSupabaseClient();
    if (!client) return null;

    const { data, error } = await client.auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (error || !data?.session || !data?.user) {
      return null;
    }

    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token ?? null,
      expiresIn: data.session.expires_in ?? null,
      user: data.user,
    };
  })().finally(() => {
    inflightRefreshes.delete(key);
  });

  inflightRefreshes.set(key, promise);
  return promise;
}

export async function verifySupabaseSession(
  authHeader: string | string[] | undefined,
): Promise<AuthenticatedContext | null> {
  const token = extractBearerToken(authHeader);
  if (!token) return null;
  return verifyAccessToken(token);
}

export async function resolveRequestSession(
  req: ApiRequest,
  res?: ServerResponse,
): Promise<AuthenticatedContext | null> {
  const bearerToken = extractBearerToken(req.headers.authorization);
  if (bearerToken) {
    return verifyAccessToken(bearerToken);
  }

  const { accessToken, refreshToken } = getSessionCookies(req);
  if (!accessToken && !refreshToken) {
    return null;
  }

  if (res) {
    appendVaryHeader(res, 'Cookie');
  }

  if (accessToken) {
    const verified = await verifyAccessToken(accessToken);
    if (verified) {
      return verified;
    }
  }

  if (refreshToken) {
    const refreshed = await refreshWithTokenDeduplicated(refreshToken);
    if (refreshed) {
      if (res) {
        setSessionCookies(res, req, {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken ?? refreshToken,
          expiresIn: refreshed.expiresIn,
        });
      }
      return buildAuthenticatedContext(refreshed.user, refreshed.accessToken);
    }
  }

  if (res) {
    clearSessionCookies(res, req);
  }
  return null;
}

async function callGoTrueLogout(accessToken: string): Promise<boolean> {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) return false;

  try {
    const response = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    return response.ok || response.status === 204;
  } catch {
    return false;
  }
}

export async function revokeSupabaseSession(
  accessToken: string | null,
  refreshToken: string | null,
): Promise<boolean> {
  if (!isSupabaseAuthConfigured()) {
    return false;
  }

  if (accessToken) {
    const revoked = await callGoTrueLogout(accessToken);
    if (revoked) {
      return true;
    }
  }

  if (refreshToken) {
    const refreshed = await refreshWithTokenDeduplicated(refreshToken);
    if (refreshed?.accessToken) {
      return callGoTrueLogout(refreshed.accessToken);
    }
  }

  return false;
}
