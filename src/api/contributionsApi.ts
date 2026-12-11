import type {
  FacultyBatchPayload,
  FacultyEntry,
  ModerationQueuePayload,
  PhotosBatchPayload,
  ReviewReportReason,
  ReviewsBatchPayload,
  SchoolContributionsPayload,
  SchoolPhoto,
  SchoolReview,
  SchoolReviewReport,
} from '../types/contributions';
import { getAccessToken } from './authApi';

export class ContributionsApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'ContributionsApiError';
    this.status = status;
    this.code = code;
  }
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getAccessToken();
  return {
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

function extractError(payload: unknown, fallback: string): { message: string; code: string } {
  if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>;
    if (typeof rec.error === 'string' && rec.error.trim()) {
      return {
        message: rec.error.trim(),
        code: typeof rec.code === 'string' ? rec.code : 'API_ERROR',
      };
    }
  }
  return { message: fallback, code: 'API_ERROR' };
}

async function requestJson<T>(
  url: string,
  options: RequestInit & { fallbackError: string },
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: buildAuthHeaders(options.headers as Record<string, string> | undefined),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = extractError(payload, options.fallbackError);
    throw new ContributionsApiError(parsed.message, res.status, parsed.code);
  }
  return payload as T;
}

export async function fetchSchoolContributions(
  schoolId: string,
  signal?: AbortSignal,
): Promise<SchoolContributionsPayload> {
  return requestJson<SchoolContributionsPayload>(
    `/api/contributions/profile?schoolId=${encodeURIComponent(schoolId)}`,
    {
      method: 'GET',
      signal,
      fallbackError: 'Could not load school reviews, photos, and faculty.',
    },
  );
}

export async function fetchSchoolReviewsBatch(
  schoolId: string,
  offset = 0,
  limit = 6,
  signal?: AbortSignal,
): Promise<ReviewsBatchPayload> {
  const params = new URLSearchParams({
    schoolId,
    limit: String(limit),
    offset: String(offset),
  });
  return requestJson<ReviewsBatchPayload>(
    `/api/contributions/reviews?${params.toString()}`,
    {
      method: 'GET',
      signal,
      fallbackError: 'Could not load school reviews.',
    },
  );
}

export async function fetchSchoolPhotosBatch(
  schoolId: string,
  offset = 0,
  limit = 6,
  signal?: AbortSignal,
): Promise<PhotosBatchPayload> {
  const params = new URLSearchParams({
    schoolId,
    limit: String(limit),
    offset: String(offset),
  });
  return requestJson<PhotosBatchPayload>(
    `/api/contributions/photos?${params.toString()}`,
    {
      method: 'GET',
      signal,
      fallbackError: 'Could not load campus photos.',
    },
  );
}

export async function fetchSchoolFacultyBatch(
  schoolId: string,
  offset = 0,
  limit = 10,
  signal?: AbortSignal,
): Promise<FacultyBatchPayload> {
  const params = new URLSearchParams({
    schoolId,
    limit: String(limit),
    offset: String(offset),
  });
  return requestJson<FacultyBatchPayload>(
    `/api/contributions/faculty?${params.toString()}`,
    {
      method: 'GET',
      signal,
      fallbackError: 'Could not load faculty directory.',
    },
  );
}

export async function submitSchoolReview(input: {
  schoolId: string;
  rating: number;
  body: string;
}): Promise<SchoolReview> {
  const data = await requestJson<{ review: SchoolReview }>(
    '/api/contributions/reviews',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      fallbackError: 'Could not submit your review.',
    },
  );
  return data.review;
}

export async function updateSchoolReview(input: {
  reviewId: string;
  rating: number;
  body: string;
}): Promise<SchoolReview> {
  const data = await requestJson<{ review: SchoolReview }>(
    '/api/contributions/reviews',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      fallbackError: 'Could not update your review.',
    },
  );
  return data.review;
}

export async function deleteSchoolReview(reviewId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(
    `/api/contributions/reviews?reviewId=${encodeURIComponent(reviewId)}`,
    {
      method: 'DELETE',
      fallbackError: 'Could not delete your review.',
    },
  );
}

export async function reportSchoolReview(input: {
  reviewId: string;
  reason: ReviewReportReason;
  details?: string;
}): Promise<SchoolReviewReport> {
  const data = await requestJson<{ report: SchoolReviewReport }>(
    '/api/contributions/reviews',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'report', ...input }),
      fallbackError: 'Could not submit your report.',
    },
  );
  return data.report;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadSchoolPhoto(input: {
  schoolId: string;
  file: File;
  caption?: string;
  permissionConfirmed: boolean;
  onProgress?: (percent: number) => void;
}): Promise<SchoolPhoto> {
  input.onProgress?.(5);
  const fileBase64 = await readFileAsBase64(input.file);
  input.onProgress?.(18);

  const payloadString = JSON.stringify({
    schoolId: input.schoolId,
    caption: input.caption?.trim() || undefined,
    fileBase64,
    mimeType: input.file.type,
    permissionConfirmed: input.permissionConfirmed,
  });

  return new Promise<SchoolPhoto>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/contributions/photos');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Accept', 'application/json');
    const token = getAccessToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(92, Math.round(18 + (event.loaded / event.total) * 74));
        input.onProgress?.(pct);
      }
    };

    xhr.onerror = () => {
      reject(
        new ContributionsApiError(
          'Network error while uploading photo. Please try again.',
          0,
          'NETWORK_ERROR',
        ),
      );
    };

    xhr.onload = () => {
      let parsedBody: unknown = null;
      try {
        parsedBody = JSON.parse(xhr.responseText || '{}');
      } catch {
        parsedBody = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        input.onProgress?.(100);
        const photo = (parsedBody as { photo?: SchoolPhoto } | null)?.photo;
        if (!photo) {
          reject(
            new ContributionsApiError('Unexpected response from photo upload.', 500, 'INVALID_RESPONSE'),
          );
          return;
        }
        resolve(photo);
        return;
      }

      const parsedErr = extractError(parsedBody, 'Could not upload campus photo.');
      reject(new ContributionsApiError(parsedErr.message, xhr.status, parsedErr.code));
    };

    xhr.send(payloadString);
  });
}

export async function deleteSchoolPhoto(photoId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(
    `/api/contributions/photos?photoId=${encodeURIComponent(photoId)}`,
    {
      method: 'DELETE',
      fallbackError: 'Could not remove photo.',
    },
  );
}

export async function createFacultySubmission(input: {
  schoolId: string;
  department: string;
  fullName: string;
  roleTitle: string;
  subjects: string[];
  qualifications: string[];
  sourceUrl: string;
  lastCheckedAt: string;
  publishImmediately?: boolean;
}): Promise<FacultyEntry> {
  const data = await requestJson<{ entry: FacultyEntry }>(
    '/api/contributions/faculty',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      fallbackError: 'Could not save faculty entry.',
    },
  );
  return data.entry;
}

export async function updateFacultySubmission(input: {
  facultyId: string;
  department: string;
  fullName: string;
  roleTitle: string;
  subjects: string[];
  qualifications: string[];
  sourceUrl: string;
  lastCheckedAt: string;
}): Promise<FacultyEntry> {
  const data = await requestJson<{ entry: FacultyEntry }>(
    '/api/contributions/faculty',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      fallbackError: 'Could not update faculty entry.',
    },
  );
  return data.entry;
}

export async function deleteFacultySubmission(facultyId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(
    `/api/contributions/faculty?facultyId=${encodeURIComponent(facultyId)}`,
    {
      method: 'DELETE',
      fallbackError: 'Could not remove faculty entry.',
    },
  );
}

export async function fetchModerationQueue(
  signal?: AbortSignal,
): Promise<ModerationQueuePayload> {
  return requestJson<ModerationQueuePayload>('/api/moderation', {
    method: 'GET',
    signal,
    fallbackError: 'Could not load moderation queue.',
  });
}

export async function submitModerationDecision(input: {
  targetType: 'review' | 'report' | 'photo' | 'faculty';
  targetId: string;
  decision: 'approve' | 'reject' | 'dismiss' | 'remove_review';
  note?: string;
}): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/moderation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    fallbackError: 'Could not apply moderation decision.',
  });
}
