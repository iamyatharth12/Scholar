import type { ServerResponse } from 'node:http';
import {
  createReview,
  deleteOwnReview,
  editOwnReview,
  getSchoolReviewsBatch,
  reportPublishedReview,
} from '../../src/server/contributionsService.ts';
import {
  type ApiRequest,
  handleApiError,
  readJsonBody,
  readQueryParam,
  sendJson,
} from '../../src/server/httpHelpers.ts';
import { assertSameOriginForMutation } from '../../src/server/sessionCookies.ts';
import { resolveRequestSession } from '../../src/server/supabaseClients.ts';

export default async function handler(req: ApiRequest, res: ServerResponse) {
  try {
    assertSameOriginForMutation(req);
    const authCtx = await resolveRequestSession(req, res);

    if (req.method === 'GET') {
      const payload = await getSchoolReviewsBatch(
        {
          schoolId: readQueryParam(req, 'schoolId'),
          limit: readQueryParam(req, 'limit'),
          offset: readQueryParam(req, 'offset'),
        },
        authCtx,
      );
      sendJson(res, 200, payload, 'no-store');
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req, 32 * 1024);
      if (body.action === 'report') {
        const report = await reportPublishedReview(
          {
            reviewId: body.reviewId,
            reason: body.reason,
            details: body.details,
          },
          authCtx,
        );
        sendJson(res, 201, { report });
        return;
      }

      const review = await createReview(
        {
          schoolId: body.schoolId,
          rating: body.rating,
          body: body.body,
        },
        authCtx,
      );
      sendJson(res, 201, { review });
      return;
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req, 32 * 1024);
      const review = await editOwnReview(
        {
          reviewId: body.reviewId,
          rating: body.rating,
          body: body.body,
        },
        authCtx,
      );
      sendJson(res, 200, { review });
      return;
    }

    if (req.method === 'DELETE') {
      const queryReviewId = readQueryParam(req, 'reviewId');
      const body = queryReviewId ? {} : await readJsonBody(req, 8 * 1024);
      const reviewId = queryReviewId || body.reviewId;
      await deleteOwnReview(reviewId, authCtx);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
  } catch (err) {
    handleApiError(res, err, '/api/contributions/reviews');
  }
}
