import type { ServerResponse } from 'node:http';
import { HttpError } from './contributionsService.ts';
import type { ApiRequest } from './httpHelpers.ts';

export const ACCESS_TOKEN_COOKIE = 'scholr_access_token';
export const REFRESH_TOKEN_COOKIE = 'scholr_refresh_token';

const DEFAULT_ACCESS_MAX_AGE_SECONDS = 60 * 60; // 1 hour
const MIN_ACCESS_MAX_AGE_SECONDS = 60;
const MAX_ACCESS_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function firstHeaderValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return (value[0] ?? '').trim();
  }
  return typeof value === 'string' ? value.trim() : '';
}

export function isSecureRequest(req: ApiRequest): boolean {
  const forwardedProto = firstHeaderValue(req.headers['x-forwarded-proto']);
  if (forwardedProto) {
    const primaryProto = forwardedProto.split(',')[0]?.trim().toLowerCase();
    if (primaryProto === 'https') {
      return true;
    }
    if (primaryProto === 'http') {
      return false;
    }
  }

  const socket = req.socket as { encrypted?: boolean } | undefined;
  if (socket?.encrypted) {
    return true;
  }

  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

export function parseCookies(
  cookieHeader: string | string[] | undefined,
): Record<string, string> {
  const raw = Array.isArray(cookieHeader)
    ? cookieHeader.join('; ')
    : typeof cookieHeader === 'string'
      ? cookieHeader
      : '';
  if (!raw.trim()) return {};

  const parsed: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    const rawVal = part.slice(idx + 1).trim();
    try {
      parsed[key] = decodeURIComponent(rawVal);
    } catch {
      parsed[key] = rawVal;
    }
  }
  return parsed;
}

export function getSessionCookies(req: ApiRequest): {
  accessToken: string | null;
  refreshToken: string | null;
} {
  const cookies = parseCookies(req.headers.cookie);
  const accessToken = cookies[ACCESS_TOKEN_COOKIE]?.trim() || null;
  const refreshToken = cookies[REFRESH_TOKEN_COOKIE]?.trim() || null;
  return {
    accessToken: accessToken && accessToken.length >= 20 ? accessToken : null,
    refreshToken: refreshToken && refreshToken.length >= 6 ? refreshToken : null,
  };
}

export function appendVaryHeader(res: ServerResponse, field: string): void {
  const existing = res.getHeader('Vary');
  const existingList = Array.isArray(existing)
    ? existing.flatMap((v) => String(v).split(','))
    : typeof existing === 'string'
      ? existing.split(',')
      : [];
  const normalized = existingList.map((v) => v.trim()).filter(Boolean);
  if (!normalized.some((v) => v.toLowerCase() === field.toLowerCase())) {
    normalized.push(field);
  }
  res.setHeader('Vary', normalized.join(', '));
}

function appendSetCookie(res: ServerResponse, cookieValue: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookieValue]);
    return;
  }
  if (typeof existing === 'string' && existing) {
    res.setHeader('Set-Cookie', [existing, cookieValue]);
    return;
  }
  res.setHeader('Set-Cookie', [cookieValue]);
}

function formatCookie(
  name: string,
  value: string,
  options: { maxAge: number; secure: boolean; expiresEpoch?: boolean },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${options.maxAge}`,
  ];
  if (options.expiresEpoch) {
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function setSessionCookies(
  res: ServerResponse,
  req: ApiRequest,
  session: {
    accessToken: string;
    refreshToken?: string | null;
    expiresIn?: number | null;
  },
): void {
  const secure = isSecureRequest(req);
  const rawExpiresIn =
    typeof session.expiresIn === 'number' && Number.isFinite(session.expiresIn)
      ? Math.floor(session.expiresIn)
      : DEFAULT_ACCESS_MAX_AGE_SECONDS;
  const accessMaxAge = Math.min(
    MAX_ACCESS_MAX_AGE_SECONDS,
    Math.max(MIN_ACCESS_MAX_AGE_SECONDS, rawExpiresIn),
  );

  appendSetCookie(
    res,
    formatCookie(ACCESS_TOKEN_COOKIE, session.accessToken, {
      maxAge: accessMaxAge,
      secure,
    }),
  );

  if (session.refreshToken && session.refreshToken.trim()) {
    appendSetCookie(
      res,
      formatCookie(REFRESH_TOKEN_COOKIE, session.refreshToken.trim(), {
        maxAge: REFRESH_MAX_AGE_SECONDS,
        secure,
      }),
    );
  }

  appendVaryHeader(res, 'Cookie');
}

export function clearSessionCookies(res: ServerResponse, req: ApiRequest): void {
  const secure = isSecureRequest(req);
  appendSetCookie(
    res,
    formatCookie(ACCESS_TOKEN_COOKIE, '', {
      maxAge: 0,
      secure,
      expiresEpoch: true,
    }),
  );
  appendSetCookie(
    res,
    formatCookie(REFRESH_TOKEN_COOKIE, '', {
      maxAge: 0,
      secure,
      expiresEpoch: true,
    }),
  );
  appendVaryHeader(res, 'Cookie');
}

function getExpectedHost(req: ApiRequest): string | null {
  const forwardedHost = firstHeaderValue(req.headers['x-forwarded-host']);
  if (forwardedHost) {
    const primary = forwardedHost.split(',')[0]?.trim().toLowerCase();
    if (primary) return primary;
  }
  const host = firstHeaderValue(req.headers.host).toLowerCase();
  return host || null;
}

export function assertSameOriginForMutation(req: ApiRequest): void {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return;
  }

  const secFetchSite = firstHeaderValue(req.headers['sec-fetch-site']).toLowerCase();
  if (secFetchSite === 'cross-site') {
    throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
  }

  const expectedHost = getExpectedHost(req);
  const originHeader = firstHeaderValue(req.headers.origin);
  if (originHeader) {
    if (!expectedHost || originHeader === 'null') {
      throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
    }
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(originHeader);
    } catch {
      throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
    }
    if (parsedOrigin.host.toLowerCase() !== expectedHost) {
      throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
    }
    return;
  }

  const refererHeader = firstHeaderValue(req.headers.referer);
  if (refererHeader) {
    if (!expectedHost) {
      throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
    }
    let parsedReferer: URL;
    try {
      parsedReferer = new URL(refererHeader);
    } catch {
      throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
    }
    if (parsedReferer.host.toLowerCase() !== expectedHost) {
      throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
    }
    return;
  }

  // If a cookie-authenticated mutation arrives without Origin or Referer,
  // require either same-origin Fetch Metadata or our explicit custom header.
  const hasCookie = Boolean(firstHeaderValue(req.headers.cookie));
  const requestedWith = firstHeaderValue(req.headers['x-requested-with']);
  if (
    hasCookie &&
    secFetchSite !== 'same-origin' &&
    requestedWith !== 'Scholar-Web'
  ) {
    throw new HttpError(403, 'Cross-site request blocked.', 'CSRF_BLOCKED');
  }
}
