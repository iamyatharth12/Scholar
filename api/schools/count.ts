import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  parseFiltersAndSortFromQuery,
  querySchoolsCount,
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

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export default async function handler(req: VercelLikeRequest, res: ServerResponse) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const { filters } = parseFiltersAndSortFromQuery(readQueryRecord(req));
    const totalCount = await querySchoolsCount(filters);
    sendJson(res, 200, { totalCount });
  } catch (err) {
    console.error('GET /api/schools/count failed:', err);
    sendJson(res, 500, {
      error: 'Could not calculate matching school count.',
      code: 'COUNT_FAILED',
    });
  }
}
