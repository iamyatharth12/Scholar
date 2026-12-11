import type { ServerResponse } from 'node:http';
import {
  executeModerationAction,
  getModerationQueue,
  type ModerationActionInput,
} from '../src/server/contributionsService.ts';
import {
  type ApiRequest,
  handleApiError,
  readJsonBody,
  sendJson,
} from '../src/server/httpHelpers.ts';
import { verifySupabaseSession } from '../src/server/supabaseClients.ts';

export default async function handler(req: ApiRequest, res: ServerResponse) {
  try {
    const authCtx = await verifySupabaseSession(req.headers.authorization);

    if (req.method === 'GET') {
      const queue = await getModerationQueue(authCtx);
      sendJson(res, 200, queue, 'no-store');
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req, 16 * 1024);
      const result = await executeModerationAction(
        {
          targetType: body.targetType as ModerationActionInput['targetType'],
          targetId: String(body.targetId ?? ''),
          decision: body.decision as ModerationActionInput['decision'],
          note: typeof body.note === 'string' ? body.note : undefined,
        },
        authCtx,
      );
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
  } catch (err) {
    handleApiError(res, err, '/api/moderation');
  }
}
