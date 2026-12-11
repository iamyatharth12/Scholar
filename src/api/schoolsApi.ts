import { School, SchoolCardSummary, SchoolFilters, SortOption } from '../types/school';
import { buildDiscoverApiSearchParams, buildFilterParams } from '../utils/urlState';

export interface SchoolsPageResponse {
  items: SchoolCardSummary[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  outOfRange: boolean;
  source: 'supabase' | 'catalog';
}

export class SchoolsApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = 'SCHOOLS_FETCH_FAILED', status = 500) {
    super(message);
    this.name = 'SchoolsApiError';
    this.code = code;
    this.status = status;
  }
}

function extractApiError(
  payload: unknown,
  fallbackMessage: string,
  fallbackCode: string,
): { message: string; code: string } {
  if (!payload || typeof payload !== 'object') {
    return { message: fallbackMessage, code: fallbackCode };
  }
  const obj = payload as Record<string, unknown>;
  const errField = obj.error;

  if (typeof errField === 'string' && errField.trim()) {
    return {
      message: errField,
      code: typeof obj.code === 'string' ? obj.code : fallbackCode,
    };
  }
  if (errField && typeof errField === 'object') {
    const nested = errField as Record<string, unknown>;
    const msg =
      typeof nested.message === 'string' && nested.message.trim()
        ? nested.message
        : fallbackMessage;
    const code =
      typeof nested.code === 'string'
        ? nested.code
        : typeof obj.code === 'string'
          ? obj.code
          : fallbackCode;
    return { message: msg, code };
  }
  if (typeof obj.message === 'string' && obj.message.trim()) {
    return {
      message: obj.message,
      code: typeof obj.code === 'string' ? obj.code : fallbackCode,
    };
  }
  return { message: fallbackMessage, code: fallbackCode };
}

export async function fetchSchoolsPage(
  params: {
    filters: SchoolFilters;
    sortBy: SortOption;
    page: number;
  },
  signal?: AbortSignal,
): Promise<SchoolsPageResponse> {
  const qs = buildDiscoverApiSearchParams(
    params.filters,
    params.sortBy,
    params.page,
  ).toString();

  const res = await fetch(`/api/schools?${qs}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  const payload = await res.json().catch(() => null);

  if (!res.ok) {
    const { message, code } = extractApiError(
      payload,
      'Could not load schools right now. Please try again.',
      'SCHOOLS_FETCH_FAILED',
    );
    throw new SchoolsApiError(message, code, res.status);
  }

  return payload as SchoolsPageResponse;
}

export async function fetchSchoolsCount(
  filters: SchoolFilters,
  signal?: AbortSignal,
): Promise<number> {
  const qs = buildFilterParams(filters).toString();
  const url = qs ? `/api/schools/count?${qs}` : '/api/schools/count';

  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!res.ok) {
    throw new SchoolsApiError('Could not calculate matching count.', 'COUNT_FAILED', res.status);
  }

  const payload = (await res.json()) as { totalCount: number };
  return payload.totalCount;
}

export async function fetchSchoolSummariesByIds(
  ids: string[],
  signal?: AbortSignal,
): Promise<SchoolCardSummary[]> {
  if (ids.length === 0) return [];
  const params = new URLSearchParams();
  params.set('ids', ids.join(','));
  params.set('fields', 'summary');

  const res = await fetch(`/api/schools/batch?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!res.ok) {
    throw new SchoolsApiError('Could not load saved schools.', 'BATCH_FAILED', res.status);
  }

  const payload = (await res.json()) as { items: SchoolCardSummary[] };
  return payload.items ?? [];
}

export async function fetchSchoolsByIds(
  ids: string[],
  signal?: AbortSignal,
): Promise<School[]> {
  if (ids.length === 0) return [];
  const params = new URLSearchParams();
  params.set('ids', ids.join(','));

  const res = await fetch(`/api/schools/batch?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!res.ok) {
    throw new SchoolsApiError('Could not load compared schools.', 'BATCH_FAILED', res.status);
  }

  const payload = (await res.json()) as { items: School[] };
  return payload.items ?? [];
}

export async function fetchSchoolById(
  id: string,
  signal?: AbortSignal,
): Promise<School | null> {
  const res = await fetch(`/api/schools/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    throw new SchoolsApiError('Could not load school profile.', 'SCHOOL_LOOKUP_FAILED', res.status);
  }

  const payload = (await res.json()) as { school: School };
  return payload.school ?? null;
}
