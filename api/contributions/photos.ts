import type { ServerResponse } from 'node:http';
import {
  deleteOwnPhoto,
  getSchoolPhotosBatch,
  uploadCampusPhoto,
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

const MAX_PHOTO_JSON_BYTES = 8 * 1024 * 1024; // Holds 5 MB base64 photo + metadata

export default async function handler(req: ApiRequest, res: ServerResponse) {
  try {
    assertSameOriginForMutation(req);
    const authCtx = await resolveRequestSession(req, res);

    if (req.method === 'GET') {
      const payload = await getSchoolPhotosBatch(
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
      const body = await readJsonBody(req, MAX_PHOTO_JSON_BYTES);
      const photo = await uploadCampusPhoto(
        {
          schoolId: body.schoolId,
          caption: body.caption,
          fileBase64: body.fileBase64,
          mimeType: body.mimeType,
          permissionConfirmed: body.permissionConfirmed,
        },
        authCtx,
      );
      sendJson(res, 201, { photo });
      return;
    }

    if (req.method === 'DELETE') {
      const queryPhotoId = readQueryParam(req, 'photoId');
      const body = queryPhotoId ? {} : await readJsonBody(req, 8 * 1024);
      const photoId = queryPhotoId || body.photoId;
      await deleteOwnPhoto(photoId, authCtx);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
  } catch (err) {
    handleApiError(res, err, '/api/contributions/photos');
  }
}
