import {
  AdmissionClassOption,
  AppTab,
  BoardType,
  CityName,
  FacilityKey,
  MediumType,
  SchoolFilters,
  SchoolTypeTag,
  SortOption,
  StreamType,
  TuitionBracket,
} from '../types/school';
import { DEFAULT_FILTERS } from './filterSchools';

export interface AppUrlState {
  tab: AppTab;
  page: number;
  invalidPage: boolean;
  rawPage: string | null;
  schoolId: string | null;
  filters: SchoolFilters;
  sortBy: SortOption;
}

const VALID_TABS: Set<string> = new Set(['discover', 'compare', 'saved']);
const VALID_CITIES: Set<string> = new Set([
  'Guwahati',
  'Nagaon',
  'Tezpur',
  'Jorhat',
  'Dibrugarh',
]);
const VALID_BOARDS: Set<string> = new Set(['CBSE', 'SEBA / AHSEC', 'ICSE / ISC', 'IB']);
const VALID_CLASSES: Set<string> = new Set([
  'All classes',
  'Nursery',
  'Class 1',
  'Class 6',
  'Class 9',
  'Class 11',
  'Class 12',
]);
const VALID_MEDIUMS: Set<string> = new Set(['English', 'Assamese', 'Hindi', 'Bilingual']);
const VALID_STREAMS: Set<string> = new Set(['Science', 'Commerce', 'Arts']);
const VALID_TUITION: Set<string> = new Set([
  'Under ₹50,000',
  '₹50,000 – ₹1,00,000',
  '₹1,00,000 – ₹2,00,000',
  'Above ₹2,00,000',
]);
const VALID_SCHOOL_TYPES: Set<string> = new Set([
  'Co-ed',
  'Boys',
  'Girls',
  'Day school',
  'Boarding',
]);
const VALID_FACILITIES: Set<string> = new Set([
  'bus',
  'sports',
  'scienceLabs',
  'computerLabs',
  'accessibility',
]);
const VALID_SORTS: Set<string> = new Set(['relevance', 'name', 'city', 'tuition-asc']);

const SCHOOL_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function parseCommaList(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseAppUrlState(search: string): AppUrlState {
  const params = new URLSearchParams(search);

  const tabRaw = params.get('tab')?.trim() ?? 'discover';
  const tab = (VALID_TABS.has(tabRaw) ? tabRaw : 'discover') as AppTab;

  const rawPageParam = params.get('page');
  let page = 1;
  let invalidPage = false;
  let rawPage: string | null = null;

  if (rawPageParam !== null && rawPageParam.trim() !== '') {
    const trimmed = rawPageParam.trim();
    rawPage = trimmed;
    if (!/^\d+$/.test(trimmed)) {
      invalidPage = true;
    } else {
      const parsed = Number.parseInt(trimmed, 10);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100000) {
        invalidPage = true;
      } else {
        page = parsed;
      }
    }
  }

  const schoolRaw = params.get('school')?.trim() ?? '';
  const schoolId = SCHOOL_ID_PATTERN.test(schoolRaw) ? schoolRaw : null;

  const query = (params.get('q') ?? '').trim().slice(0, 120);
  const cityRaw = (params.get('city') ?? '').trim();
  const city = (VALID_CITIES.has(cityRaw) ? cityRaw : '') as CityName | '';
  const locality = (params.get('locality') ?? '').trim().slice(0, 100);

  const boards = parseCommaList(params.get('boards')).filter((b) =>
    VALID_BOARDS.has(b),
  ) as BoardType[];

  const classRaw = (params.get('class') ?? 'All classes').trim();
  const admissionClass = (
    VALID_CLASSES.has(classRaw) ? classRaw : 'All classes'
  ) as AdmissionClassOption;

  const mediumRaw = (params.get('medium') ?? '').trim();
  const medium = (VALID_MEDIUMS.has(mediumRaw) ? mediumRaw : '') as MediumType | '';

  const streams =
    admissionClass === 'Class 11' || admissionClass === 'Class 12'
      ? (parseCommaList(params.get('streams')).filter((s) =>
          VALID_STREAMS.has(s),
        ) as StreamType[])
      : [];

  const tuitionBrackets = parseCommaList(params.get('tuition')).filter((t) =>
    VALID_TUITION.has(t),
  ) as TuitionBracket[];

  const unpublishedParam = params.get('unpublished');
  const includeUnpublishedFees =
    unpublishedParam === '0' || unpublishedParam === 'false' ? false : true;

  const openParam = params.get('open');
  const admissionsOpenOnly = openParam === '1' || openParam === 'true';

  const schoolTypes = parseCommaList(params.get('types')).filter((t) =>
    VALID_SCHOOL_TYPES.has(t),
  ) as SchoolTypeTag[];

  const facilities = parseCommaList(params.get('facilities')).filter((f) =>
    VALID_FACILITIES.has(f),
  ) as FacilityKey[];

  const sortRaw = (params.get('sort') ?? 'relevance').trim();
  const sortBy = (VALID_SORTS.has(sortRaw) ? sortRaw : 'relevance') as SortOption;

  return {
    tab,
    page,
    invalidPage,
    rawPage,
    schoolId,
    filters: {
      ...DEFAULT_FILTERS,
      query,
      city,
      locality,
      boards,
      admissionClass,
      medium,
      streams,
      tuitionBrackets,
      includeUnpublishedFees,
      admissionsOpenOnly,
      schoolTypes,
      facilities,
    },
    sortBy,
  };
}

export function buildFilterParams(
  filters: SchoolFilters,
  params: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
  const q = filters.query.trim();
  if (q) params.set('q', q);
  if (filters.city) params.set('city', filters.city);
  const locality = filters.locality.trim();
  if (locality) params.set('locality', locality);
  if (filters.boards.length > 0) params.set('boards', filters.boards.join(','));
  if (filters.admissionClass !== 'All classes') {
    params.set('class', filters.admissionClass);
  }
  if (filters.medium) params.set('medium', filters.medium);
  if (
    (filters.admissionClass === 'Class 11' || filters.admissionClass === 'Class 12') &&
    filters.streams.length > 0
  ) {
    params.set('streams', filters.streams.join(','));
  }
  if (filters.tuitionBrackets.length > 0) {
    params.set('tuition', filters.tuitionBrackets.join(','));
  }
  if (!filters.includeUnpublishedFees) {
    params.set('unpublished', '0');
  }
  if (filters.admissionsOpenOnly) {
    params.set('open', '1');
  }
  if (filters.schoolTypes.length > 0) {
    params.set('types', filters.schoolTypes.join(','));
  }
  if (filters.facilities.length > 0) {
    params.set('facilities', filters.facilities.join(','));
  }
  return params;
}

export function buildDiscoverApiSearchParams(
  filters: SchoolFilters,
  sortBy: SortOption,
  page: number,
): URLSearchParams {
  const params = buildFilterParams(filters);
  if (sortBy !== 'relevance') params.set('sort', sortBy);
  params.set('page', String(page));
  return params;
}

export function getDiscoverQueryKey(
  filters: SchoolFilters,
  sortBy: SortOption,
  page: number,
  invalidPage = false,
  rawPage: string | null = null,
): string {
  if (invalidPage) {
    return `invalid:${rawPage ?? ''}`;
  }
  return buildDiscoverApiSearchParams(filters, sortBy, page).toString();
}

export function serializeAppUrlState(state: AppUrlState): string {
  const params = new URLSearchParams();

  if (state.tab !== 'discover') {
    params.set('tab', state.tab);
  }

  buildFilterParams(state.filters, params);

  if (state.sortBy !== 'relevance') {
    params.set('sort', state.sortBy);
  }

  if (state.invalidPage && state.rawPage) {
    params.set('page', state.rawPage);
  } else if (state.page > 1) {
    params.set('page', String(state.page));
  }

  if (state.schoolId) {
    params.set('school', state.schoolId);
  }

  const qs = params.toString();
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  return qs ? `${pathname}?${qs}` : pathname;
}
