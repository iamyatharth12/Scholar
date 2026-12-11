import type { ServerResponse } from 'node:http';
import { getSchoolContributions } from '../../src/server/contributionsService.ts';
import {
  type ApiRequest,
  handleApiError,
  readQueryParam,
  sendJson,
} from '../../src/server/httpHelpers.ts';
import { verifySupabaseSession } from '../../src/server/supabaseClients.ts';

export default async function handler(req: ApiRequest, res: ServerResponse) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const schoolId = readQueryParam(req, 'schoolId');
    const authCtx = await verifySupabaseSession(req.headers.authorization);
    const payload = await getSchoolContributions(schoolId, authCtx);
    sendJson(res, 200, payload, 'no-store');
  } catch (err) {
    handleApiError(res, err, 'GET /api/contributions/profile');
  }
}
