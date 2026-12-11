import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdmissionClassOption,
  BoardType,
  CityName,
  FacilityKey,
  MediumType,
  School,
  SchoolCardSummary,
  SchoolFilters,
  SchoolTypeTag,
  SortOption,
  StreamType,
  TuitionBracket,
} from '../types/school.ts';
import { DEFAULT_FILTERS, filterSchools } from '../utils/filterSchools.ts';
import {
  getAssamSchoolsCatalog,
  getSchoolFromCatalogById,
  getSchoolsFromCatalogByIds,
} from './schoolsCatalog.ts';

export const PAGE_SIZE = 24;

// Minimal columns selected from Supabase public.schools for Discover cards (never SELECT *)
export const SCHOOL_CARD_COLUMNS = 'id,name,city,location,board,fees,rating';

const LOCAL_CAMPUS_IMAGES: readonly string[] = [
  '/images/campus_don_bosco_1796824770452.jpg',
  '/images/campus_sanskriti_1796824792634.jpg',
  '/images/campus_faculty_guwahati_1796824804160.jpg',
  '/images/campus_maria_guwahati_1796824817665.jpg',
  '/images/campus_royal_global_1796824829273.jpg',
  '/images/campus_dps_guwahati_1796824841881.jpg',
  '/images/campus_south_point_1796824854325.jpg',
  '/images/campus_sarala_birla_1796824869217.jpg',
  '/images/campus_nagaon_1796824898115.jpg',
  '/images/campus_tezpur_1796824912302.jpg',
  '/images/campus_jorhat_1796824926520.jpg',
  '/images/campus_dibrugarh_1796824938025.jpg',
];

function pickCampusImageForRow(id: string, name: string, city: string): string {
  const n = name.toLowerCase();
  if (n.includes('don bosco')) return '/images/campus_don_bosco_1796824770452.jpg';
  if (n.includes('sanskriti')) return '/images/campus_sanskriti_1796824792634.jpg';
  if (n.includes('faculty')) return '/images/campus_faculty_guwahati_1796824804160.jpg';
  if (n.includes('maria')) return '/images/campus_maria_guwahati_1796824817665.jpg';
  if (n.includes('royal global')) return '/images/campus_royal_global_1796824829273.jpg';
  if (n.includes('delhi public') || n.includes('dps')) return '/images/campus_dps_guwahati_1796824841881.jpg';
  if (n.includes('south point')) return '/images/campus_south_point_1796824854325.jpg';
  if (n.includes('sarala birla')) return '/images/campus_sarala_birla_1796824869217.jpg';

  const c = city.toLowerCase();
  if (c.includes('nagaon')) return '/images/campus_nagaon_1796824898115.jpg';
  if (c.includes('tezpur')) return '/images/campus_tezpur_1796824912302.jpg';
  if (c.includes('jorhat')) return '/images/campus_jorhat_1796824926520.jpg';
  if (c.includes('dibrugarh')) return '/images/campus_dibrugarh_1796824938025.jpg';

  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return LOCAL_CAMPUS_IMAGES[hash % LOCAL_CAMPUS_IMAGES.length];
}

function normalizeBoardLabel(raw: unknown): BoardType {
  const val = String(raw ?? '').trim();
  const lower = val.toLowerCase();
  if (lower.includes('icse') || lower.includes('isc')) return 'ICSE / ISC';
  if (lower.includes('seba') || lower.includes('ahsec') || lower.includes('state')) {
    return 'SEBA / AHSEC';
  }
  if (lower === 'ib' || lower.includes('international baccalaureate')) return 'IB';
  return 'CBSE';
}

function expandBoardFilterValues(boards: BoardType[]): string[] {
  const set = new Set<string>();
  for (const board of boards) {
    set.add(board);
    if (board === 'ICSE / ISC') {
      set.add('ICSE');
      set.add('ISC');
      set.add('CISCE');
    } else if (board === 'SEBA / AHSEC') {
      set.add('SEBA');
      set.add('AHSEC');
      set.add('State Board');
    }
  }
  return Array.from(set);
}

function parseTuitionRangeFromFees(feesRaw: unknown): {
  min: number | null;
  max: number | null;
  label: string;
} {
  const str = typeof feesRaw === 'string' ? feesRaw.trim() : '';
  if (!str) {
    return { min: null, max: null, label: 'Fee schedule unpublished' };
  }
  const matches = str.match(/\d[\d,]*/g);
  if (matches && matches.length > 0) {
    const nums = matches
      .map((m) => Number.parseInt(m.replace(/,/g, ''), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length >= 2) {
      return { min: nums[0], max: nums[1], label: `${str} / yr` };
    }
    if (nums.length === 1) {
      return { min: nums[0], max: nums[0], label: `${str} / yr` };
    }
  }
  return { min: null, max: null, label: str };
}

function isInvalidUuidInputError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '22P02' || (error.message ?? '').toLowerCase().includes('invalid input syntax for type uuid');
}

export interface SchoolsQueryInput {
  page: number;
  pageSize?: number;
  filters: SchoolFilters;
  sortBy: SortOption;
}

export interface SchoolsPageResult {
  items: SchoolCardSummary[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  outOfRange: boolean;
  source: 'supabase' | 'catalog';
}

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

let supabaseClient: SupabaseClient | null | undefined;

function getSupabaseClient(): SupabaseClient | null {
  if (supabaseClient !== undefined) return supabaseClient;
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const key = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )?.trim();
  if (!url || !key) {
    supabaseClient = null;
    return null;
  }
  supabaseClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return supabaseClient;
}

function isMissingSchoolsTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

/**
 * Strips PostgREST filter syntax characters so search terms stay strictly data.
 */
function sanitizePostgrestLike(raw: string): string {
  return raw.replace(/[,()*%\\"]/g, ' ').trim().slice(0, 120);
}

function parseListParam(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .flatMap((v) => String(v).split(','))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function parseFiltersAndSortFromQuery(
  query: Record<string, unknown>,
): { filters: SchoolFilters; sortBy: SortOption; page: number; invalidPage: boolean } {
  const rawPage = query.page;
  let page = 1;
  let invalidPage = false;

  if (rawPage !== undefined && rawPage !== '') {
    const str = String(rawPage).trim();
    if (!/^\d+$/.test(str)) {
      invalidPage = true;
      page = 1;
    } else {
      const parsed = Number.parseInt(str, 10);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100000) {
        invalidPage = true;
        page = 1;
      } else {
        page = parsed;
      }
    }
  }

  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : '';
  const cityRaw = typeof query.city === 'string' ? query.city.trim() : '';
  const city = (VALID_CITIES.has(cityRaw) ? cityRaw : '') as CityName | '';
  const locality = typeof query.locality === 'string' ? query.locality.trim().slice(0, 100) : '';

  const boards = parseListParam(query.boards).filter((b) =>
    VALID_BOARDS.has(b),
  ) as BoardType[];

  const classRaw = typeof query.class === 'string' ? query.class.trim() : 'All classes';
  const admissionClass = (
    VALID_CLASSES.has(classRaw) ? classRaw : 'All classes'
  ) as AdmissionClassOption;

  const mediumRaw = typeof query.medium === 'string' ? query.medium.trim() : '';
  const medium = (VALID_MEDIUMS.has(mediumRaw) ? mediumRaw : '') as MediumType | '';

  const streams =
    admissionClass === 'Class 11' || admissionClass === 'Class 12'
      ? (parseListParam(query.streams).filter((s) => VALID_STREAMS.has(s)) as StreamType[])
      : [];

  const tuitionBrackets = parseListParam(query.tuition).filter((t) =>
    VALID_TUITION.has(t),
  ) as TuitionBracket[];

  const includeUnpublishedFees =
    query.unpublished === '0' || query.unpublished === 'false' ? false : true;

  const admissionsOpenOnly = query.open === '1' || query.open === 'true';

  const schoolTypes = parseListParam(query.types).filter((t) =>
    VALID_SCHOOL_TYPES.has(t),
  ) as SchoolTypeTag[];

  const facilities = parseListParam(query.facilities).filter((f) =>
    VALID_FACILITIES.has(f),
  ) as FacilityKey[];

  const sortRaw = typeof query.sort === 'string' ? query.sort.trim() : 'relevance';
  const sortBy = (VALID_SORTS.has(sortRaw) ? sortRaw : 'relevance') as SortOption;

  return {
    filters: {
      ...DEFAULT_FILTERS,
      query: q,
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
    page,
    invalidPage,
  };
}

/**
 * Stable deterministic sort with `school.id` as the guaranteed final tie-breaker
 * so page slices remain completely consistent across pages.
 */
export function sortSchoolsStable(schools: School[], sortBy: SortOption): School[] {
  const copy = [...schools];
  switch (sortBy) {
    case 'name':
      return copy.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    case 'city':
      return copy.sort(
        (a, b) =>
          a.city.localeCompare(b.city) ||
          a.name.localeCompare(b.name) ||
          a.id.localeCompare(b.id),
      );
    case 'tuition-asc':
      return copy.sort((a, b) => {
        const aVal = a.annualTuitionMin ?? Number.MAX_SAFE_INTEGER;
        const bVal = b.annualTuitionMin ?? Number.MAX_SAFE_INTEGER;
        return (
          aVal - bVal ||
          a.relevanceRank - b.relevanceRank ||
          a.id.localeCompare(b.id)
        );
      });
    case 'relevance':
    default:
      return copy.sort(
        (a, b) => a.relevanceRank - b.relevanceRank || a.id.localeCompare(b.id),
      );
  }
}

function sanitizeImageUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/images/') || trimmed.startsWith('/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fall through to safe fallback
  }
  return fallback;
}

export function toSchoolCardSummary(school: School): SchoolCardSummary {
  return {
    id: school.id,
    name: school.name,
    locality: school.locality,
    city: school.city,
    board: school.board,
    classesLabel: school.classesLabel,
    imageUrl: school.imageUrl,
    fallbackImageUrl: school.fallbackImageUrl,
  };
}

function mapSupabaseRowToSchoolCard(row: Record<string, unknown>): SchoolCardSummary {
  const id = String(row.id);
  const name = String(row.name ?? '');
  const city = String(row.city ?? 'Guwahati') as CityName;
  const locality = String(row.locality ?? row.location ?? city);
  const board = normalizeBoardLabel(row.board);
  const defaultImg = pickCampusImageForRow(id, name, city);
  const rawClasses = row.classes_label ?? row.classesLabel;
  const classesLabel = rawClasses ? String(rawClasses) : `${board} · Nursery–Class 12`;
  const imageUrl = sanitizeImageUrl(row.image_url ?? row.imageUrl, defaultImg);
  const fallbackImageUrl = sanitizeImageUrl(
    row.fallback_image_url ?? row.fallbackImageUrl,
    defaultImg,
  );
  return {
    id,
    name,
    locality,
    city,
    board,
    classesLabel,
    imageUrl,
    fallbackImageUrl,
  };
}

function mapSupabaseRowToSchool(row: Record<string, unknown>): School {
  const card = mapSupabaseRowToSchoolCard(row);
  const facilitiesRaw = (row.facilities as Record<string, boolean> | undefined) ?? {};
  const parsedFees = parseTuitionRangeFromFees(row.fees);
  const annualTuitionMin =
    row.annual_tuition_min !== undefined
      ? (row.annual_tuition_min as number | null)
      : row.annualTuitionMin !== undefined
        ? (row.annualTuitionMin as number | null)
        : parsedFees.min;
  const annualTuitionMax =
    row.annual_tuition_max !== undefined
      ? (row.annual_tuition_max as number | null)
      : row.annualTuitionMax !== undefined
        ? (row.annualTuitionMax as number | null)
        : parsedFees.max;
  const tuitionLabel = String(
    row.tuition_label ?? row.tuitionLabel ?? parsedFees.label,
  );

  const admissionsOpenFor = Array.isArray(row.admissions_open_for)
    ? (row.admissions_open_for as School['admissionsOpenFor'])
    : Array.isArray(row.admissionsOpenFor)
      ? (row.admissionsOpenFor as School['admissionsOpenFor'])
      : row.admissions_open === true
        ? (['Nursery', 'Class 1', 'Class 6', 'Class 9', 'Class 11'] as School['admissionsOpenFor'])
        : [];

  const summaryParts = [
    typeof row.summary === 'string' && row.summary.trim() ? row.summary.trim() : null,
    typeof row.admission_notes === 'string' && row.admission_notes.trim()
      ? row.admission_notes.trim()
      : null,
    typeof row.data_notes === 'string' && row.data_notes.trim() ? row.data_notes.trim() : null,
  ].filter(Boolean);
  const summary =
    summaryParts.length > 0
      ? summaryParts.join(' ')
      : `${card.name} is a ${card.board} school located in ${card.locality}, ${card.city}, Assam.`;

  const ratingNum = typeof row.rating === 'number' ? row.rating : null;

  return {
    ...card,
    admissionClasses: (row.admission_classes ??
      row.admissionClasses ??
      ['Nursery', 'Class 1', 'Class 6', 'Class 9', 'Class 11']) as School['admissionClasses'],
    medium: String(row.medium ?? 'English') as MediumType,
    streams: (row.streams ?? ['Science', 'Commerce', 'Arts']) as StreamType[],
    annualTuitionMin,
    annualTuitionMax,
    tuitionLabel,
    admissionsOpenFor,
    schoolTypes: (row.school_types ?? row.schoolTypes ?? ['Co-ed', 'Day school']) as SchoolTypeTag[],
    facilities: {
      bus: Boolean(row.facility_bus ?? facilitiesRaw.bus ?? true),
      sports: Boolean(row.facility_sports ?? facilitiesRaw.sports ?? true),
      scienceLabs: Boolean(row.facility_science_labs ?? facilitiesRaw.scienceLabs ?? true),
      computerLabs: Boolean(row.facility_computer_labs ?? facilitiesRaw.computerLabs ?? true),
      accessibility: Boolean(row.facility_accessibility ?? facilitiesRaw.accessibility ?? false),
    },
    established: Number(row.established ?? 2000),
    studentTeacherRatio: String(
      row.student_teacher_ratio ?? row.studentTeacherRatio ?? '20:1',
    ),
    summary,
    relevanceRank: Number(
      row.relevance_rank ??
        row.relevanceRank ??
        (ratingNum !== null ? Math.round((5 - ratingNum) * 100) : 9999),
    ),
  };
}

function applySupabaseFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  builder: any,
  filters: SchoolFilters,
) {
  let q = builder;

  const search = sanitizePostgrestLike(filters.query);
  if (search) {
    q = q.or(
      `name.ilike.%${search}%,location.ilike.%${search}%,city.ilike.%${search}%,board.ilike.%${search}%`,
    );
  }

  if (filters.city) {
    q = q.ilike('city', filters.city);
  }

  const loc = sanitizePostgrestLike(filters.locality);
  if (loc) {
    q = q.or(`location.ilike.%${loc}%,city.ilike.%${loc}%`);
  }

  if (filters.boards.length > 0) {
    q = q.in('board', expandBoardFilterValues(filters.boards));
  }

  if (filters.admissionsOpenOnly) {
    q = q.eq('admissions_open', true);
  }

  return q;
}

export async function querySchoolsPage(
  input: SchoolsQueryInput,
): Promise<SchoolsPageResult> {
  const pageSize = Math.min(Math.max(1, input.pageSize ?? PAGE_SIZE), PAGE_SIZE);
  const page = Math.max(1, Math.floor(input.page));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const supabase = getSupabaseClient();
  if (supabase) {
    let dbQuery = applySupabaseFilters(
      supabase.from('schools').select(SCHOOL_CARD_COLUMNS, { count: 'exact' }),
      input.filters,
    );

    switch (input.sortBy) {
      case 'name':
        dbQuery = dbQuery
          .order('name', { ascending: true })
          .order('id', { ascending: true });
        break;
      case 'city':
        dbQuery = dbQuery
          .order('city', { ascending: true })
          .order('name', { ascending: true })
          .order('id', { ascending: true });
        break;
      case 'tuition-asc':
        dbQuery = dbQuery
          .order('fees', { ascending: true, nullsFirst: false })
          .order('name', { ascending: true })
          .order('id', { ascending: true });
        break;
      case 'relevance':
      default:
        dbQuery = dbQuery
          .order('rating', { ascending: false, nullsFirst: false })
          .order('name', { ascending: true })
          .order('id', { ascending: true });
        break;
    }

    const { data, count, error } = await dbQuery.range(from, to);
    if (error) {
      if (isMissingSchoolsTableError(error)) {
        console.warn('Supabase schools table not provisioned yet; falling back to catalog.');
      } else {
        throw new Error(`Supabase schools query failed: ${error.message}`);
      }
    } else {
      const totalCount = count ?? 0;
      const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / pageSize);
      const outOfRange = totalCount > 0 && page > totalPages;
      const items = outOfRange
        ? []
        : (data ?? [])
            .slice(0, pageSize)
            .map((row: Record<string, unknown>) => mapSupabaseRowToSchoolCard(row));

      return {
        items,
        totalCount,
        page,
        pageSize,
        totalPages,
        outOfRange,
        source: 'supabase',
      };
    }
  }

  // Server-side 1,000-school catalog fallback: filter -> stable sort (with id tie-breaker) -> 24-row card summary slice
  const catalog = getAssamSchoolsCatalog();
  const filtered = filterSchools(catalog, input.filters);
  const sorted = sortSchoolsStable(filtered, input.sortBy);
  const totalCount = sorted.length;
  const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / pageSize);
  const outOfRange = totalCount > 0 && page > totalPages;
  const items = outOfRange
    ? []
    : sorted.slice(from, from + pageSize).map(toSchoolCardSummary);

  return {
    items,
    totalCount,
    page,
    pageSize,
    totalPages,
    outOfRange,
    source: 'catalog',
  };
}

export async function querySchoolsCount(filters: SchoolFilters): Promise<number> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const dbQuery = applySupabaseFilters(
      supabase.from('schools').select('id', { count: 'exact', head: true }),
      filters,
    );
    const { count, error } = await dbQuery;
    if (error) {
      if (!isMissingSchoolsTableError(error)) {
        throw new Error(`Supabase schools count failed: ${error.message}`);
      }
    } else {
      return count ?? 0;
    }
  }

  return filterSchools(getAssamSchoolsCatalog(), filters).length;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function querySchoolById(id: string): Promise<School | null> {
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return null;
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase
      .from('schools')
      .select('*')
      .eq('id', trimmed)
      .maybeSingle();
    if (error) {
      if (isInvalidUuidInputError(error)) {
        return null;
      }
      if (!isMissingSchoolsTableError(error)) {
        throw new Error(`Supabase school lookup failed: ${error.message}`);
      }
    } else {
      return data ? mapSupabaseRowToSchool(data as Record<string, unknown>) : null;
    }
  }

  return getSchoolFromCatalogById(trimmed);
}

export async function querySchoolsByIds(ids: string[]): Promise<School[]> {
  const cleanIds = Array.from(
    new Set(
      ids
        .map((id) => id.trim())
        .filter((id) => id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id)),
    ),
  ).slice(0, 50);

  if (cleanIds.length === 0) return [];

  const supabase = getSupabaseClient();
  if (supabase) {
    let { data, error } = await supabase
      .from('schools')
      .select('*')
      .in('id', cleanIds);
    if (error && isInvalidUuidInputError(error)) {
      const uuidOnly = cleanIds.filter((id) => UUID_RE.test(id));
      if (uuidOnly.length === 0) return [];
      ({ data, error } = await supabase.from('schools').select('*').in('id', uuidOnly));
    }
    if (error) {
      if (!isMissingSchoolsTableError(error)) {
        throw new Error(`Supabase schools batch lookup failed: ${error.message}`);
      }
    } else {
      const map = new Map(
        (data ?? []).map((row: Record<string, unknown>) => {
          const mapped = mapSupabaseRowToSchool(row);
          return [mapped.id, mapped] as const;
        }),
      );
      return cleanIds.map((id) => map.get(id)).filter((s): s is School => Boolean(s));
    }
  }

  return getSchoolsFromCatalogByIds(cleanIds);
}

export async function querySchoolSummariesByIds(ids: string[]): Promise<SchoolCardSummary[]> {
  const cleanIds = Array.from(
    new Set(
      ids
        .map((id) => id.trim())
        .filter((id) => id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id)),
    ),
  ).slice(0, 50);

  if (cleanIds.length === 0) return [];

  const supabase = getSupabaseClient();
  if (supabase) {
    let { data, error } = await supabase
      .from('schools')
      .select(SCHOOL_CARD_COLUMNS)
      .in('id', cleanIds);
    if (error && isInvalidUuidInputError(error)) {
      const uuidOnly = cleanIds.filter((id) => UUID_RE.test(id));
      if (uuidOnly.length === 0) return [];
      ({ data, error } = await supabase
        .from('schools')
        .select(SCHOOL_CARD_COLUMNS)
        .in('id', uuidOnly));
    }
    if (error) {
      if (!isMissingSchoolsTableError(error)) {
        throw new Error(`Supabase school summary batch lookup failed: ${error.message}`);
      }
    } else {
      const map = new Map(
        (data ?? []).map((row: Record<string, unknown>) => {
          const mapped = mapSupabaseRowToSchoolCard(row);
          return [mapped.id, mapped] as const;
        }),
      );
      return cleanIds
        .map((id) => map.get(id))
        .filter((s): s is SchoolCardSummary => Boolean(s));
    }
  }

  return getSchoolsFromCatalogByIds(cleanIds).map(toSchoolCardSummary);
}
