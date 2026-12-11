import type { IncomingMessage, ServerResponse } from 'node:http';
import { querySchoolById } from '../../src/server/schoolsQuery.ts';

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
    const queryId = req.query?.id;
    let id =
      typeof queryId === 'string'
        ? queryId
        : Array.isArray(queryId)
          ? queryId[0] ?? ''
          : '';

    if (!id) {
      const url = new URL(req.url || '/', 'http://localhost');
      const segments = url.pathname.split('/').filter(Boolean);
      try {
        id = decodeURIComponent(segments[segments.length - 1] ?? '');
      } catch {
        sendJson(res, 404, { error: 'School not found.', code: 'NOT_FOUND' });
        return;
      }
    }

    const school = await querySchoolById(id);
    if (!school) {
      sendJson(res, 404, { error: 'School not found.', code: 'NOT_FOUND' });
      return;
    }

    sendJson(res, 200, { school });
  } catch (err) {
    console.error('GET /api/schools/:id failed:', err);
    sendJson(res, 500, {
      error: 'Could not load school profile.',
      code: 'SCHOOL_LOOKUP_FAILED',
    });
  }
}
