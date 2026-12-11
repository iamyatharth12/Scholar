import type { ServerResponse } from 'node:http';
import { HttpError } from '../src/server/contributionsService.ts';
import {
  type ApiRequest,
  handleApiError,
  readJsonBody,
  sendJson,
} from '../src/server/httpHelpers.ts';
import {
  appendVaryHeader,
  assertSameOriginForMutation,
  clearSessionCookies,
  getSessionCookies,
  setSessionCookies,
} from '../src/server/sessionCookies.ts';
import {
  createAnonSupabaseClient,
  deriveDisplayName,
  extractBearerToken,
  isSupabaseAuthConfigured,
  resolveRequestSession,
  resolveUserRoles,
  revokeSupabaseSession,
} from '../src/server/supabaseClients.ts';

function validateEmail(raw: unknown): string {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Please enter a valid email address.', 'INVALID_EMAIL');
  }
  return email;
}

function mapProviderAuthError(
  action: 'login' | 'signup' | 'refresh' | 'reset-password',
  error: { message?: string; code?: string; status?: number } | null | undefined,
): { status: number; message: string; code: string } {
  const rawMessage = (error?.message ?? '').toLowerCase();
  const rawCode = (error?.code ?? '').toLowerCase();
  const status = typeof error?.status === 'number' ? error.status : 0;

  if (error) {
    console.error(`[api/auth] ${action} failed:`, {
      status: error.status,
      code: error.code,
      message: error.message,
    });
  }

  if (
    status === 429 ||
    rawCode.includes('rate_limit') ||
    rawMessage.includes('too many requests') ||
    rawMessage.includes('rate limit')
  ) {
    return {
      status: 429,
      message: 'Too many attempts. Please wait a moment and try again.',
      code: 'RATE_LIMITED',
    };
  }

  if (action === 'login') {
    if (
      rawCode.includes('email_not_confirmed') ||
      rawMessage.includes('email not confirmed')
    ) {
      return {
        status: 401,
        message: 'Please confirm your email address before signing in.',
        code: 'EMAIL_NOT_CONFIRMED',
      };
    }
    if (
      rawCode.includes('invalid_credentials') ||
      rawMessage.includes('invalid login credentials') ||
      rawMessage.includes('invalid credentials')
    ) {
      return {
        status: 401,
        message: 'Incorrect email or password. Try again.',
        code: 'INVALID_CREDENTIALS',
      };
    }
    return {
      status: 401,
      message: 'Couldn’t sign you in. Try again.',
      code: 'LOGIN_FAILED',
    };
  }

  if (action === 'signup') {
    if (
      rawCode.includes('user_already_exists') ||
      rawCode.includes('email_exists') ||
      rawMessage.includes('already registered') ||
      rawMessage.includes('already exists')
    ) {
      return {
        status: 409,
        message: 'An account with this email already exists. Try signing in instead.',
        code: 'ACCOUNT_EXISTS',
      };
    }
    if (rawCode.includes('weak_password') || rawMessage.includes('weak password')) {
      return {
        status: 400,
        message: 'Please choose a stronger password.',
        code: 'WEAK_PASSWORD',
      };
    }
    if (rawCode.includes('email_address_invalid') || rawMessage.includes('invalid email')) {
      return {
        status: 400,
        message: 'Please enter a valid email address.',
        code: 'INVALID_EMAIL',
      };
    }
    return {
      status: 400,
      message: 'Couldn’t create your account. Try again.',
      code: 'SIGNUP_FAILED',
    };
  }

  if (action === 'refresh') {
    return {
      status: 401,
      message: 'Your session expired. Please sign in again.',
      code: 'SESSION_EXPIRED',
    };
  }

  return {
    status: 400,
    message: 'Couldn’t send the password reset link. Try again.',
    code: 'RESET_FAILED',
  };
}

export default async function handler(req: ApiRequest, res: ServerResponse) {
  try {
    if (req.method === 'GET') {
      appendVaryHeader(res, 'Cookie');
      const configured = isSupabaseAuthConfigured();
      if (!configured) {
        sendJson(res, 200, { authConfigured: false, user: null }, 'no-store');
        return;
      }
      const session = await resolveRequestSession(req, res);
      sendJson(
        res,
        200,
        {
          authConfigured: true,
          user: session?.user ?? null,
        },
        'no-store',
      );
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
      return;
    }

    assertSameOriginForMutation(req);

    const body = await readJsonBody(req, 16 * 1024);
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    if (action === 'logout') {
      const bearerToken = extractBearerToken(req.headers.authorization);
      const cookies = getSessionCookies(req);
      const accessToken = bearerToken ?? cookies.accessToken;
      await revokeSupabaseSession(accessToken, cookies.refreshToken);
      clearSessionCookies(res, req);
      sendJson(res, 200, { ok: true }, 'no-store');
      return;
    }

    const client = createAnonSupabaseClient();
    if (!client) {
      console.warn(
        '[api/auth] Auth backend is not configured on this server (missing SUPABASE_URL or SUPABASE_ANON_KEY).',
      );
      throw new HttpError(
        503,
        'Sign-in is currently unavailable. Please try again later.',
        'AUTH_UNAVAILABLE',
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
        const mapped = mapProviderAuthError('login', error);
        throw new HttpError(mapped.status, mapped.message, mapped.code);
      }

      setSessionCookies(res, req, {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresIn: data.session.expires_in,
      });

      const roles = await resolveUserRoles(data.user.id, data.session.access_token);
      sendJson(
        res,
        200,
        {
          expiresAt: data.session.expires_at ?? null,
          user: {
            id: data.user.id,
            email: data.user.email ?? email,
            name: deriveDisplayName(data.user),
            isModerator: roles.isModerator,
            staffSchoolIds: roles.staffSchoolIds,
          },
        },
        'no-store',
      );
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
        const mapped = mapProviderAuthError('signup', error);
        throw new HttpError(mapped.status, mapped.message, mapped.code);
      }

      if (!data.session) {
        sendJson(
          res,
          200,
          {
            emailConfirmationRequired: true,
            message:
              'Account created. Check your email inbox to confirm your address before signing in.',
          },
          'no-store',
        );
        return;
      }

      setSessionCookies(res, req, {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresIn: data.session.expires_in,
      });

      const roles = await resolveUserRoles(data.user.id, data.session.access_token);
      sendJson(
        res,
        200,
        {
          emailConfirmationRequired: false,
          expiresAt: data.session.expires_at ?? null,
          user: {
            id: data.user.id,
            email: data.user.email ?? email,
            name: deriveDisplayName(data.user),
            isModerator: roles.isModerator,
            staffSchoolIds: roles.staffSchoolIds,
          },
        },
        'no-store',
      );
      return;
    }

    if (action === 'refresh') {
      const cookies = getSessionCookies(req);
      const refreshToken =
        cookies.refreshToken ??
        (typeof body.refreshToken === 'string' ? body.refreshToken.trim() : '');
      if (!refreshToken) {
        clearSessionCookies(res, req);
        throw new HttpError(
          401,
          'Your session expired. Please sign in again.',
          'SESSION_EXPIRED',
        );
      }

      const { data, error } = await client.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error || !data.session || !data.user) {
        clearSessionCookies(res, req);
        const mapped = mapProviderAuthError('refresh', error);
        throw new HttpError(mapped.status, mapped.message, mapped.code);
      }

      setSessionCookies(res, req, {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresIn: data.session.expires_in,
      });

      const roles = await resolveUserRoles(data.user.id, data.session.access_token);
      sendJson(
        res,
        200,
        {
          expiresAt: data.session.expires_at ?? null,
          user: {
            id: data.user.id,
            email: data.user.email ?? '',
            name: deriveDisplayName(data.user),
            isModerator: roles.isModerator,
            staffSchoolIds: roles.staffSchoolIds,
          },
        },
        'no-store',
      );
      return;
    }

    if (action === 'reset-password') {
      const email = validateEmail(body.email);
      const { error } = await client.auth.resetPasswordForEmail(email);
      if (error) {
        const mapped = mapProviderAuthError('reset-password', error);
        throw new HttpError(mapped.status, mapped.message, mapped.code);
      }
      sendJson(
        res,
        200,
        {
          ok: true,
          message: `If an account exists for ${email}, a password reset link has been sent.`,
        },
        'no-store',
      );
      return;
    }

    throw new HttpError(400, 'Couldn’t process that request. Try again.', 'INVALID_ACTION');
  } catch (err) {
    handleApiError(res, err, '/api/auth');
  }
}
