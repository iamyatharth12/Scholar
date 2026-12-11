import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  PAGE_SIZE,
  parseFiltersAndSortFromQuery,
  querySchoolsPage,
} from '../../src/server/schoolsQuery.ts';

type VercelLikeRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
};

function readQueryRecord(req: VercelLikeRequest): Record<string, unknown> {
  if (req.query && Object.keys(req.query).length > 0) {
    return req.query;
  }
  const url = new URL(req.url || '/', 'http://localhost');
  const out: Record<string, unknown> = {};
  url.searchParams.forEach((value, key) => {
    const existing = out[key];
    if (existing === undefined) {
      out[key] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      out[key] = [existing, value];
    }
  });
  return out;
}

function sendJson(res: ServerResponse, status: number, body: unknown, cacheControl?: string) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cacheControl) {
    res.setHeader('Cache-Control', cacheControl);
  }
  res.end(JSON.stringify(body));
}

export default async function handler(req: VercelLikeRequest, res: ServerResponse) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const { filters, sortBy, page, invalidPage } = parseFiltersAndSortFromQuery(
      readQueryRecord(req),
    );

    if (invalidPage) {
      sendJson(res, 400, {
        error: 'Invalid page number. Page must be a positive whole number.',
        code: 'INVALID_PAGE',
      });
      return;
    }

    const result = await querySchoolsPage({
      page,
      pageSize: PAGE_SIZE,
      filters,
      sortBy,
    });

    sendJson(res, 200, result, 'private, max-age=15');
  } catch (err) {
    console.error('GET /api/schools failed:', err);
    sendJson(res, 500, {
      error: 'Could not load schools right now. Please try again.',
      code: 'SCHOOLS_FETCH_FAILED',
    });
  }
}
