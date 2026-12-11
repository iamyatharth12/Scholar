import type { ServerResponse } from 'node:http';
import { HttpError } from '../src/server/contributionsService.ts';
import {
  type ApiRequest,
  handleApiError,
  readJsonBody,
  sendJson,
} from '../src/server/httpHelpers.ts';
import {
  createAnonSupabaseClient,
  createUserSupabaseClient,
  deriveDisplayName,
  extractBearerToken,
  isSupabaseAuthConfigured,
  resolveUserRoles,
  verifySupabaseSession,
} from '../src/server/supabaseClients.ts';

function validateEmail(raw: unknown): string {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Please enter a valid email address.', 'INVALID_EMAIL');
  }
  return email;
}

export default async function handler(req: ApiRequest, res: ServerResponse) {
  try {
    if (req.method === 'GET') {
      const configured = isSupabaseAuthConfigured();
      if (!configured) {
        sendJson(res, 200, { authConfigured: false, user: null });
        return;
      }
      const session = await verifySupabaseSession(req.headers.authorization);
      sendJson(res, 200, {
        authConfigured: true,
        user: session?.user ?? null,
      });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
      return;
    }

    const body = await readJsonBody(req, 16 * 1024);
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    if (action === 'logout') {
      const token = extractBearerToken(req.headers.authorization);
      if (token && isSupabaseAuthConfigured()) {
        const userClient = createUserSupabaseClient(token);
        if (userClient) {
          await userClient.auth.signOut().catch(() => undefined);
        }
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    const client = createAnonSupabaseClient();
    if (!client) {
      throw new HttpError(
        503,
        'Supabase Auth is not configured on the server yet. Add SUPABASE_URL and SUPABASE_ANON_KEY in Settings → Secrets to enable real sign-in and school contributions.',
        'SUPABASE_AUTH_UNCONFIGURED',
      );
    }

    if (action === 'login') {
      const email = validateEmail(body.email);
      const password = typeof body.password === 'string' ? body.password : '';
      if (password.length < 6) {
        throw new HttpError(
          400,
          'Password must be at least 6 characters.',
          'INVALID_PASSWORD',
        );
      }

      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error || !data.session || !data.user) {
        throw new HttpError(
          401,
          error?.message || 'Invalid email or password.',
          'INVALID_CREDENTIALS',
        );
      }

      const roles = await resolveUserRoles(data.user.id, data.session.access_token);
      sendJson(res, 200, {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at ?? null,
        user: {
          id: data.user.id,
          email: data.user.email ?? email,
          name: deriveDisplayName(data.user),
          isModerator: roles.isModerator,
          staffSchoolIds: roles.staffSchoolIds,
        },
      });
      return;
    }

    if (action === 'signup') {
      const email = validateEmail(body.email);
      const password = typeof body.password === 'string' ? body.password : '';
      const fullName = typeof body.name === 'string' ? body.name.trim() : '';

      if (fullName.length < 2 || fullName.length > 120) {
        throw new HttpError(
          400,
          'Please enter your full name (2–120 characters).',
          'INVALID_NAME',
        );
      }
      if (password.length < 6) {
        throw new HttpError(
          400,
          'Password must be at least 6 characters.',
          'INVALID_PASSWORD',
        );
      }

      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
        },
      });

      if (error || !data.user) {
        throw new HttpError(
          400,
          error?.message || 'Could not create your account.',
          'SIGNUP_FAILED',
        );
      }

      if (!data.session) {
        sendJson(res, 200, {
          emailConfirmationRequired: true,
          message:
            'Account created. Check your email inbox to confirm your address before signing in.',
        });
        return;
      }

      const roles = await resolveUserRoles(data.user.id, data.session.access_token);
      sendJson(res, 200, {
        emailConfirmationRequired: false,
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at ?? null,
        user: {
          id: data.user.id,
          email: data.user.email ?? email,
          name: deriveDisplayName(data.user),
          isModerator: roles.isModerator,
          staffSchoolIds: roles.staffSchoolIds,
        },
      });
      return;
    }

    if (action === 'refresh') {
      const refreshToken =
        typeof body.refreshToken === 'string' ? body.refreshToken.trim() : '';
      if (!refreshToken) {
        throw new HttpError(400, 'Refresh token is required.', 'INVALID_REFRESH');
      }

      const { data, error } = await client.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error || !data.session || !data.user) {
        throw new HttpError(401, 'Session expired. Please sign in again.', 'SESSION_EXPIRED');
      }

      const roles = await resolveUserRoles(data.user.id, data.session.access_token);
      sendJson(res, 200, {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at ?? null,
        user: {
          id: data.user.id,
          email: data.user.email ?? '',
          name: deriveDisplayName(data.user),
          isModerator: roles.isModerator,
          staffSchoolIds: roles.staffSchoolIds,
        },
      });
      return;
    }

    if (action === 'reset-password') {
      const email = validateEmail(body.email);
      const { error } = await client.auth.resetPasswordForEmail(email);
      if (error) {
        throw new HttpError(400, error.message, 'RESET_FAILED');
      }
      sendJson(res, 200, {
        ok: true,
        message: `If an account exists for ${email}, a password reset link has been sent.`,
      });
      return;
    }

    throw new HttpError(400, 'Unsupported auth action.', 'INVALID_ACTION');
  } catch (err) {
    handleApiError(res, err, '/api/auth');
  }
}
