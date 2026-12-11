import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './contributionsService.ts';

export type ApiRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  cacheControl = 'no-store',
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(JSON.stringify(body));
}

export function readQueryParam(req: ApiRequest, key: string): string {
  const fromQuery = req.query?.[key];
  if (typeof fromQuery === 'string') return fromQuery.trim();
  if (Array.isArray(fromQuery) && fromQuery.length > 0) {
    return String(fromQuery[0] ?? '').trim();
  }
  const url = new URL(req.url || '/', 'http://localhost');
  return (url.searchParams.get(key) ?? '').trim();
}

export async function readJsonBody(
  req: ApiRequest,
  maxBytes = 64 * 1024,
): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      throw new HttpError(400, 'Invalid JSON request body.', 'INVALID_JSON');
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        reject(new HttpError(413, 'Request payload is too large.', 'PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new HttpError(400, 'Expected a JSON object body.', 'INVALID_JSON'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new HttpError(400, 'Invalid JSON request body.', 'INVALID_JSON'));
      }
    });

    req.on('error', () => {
      reject(new HttpError(400, 'Could not read request body.', 'BODY_READ_ERROR'));
    });
  });
}

export function handleApiError(res: ServerResponse, err: unknown, label: string): void {
  if (err instanceof HttpError) {
    sendJson(res, err.status, { error: err.message, code: err.code });
    return;
  }
  console.error(`${label} failed:`, err);
  sendJson(res, 500, {
    error: 'Something went wrong while processing your request. Please try again.',
    code: 'INTERNAL_ERROR',
  });
}
