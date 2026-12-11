import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { AuthUser } from '../types/contributions.ts';

export interface AuthenticatedContext {
  user: AuthUser;
  accessToken: string;
}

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

export async function verifySupabaseSession(
  authHeader: string | string[] | undefined,
): Promise<AuthenticatedContext | null> {
  const token = extractBearerToken(authHeader);
  if (!token) return null;

  const client = createAnonSupabaseClient();
  if (!client) return null;

  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) {
    return null;
  }

  const roles = await resolveUserRoles(data.user.id, token);
  return {
    accessToken: token,
    user: {
      id: data.user.id,
      email: data.user.email ?? '',
      name: deriveDisplayName(data.user),
      isModerator: roles.isModerator,
      staffSchoolIds: roles.staffSchoolIds,
    },
  };
}
