import { School, SchoolFilters, SortOption } from '../types/school';
import { buildDiscoverApiSearchParams, buildFilterParams } from '../utils/urlState';

export interface SchoolsPageResponse {
  items: School[];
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
    throw new SchoolsApiError(
      payload?.error || 'Could not load schools right now. Please try again.',
      payload?.code || 'SCHOOLS_FETCH_FAILED',
      res.status,
    );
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
    throw new SchoolsApiError('Could not load saved schools.', 'BATCH_FAILED', res.status);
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
