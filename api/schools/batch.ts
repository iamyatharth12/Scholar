import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  querySchoolsByIds,
  querySchoolSummariesByIds,
} from '../../src/server/schoolsQuery.ts';

type VercelLikeRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
};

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
    const url = new URL(req.url || '/', 'http://localhost');
    const rawIds = req.query?.ids ?? url.searchParams.getAll('ids');
    const rawFields = req.query?.fields ?? url.searchParams.get('fields') ?? '';
    const fields = Array.isArray(rawFields) ? rawFields[0] : rawFields;
    const ids =
      typeof rawIds === 'string'
        ? rawIds
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : Array.isArray(rawIds)
          ? rawIds
              .flatMap((v) => String(v).split(','))
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

    const items =
      fields === 'summary'
        ? await querySchoolSummariesByIds(ids)
        : await querySchoolsByIds(ids);
    sendJson(res, 200, { items });
  } catch (err) {
    console.error('GET /api/schools/batch failed:', err);
    sendJson(res, 500, {
      error: 'Could not load requested schools.',
      code: 'BATCH_FAILED',
    });
  }
}
