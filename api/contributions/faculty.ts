import type { ServerResponse } from 'node:http';
import {
  createFacultyEntry,
  deleteFacultyEntry,
  getSchoolFacultyBatch,
  updateFacultyEntry,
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
      const payload = await getSchoolFacultyBatch(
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
      const entry = await createFacultyEntry(
        {
          schoolId: body.schoolId,
          department: body.department,
          fullName: body.fullName,
          roleTitle: body.roleTitle,
          subjects: body.subjects,
          qualifications: body.qualifications,
          sourceUrl: body.sourceUrl,
          lastCheckedAt: body.lastCheckedAt,
          publishImmediately: body.publishImmediately,
        },
        authCtx,
      );
      sendJson(res, 201, { entry });
      return;
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req, 32 * 1024);
      const entry = await updateFacultyEntry(
        {
          facultyId: body.facultyId,
          department: body.department,
          fullName: body.fullName,
          roleTitle: body.roleTitle,
          subjects: body.subjects,
          qualifications: body.qualifications,
          sourceUrl: body.sourceUrl,
          lastCheckedAt: body.lastCheckedAt,
        },
        authCtx,
      );
      sendJson(res, 200, { entry });
      return;
    }

    if (req.method === 'DELETE') {
      const queryFacultyId = readQueryParam(req, 'facultyId');
      const body = queryFacultyId ? {} : await readJsonBody(req, 8 * 1024);
      const facultyId = queryFacultyId || body.facultyId;
      await deleteFacultyEntry(facultyId, authCtx);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
  } catch (err) {
    handleApiError(res, err, '/api/contributions/faculty');
  }
}
