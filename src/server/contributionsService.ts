import crypto from 'node:crypto';
import type {
  FacultyBatchPayload,
  FacultyDepartmentGroup,
  FacultyEntry,
  ModerationQueuePayload,
  ModerationStatus,
  PhotosBatchPayload,
  ReviewReportReason,
  ReviewReportStatus,
  ReviewsBatchPayload,
  SchoolContributionsPayload,
  SchoolPhoto,
  SchoolRatingSummary,
  SchoolReview,
  SchoolReviewReport,
} from '../types/contributions.ts';
import {
  decodeBase64Image,
  ImageValidationError,
  type SupportedImageMime,
  validateAndStripImageMetadata,
} from './imageSanitizer.ts';
import {
  type AuthenticatedContext,
  createAnonSupabaseClient,
  createServiceSupabaseClient,
  createUserSupabaseClient,
  getSupabaseUrl,
  isSupabaseAuthConfigured,
} from './supabaseClients.ts';

export const PENDING_PHOTOS_BUCKET = 'school-photos-pending';
export const PUBLIC_PHOTOS_BUCKET = 'school-photos-public';

export class HttpError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

const SCHOOL_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_REASONS = new Set<ReviewReportReason>([
  'spam',
  'harassment',
  'inaccurate',
  'privacy',
  'other',
]);

export function validateSchoolId(raw: unknown): string {
  const id = typeof raw === 'string' ? raw.trim() : '';
  if (!SCHOOL_ID_REGEX.test(id)) {
    throw new HttpError(400, 'Invalid school identifier.', 'INVALID_SCHOOL_ID');
  }
  return id;
}

export function validateRecordId(raw: unknown, label = 'record'): string {
  const id = typeof raw === 'string' ? raw.trim() : '';
  if (!id || (!UUID_REGEX.test(id) && !/^[a-zA-Z0-9_-]{4,64}$/.test(id))) {
    throw new HttpError(400, `Invalid ${label} ID.`, 'INVALID_ID');
  }
  return id;
}

export function validateSafeSourceUrl(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!str || str.length > 500) {
    throw new HttpError(
      400,
      'A valid official school source URL (http or https) is required.',
      'INVALID_SOURCE_URL',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(str);
  } catch {
    throw new HttpError(
      400,
      'Source link must be a valid URL starting with https:// or http://.',
      'INVALID_SOURCE_URL',
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new HttpError(
      400,
      'Source link must use https:// or http://.',
      'INVALID_SOURCE_URL',
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new HttpError(
      400,
      'Source link must point to a public official webpage.',
      'INVALID_SOURCE_URL',
    );
  }
  return parsed.toString();
}

export function validateDateString(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!DATE_REGEX.test(str)) {
    throw new HttpError(
      400,
      'Last-checked date must be in YYYY-MM-DD format.',
      'INVALID_DATE',
    );
  }
  const parsed = new Date(`${str}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== str) {
    throw new HttpError(400, 'Last-checked date is not a valid calendar date.', 'INVALID_DATE');
  }
  return str;
}

function sanitizeStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const trimmed = String(item ?? '').trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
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

function requireAuth(authCtx: AuthenticatedContext | null): AuthenticatedContext {
  if (!authCtx) {
    throw new HttpError(
      401,
      'Please sign in with a verified account to perform this action.',
      'UNAUTHENTICATED',
    );
  }
  return authCtx;
}

function requireModerator(authCtx: AuthenticatedContext | null): AuthenticatedContext {
  const ctx = requireAuth(authCtx);
  if (!ctx.user.isModerator) {
    throw new HttpError(
      403,
      'Moderator permissions are required for this action.',
      'FORBIDDEN',
    );
  }
  return ctx;
}

export function groupFacultyByDepartment(entries: FacultyEntry[]): FacultyDepartmentGroup[] {
  const map = new Map<string, FacultyEntry[]>();
  for (const entry of entries) {
    const dept = entry.department.trim() || 'General';
    const existing = map.get(dept);
    if (existing) {
      existing.push(entry);
    } else {
      map.set(dept, [entry]);
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([department, list]) => ({
      department,
      entries: list.sort((a, b) => a.fullName.localeCompare(b.fullName)),
    }));
}

export function computeRatingSummary(reviews: SchoolReview[]): SchoolRatingSummary {
  const approved = reviews.filter((r) => r.status === 'approved');
  if (approved.length === 0) {
    return { averageRating: null, reviewCount: 0 };
  }
  const sum = approved.reduce((acc, r) => acc + r.rating, 0);
  return {
    averageRating: Math.round((sum / approved.length) * 100) / 100,
    reviewCount: approved.length,
  };
}

// ----------------------------------------------------------------------------
// Repository Abstraction (Supabase implementation + in-memory test harness)
// ----------------------------------------------------------------------------

export interface StoredPhotoRecord {
  id: string;
  schoolId: string;
  userId: string;
  authorName: string;
  caption: string | null;
  storageBucket: 'school-photos-pending' | 'school-photos-public';
  storagePath: string;
  mimeType: SupportedImageMime;
  fileSizeBytes: number;
  metadataStripped: boolean;
  permissionConfirmed: boolean;
  status: ModerationStatus;
  moderationNote: string | null;
  moderatedBy: string | null;
  moderatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContributionsRepository {
  // Reviews
  listApprovedReviews(schoolId: string): Promise<SchoolReview[]>;
  listApprovedReviewsPage(
    schoolId: string,
    offset: number,
    limit: number,
  ): Promise<{ items: SchoolReview[]; totalCount: number }>;
  getApprovedRatingSummary(schoolId: string): Promise<SchoolRatingSummary>;
  getUserReviewForSchool(
    schoolId: string,
    userId: string,
    accessToken?: string,
  ): Promise<SchoolReview | null>;
  getReviewById(reviewId: string, accessToken?: string): Promise<SchoolReview | null>;
  insertReview(
    input: {
      schoolId: string;
      userId: string;
      authorName: string;
      rating: number;
      body: string;
    },
    accessToken?: string,
  ): Promise<SchoolReview>;
  updateReview(
    reviewId: string,
    patch: {
      rating?: number;
      body?: string;
      status: ModerationStatus;
      moderationNote: string | null;
      moderatedBy: string | null;
      moderatedAt: string | null;
    },
    accessToken?: string,
    asModerator?: boolean,
  ): Promise<SchoolReview>;
  deleteReview(reviewId: string, accessToken?: string, asModerator?: boolean): Promise<void>;

  // Reports
  insertReviewReport(
    input: {
      reviewId: string;
      schoolId: string;
      reporterUserId: string;
      reason: ReviewReportReason;
      details: string | null;
    },
    accessToken?: string,
  ): Promise<SchoolReviewReport>;
  getReportById(reportId: string, accessToken?: string): Promise<SchoolReviewReport | null>;
  updateReportStatus(
    reportId: string,
    patch: {
      status: ReviewReportStatus;
      resolutionNote: string | null;
      resolvedBy: string;
      resolvedAt: string;
    },
    accessToken?: string,
  ): Promise<SchoolReviewReport>;

  // Photos & Storage
  listApprovedPhotos(schoolId: string): Promise<StoredPhotoRecord[]>;
  listApprovedPhotosPage(
    schoolId: string,
    offset: number,
    limit: number,
  ): Promise<{ items: StoredPhotoRecord[]; totalCount: number }>;
  listUserPhotosForSchool(
    schoolId: string,
    userId: string,
    accessToken?: string,
  ): Promise<StoredPhotoRecord[]>;
  getPhotoById(photoId: string, accessToken?: string): Promise<StoredPhotoRecord | null>;
  uploadStorageObject(
    bucket: 'school-photos-pending' | 'school-photos-public',
    path: string,
    buffer: Buffer,
    mimeType: SupportedImageMime,
    accessToken?: string,
    useServiceRole?: boolean,
  ): Promise<void>;
  downloadStorageObject(
    bucket: 'school-photos-pending' | 'school-photos-public',
    path: string,
    accessToken?: string,
  ): Promise<Buffer>;
  deleteStorageObject(
    bucket: 'school-photos-pending' | 'school-photos-public',
    path: string,
    accessToken?: string,
    useServiceRole?: boolean,
  ): Promise<void>;
  getSignedPendingPhotoUrl(path: string, accessToken?: string): Promise<string | null>;
  getPublicPhotoUrl(path: string): string;
  insertPhotoRecord(
    record: Omit<StoredPhotoRecord, 'createdAt' | 'updatedAt'>,
    accessToken?: string,
  ): Promise<StoredPhotoRecord>;
  updatePhotoRecord(
    photoId: string,
    patch: {
      status: ModerationStatus;
      storageBucket?: 'school-photos-pending' | 'school-photos-public';
      storagePath?: string;
      fileSizeBytes?: number;
      metadataStripped?: boolean;
      moderationNote: string | null;
      moderatedBy: string;
      moderatedAt: string;
    },
    accessToken?: string,
  ): Promise<StoredPhotoRecord>;
  deletePhotoRecord(
    photoId: string,
    accessToken?: string,
    asModerator?: boolean,
  ): Promise<void>;

  // Faculty
  listApprovedFaculty(schoolId: string): Promise<FacultyEntry[]>;
  listApprovedFacultyPage(
    schoolId: string,
    offset: number,
    limit: number,
  ): Promise<{ items: FacultyEntry[]; totalCount: number }>;
  listSchoolFacultyDrafts(
    schoolId: string,
    accessToken?: string,
  ): Promise<FacultyEntry[]>;
  getFacultyById(facultyId: string, accessToken?: string): Promise<FacultyEntry | null>;
  insertFaculty(
    input: {
      schoolId: string;
      department: string;
      fullName: string;
      roleTitle: string;
      subjects: string[];
      qualifications: string[];
      sourceUrl: string;
      lastCheckedAt: string;
      status: ModerationStatus;
      submittedBy: string;
      moderatedBy: string | null;
      moderatedAt: string | null;
    },
    accessToken?: string,
    asModerator?: boolean,
  ): Promise<FacultyEntry>;
  updateFaculty(
    facultyId: string,
    patch: Partial<{
      department: string;
      fullName: string;
      roleTitle: string;
      subjects: string[];
      qualifications: string[];
      sourceUrl: string;
      lastCheckedAt: string;
      status: ModerationStatus;
      moderationNote: string | null;
      moderatedBy: string | null;
      moderatedAt: string | null;
    }>,
    accessToken?: string,
    asModerator?: boolean,
  ): Promise<FacultyEntry>;
  deleteFaculty(
    facultyId: string,
    accessToken?: string,
    asModerator?: boolean,
  ): Promise<void>;

  // Moderation Queue
  listPendingReviews(accessToken?: string): Promise<SchoolReview[]>;
  listOpenReports(accessToken?: string): Promise<SchoolReviewReport[]>;
  listPendingPhotos(accessToken?: string): Promise<StoredPhotoRecord[]>;
  listPendingFaculty(accessToken?: string): Promise<FacultyEntry[]>;
}

// ----------------------------------------------------------------------------
// Supabase Repository Implementation
// ----------------------------------------------------------------------------

function mapReviewRow(row: Record<string, unknown>): SchoolReview {
  return {
    id: String(row.id),
    schoolId: String(row.school_id),
    userId: String(row.user_id),
    authorName: String(row.author_name ?? 'Member'),
    rating: Number(row.rating),
    body: String(row.body ?? ''),
    status: String(row.status ?? 'pending') as ModerationStatus,
    moderationNote: row.moderation_note ? String(row.moderation_note) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
  };
}

function mapReportRow(row: Record<string, unknown>): SchoolReviewReport {
  return {
    id: String(row.id),
    reviewId: String(row.review_id),
    schoolId: String(row.school_id),
    reporterUserId: String(row.reporter_user_id),
    reason: String(row.reason) as ReviewReportReason,
    details: row.details ? String(row.details) : null,
    status: String(row.status ?? 'open') as ReviewReportStatus,
    resolutionNote: row.resolution_note ? String(row.resolution_note) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapPhotoRow(row: Record<string, unknown>): StoredPhotoRecord {
  return {
    id: String(row.id),
    schoolId: String(row.school_id),
    userId: String(row.user_id),
    authorName: String(row.author_name ?? 'Member'),
    caption: row.caption ? String(row.caption) : null,
    storageBucket: String(row.storage_bucket) as
      | 'school-photos-pending'
      | 'school-photos-public',
    storagePath: String(row.storage_path),
    mimeType: String(row.mime_type) as SupportedImageMime,
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    metadataStripped: Boolean(row.metadata_stripped),
    permissionConfirmed: Boolean(row.permission_confirmed),
    status: String(row.status ?? 'pending') as ModerationStatus,
    moderationNote: row.moderation_note ? String(row.moderation_note) : null,
    moderatedBy: row.moderated_by ? String(row.moderated_by) : null,
    moderatedAt: row.moderated_at ? String(row.moderated_at) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
  };
}

function mapFacultyRow(row: Record<string, unknown>): FacultyEntry {
  return {
    id: String(row.id),
    schoolId: String(row.school_id),
    department: String(row.department ?? ''),
    fullName: String(row.full_name ?? ''),
    roleTitle: String(row.role_title ?? ''),
    subjects: Array.isArray(row.subjects) ? row.subjects.map(String) : [],
    qualifications: Array.isArray(row.qualifications)
      ? row.qualifications.map(String)
      : [],
    sourceUrl: String(row.source_url ?? ''),
    lastCheckedAt: String(row.last_checked_at ?? ''),
    status: String(row.status ?? 'pending') as ModerationStatus,
    submittedBy: String(row.submitted_by ?? ''),
    moderationNote: row.moderation_note ? String(row.moderation_note) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
  };
}

export class SupabaseContributionsRepository implements ContributionsRepository {
  private getReadClient() {
    const client = createAnonSupabaseClient();
    if (!client) {
      console.warn(
        '[contributions] Database client is not configured (missing SUPABASE_URL or SUPABASE_ANON_KEY).',
      );
      throw new HttpError(
        503,
        'This service is currently unavailable. Please try again later.',
        'SERVICE_UNAVAILABLE',
      );
    }
    return client;
  }

  private getUserClient(accessToken?: string) {
    if (!accessToken) {
      throw new HttpError(401, 'Please sign in to continue.', 'UNAUTHENTICATED');
    }
    const client = createUserSupabaseClient(accessToken);
    if (!client) {
      console.warn(
        '[contributions] Database client is not configured (missing SUPABASE_URL or SUPABASE_ANON_KEY).',
      );
      throw new HttpError(
        503,
        'This service is currently unavailable. Please try again later.',
        'SERVICE_UNAVAILABLE',
      );
    }
    return client;
  }

  private getModClient(accessToken?: string) {
    // Prefer service-role client on server for cross-user moderation/storage promotion,
    // falling back to the moderator's RLS-verified JWT client if service key isn't set.
    return createServiceSupabaseClient() ?? this.getUserClient(accessToken);
  }

  async listApprovedReviews(schoolId: string): Promise<SchoolReview[]> {
    const client = createAnonSupabaseClient();
    if (!client) return [];
    const { data, error } = await client
      .from('school_reviews')
      .select('*')
      .eq('school_id', schoolId)
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .order('id', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'REVIEWS_QUERY_FAILED');
    }
    return (data ?? []).map((row) => mapReviewRow(row as Record<string, unknown>));
  }

  async listApprovedReviewsPage(
    schoolId: string,
    offset: number,
    limit: number,
  ): Promise<{ items: SchoolReview[]; totalCount: number }> {
    const client = createAnonSupabaseClient();
    if (!client) return { items: [], totalCount: 0 };
    const { data, count, error } = await client
      .from('school_reviews')
      .select('*', { count: 'exact' })
      .eq('school_id', schoolId)
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + limit - 1);
    if (error) {
      if (isMissingTableError(error)) return { items: [], totalCount: 0 };
      throw new HttpError(500, error.message, 'REVIEWS_QUERY_FAILED');
    }
    return {
      items: (data ?? []).slice(0, limit).map((row) => mapReviewRow(row as Record<string, unknown>)),
      totalCount: count ?? 0,
    };
  }

  async getApprovedRatingSummary(schoolId: string): Promise<SchoolRatingSummary> {
    const client = createAnonSupabaseClient();
    if (!client) return { averageRating: null, reviewCount: 0 };
    const { data, error } = await client
      .from('school_rating_summaries')
      .select('average_rating,review_count')
      .eq('school_id', schoolId)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return { averageRating: null, reviewCount: 0 };
      // Fallback if view isn't accessible: compute from ratings column only
      const { data: ratingsOnly, error: fallbackErr } = await client
        .from('school_reviews')
        .select('rating')
        .eq('school_id', schoolId)
        .eq('status', 'approved');
      if (fallbackErr || !ratingsOnly || ratingsOnly.length === 0) {
        return { averageRating: null, reviewCount: 0 };
      }
      const sum = ratingsOnly.reduce((acc, r) => acc + Number((r as { rating: number }).rating), 0);
      return {
        averageRating: Math.round((sum / ratingsOnly.length) * 100) / 100,
        reviewCount: ratingsOnly.length,
      };
    }
    if (!data) return { averageRating: null, reviewCount: 0 };
    const row = data as { average_rating?: number | null; review_count?: number | null };
    return {
      averageRating:
        row.average_rating !== null && row.average_rating !== undefined
          ? Number(row.average_rating)
          : null,
      reviewCount: Number(row.review_count ?? 0),
    };
  }

  async getUserReviewForSchool(
    schoolId: string,
    userId: string,
    accessToken?: string,
  ): Promise<SchoolReview | null> {
    const client = this.getUserClient(accessToken);
    const { data, error } = await client
      .from('school_reviews')
      .select('*')
      .eq('school_id', schoolId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return null;
      throw new HttpError(500, error.message, 'REVIEW_LOOKUP_FAILED');
    }
    return data ? mapReviewRow(data as Record<string, unknown>) : null;
  }

  async getReviewById(reviewId: string, accessToken?: string): Promise<SchoolReview | null> {
    const client = accessToken
      ? createServiceSupabaseClient() ?? this.getUserClient(accessToken)
      : this.getReadClient();
    const { data, error } = await client
      .from('school_reviews')
      .select('*')
      .eq('id', reviewId)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return null;
      throw new HttpError(500, error.message, 'REVIEW_LOOKUP_FAILED');
    }
    return data ? mapReviewRow(data as Record<string, unknown>) : null;
  }

  async insertReview(
    input: {
      schoolId: string;
      userId: string;
      authorName: string;
      rating: number;
      body: string;
    },
    accessToken?: string,
  ): Promise<SchoolReview> {
    const client = this.getUserClient(accessToken);
    const { data, error } = await client
      .from('school_reviews')
      .insert({
        school_id: input.schoolId,
        user_id: input.userId,
        author_name: input.authorName,
        rating: input.rating,
        body: input.body,
        status: 'pending',
      })
      .select('*')
      .single();
    if (error) {
      if (error.code === '23505') {
        throw new HttpError(
          409,
          'You have already reviewed this school. You can edit or delete your existing review.',
          'DUPLICATE_REVIEW',
        );
      }
      throw new HttpError(500, error.message, 'REVIEW_CREATE_FAILED');
    }
    return mapReviewRow(data as Record<string, unknown>);
  }

  async updateReview(
    reviewId: string,
    patch: {
      rating?: number;
      body?: string;
      status: ModerationStatus;
      moderationNote: string | null;
      moderatedBy: string | null;
      moderatedAt: string | null;
    },
    accessToken?: string,
    asModerator = false,
  ): Promise<SchoolReview> {
    const client = asModerator
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const updatePayload: Record<string, unknown> = {
      status: patch.status,
      moderation_note: patch.moderationNote,
      moderated_by: patch.moderatedBy,
      moderated_at: patch.moderatedAt,
      updated_at: new Date().toISOString(),
    };
    if (patch.rating !== undefined) updatePayload.rating = patch.rating;
    if (patch.body !== undefined) updatePayload.body = patch.body;

    const { data, error } = await client
      .from('school_reviews')
      .update(updatePayload)
      .eq('id', reviewId)
      .select('*')
      .single();
    if (error) {
      throw new HttpError(500, error.message, 'REVIEW_UPDATE_FAILED');
    }
    return mapReviewRow(data as Record<string, unknown>);
  }

  async deleteReview(
    reviewId: string,
    accessToken?: string,
    asModerator = false,
  ): Promise<void> {
    const client = asModerator
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const { error } = await client.from('school_reviews').delete().eq('id', reviewId);
    if (error) {
      throw new HttpError(500, error.message, 'REVIEW_DELETE_FAILED');
    }
  }

  async insertReviewReport(
    input: {
      reviewId: string;
      schoolId: string;
      reporterUserId: string;
      reason: ReviewReportReason;
      details: string | null;
    },
    accessToken?: string,
  ): Promise<SchoolReviewReport> {
    const client = this.getUserClient(accessToken);
    const { data, error } = await client
      .from('school_review_reports')
      .insert({
        review_id: input.reviewId,
        school_id: input.schoolId,
        reporter_user_id: input.reporterUserId,
        reason: input.reason,
        details: input.details,
        status: 'open',
      })
      .select('*')
      .single();
    if (error) {
      if (error.code === '23505') {
        throw new HttpError(
          409,
          'You have already reported this review.',
          'DUPLICATE_REPORT',
        );
      }
      throw new HttpError(500, error.message, 'REPORT_CREATE_FAILED');
    }
    return mapReportRow(data as Record<string, unknown>);
  }

  async getReportById(
    reportId: string,
    accessToken?: string,
  ): Promise<SchoolReviewReport | null> {
    const client = this.getModClient(accessToken);
    const { data, error } = await client
      .from('school_review_reports')
      .select('*')
      .eq('id', reportId)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return null;
      throw new HttpError(500, error.message, 'REPORT_LOOKUP_FAILED');
    }
    return data ? mapReportRow(data as Record<string, unknown>) : null;
  }

  async updateReportStatus(
    reportId: string,
    patch: {
      status: ReviewReportStatus;
      resolutionNote: string | null;
      resolvedBy: string;
      resolvedAt: string;
    },
    accessToken?: string,
  ): Promise<SchoolReviewReport> {
    const client = this.getModClient(accessToken);
    const { data, error } = await client
      .from('school_review_reports')
      .update({
        status: patch.status,
        resolution_note: patch.resolutionNote,
        resolved_by: patch.resolvedBy,
        resolved_at: patch.resolvedAt,
      })
      .eq('id', reportId)
      .select('*')
      .single();
    if (error) {
      throw new HttpError(500, error.message, 'REPORT_UPDATE_FAILED');
    }
    return mapReportRow(data as Record<string, unknown>);
  }

  async listApprovedPhotos(schoolId: string): Promise<StoredPhotoRecord[]> {
    const client = createAnonSupabaseClient();
    if (!client) return [];
    const { data, error } = await client
      .from('school_photos')
      .select('*')
      .eq('school_id', schoolId)
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .order('id', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'PHOTOS_QUERY_FAILED');
    }
    return (data ?? []).map((row) => mapPhotoRow(row as Record<string, unknown>));
  }

  async listApprovedPhotosPage(
    schoolId: string,
    offset: number,
    limit: number,
  ): Promise<{ items: StoredPhotoRecord[]; totalCount: number }> {
    const client = createAnonSupabaseClient();
    if (!client) return { items: [], totalCount: 0 };
    const { data, count, error } = await client
      .from('school_photos')
      .select('*', { count: 'exact' })
      .eq('school_id', schoolId)
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + limit - 1);
    if (error) {
      if (isMissingTableError(error)) return { items: [], totalCount: 0 };
      throw new HttpError(500, error.message, 'PHOTOS_QUERY_FAILED');
    }
    return {
      items: (data ?? []).slice(0, limit).map((row) => mapPhotoRow(row as Record<string, unknown>)),
      totalCount: count ?? 0,
    };
  }

  async listUserPhotosForSchool(
    schoolId: string,
    userId: string,
    accessToken?: string,
  ): Promise<StoredPhotoRecord[]> {
    const client = this.getUserClient(accessToken);
    const { data, error } = await client
      .from('school_photos')
      .select('*')
      .eq('school_id', schoolId)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'PHOTOS_QUERY_FAILED');
    }
    return (data ?? []).map((row) => mapPhotoRow(row as Record<string, unknown>));
  }

  async getPhotoById(
    photoId: string,
    accessToken?: string,
  ): Promise<StoredPhotoRecord | null> {
    const client = accessToken
      ? createServiceSupabaseClient() ?? this.getUserClient(accessToken)
      : this.getReadClient();
    const { data, error } = await client
      .from('school_photos')
      .select('*')
      .eq('id', photoId)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return null;
      throw new HttpError(500, error.message, 'PHOTO_LOOKUP_FAILED');
    }
    return data ? mapPhotoRow(data as Record<string, unknown>) : null;
  }

  async uploadStorageObject(
    bucket: 'school-photos-pending' | 'school-photos-public',
    path: string,
    buffer: Buffer,
    mimeType: SupportedImageMime,
    accessToken?: string,
    useServiceRole = false,
  ): Promise<void> {
    const client = useServiceRole
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const { error } = await client.storage.from(bucket).upload(path, buffer, {
      contentType: mimeType,
      upsert: false,
    });
    if (error) {
      throw new HttpError(500, `Storage upload failed: ${error.message}`, 'STORAGE_UPLOAD_FAILED');
    }
  }

  async downloadStorageObject(
    bucket: 'school-photos-pending' | 'school-photos-public',
    path: string,
    accessToken?: string,
  ): Promise<Buffer> {
    const client = this.getModClient(accessToken);
    const { data, error } = await client.storage.from(bucket).download(path);
    if (error || !data) {
      throw new HttpError(
        500,
        `Could not read pending photo from storage: ${error?.message ?? 'missing file'}`,
        'STORAGE_DOWNLOAD_FAILED',
      );
    }
    const arrayBuf = await data.arrayBuffer();
    return Buffer.from(arrayBuf);
  }

  async deleteStorageObject(
    bucket: 'school-photos-pending' | 'school-photos-public',
    path: string,
    accessToken?: string,
    useServiceRole = false,
  ): Promise<void> {
    const client = useServiceRole
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const { error } = await client.storage.from(bucket).remove([path]);
    if (error) {
      console.error(`Failed to remove storage object ${bucket}/${path}:`, error.message);
    }
  }

  async getSignedPendingPhotoUrl(path: string, accessToken?: string): Promise<string | null> {
    const client = createServiceSupabaseClient() ?? (accessToken ? this.getUserClient(accessToken) : null);
    if (!client) return null;
    const { data, error } = await client.storage
      .from(PENDING_PHOTOS_BUCKET)
      .createSignedUrl(path, 60 * 15); // 15-minute signed URL
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  getPublicPhotoUrl(path: string): string {
    const base = getSupabaseUrl()?.replace(/\/$/, '') ?? '';
    return `${base}/storage/v1/object/public/${PUBLIC_PHOTOS_BUCKET}/${encodeURI(path)}`;
  }

  async insertPhotoRecord(
    record: Omit<StoredPhotoRecord, 'createdAt' | 'updatedAt'>,
    accessToken?: string,
  ): Promise<StoredPhotoRecord> {
    const client = this.getUserClient(accessToken);
    const { data, error } = await client
      .from('school_photos')
      .insert({
        id: record.id,
        school_id: record.schoolId,
        user_id: record.userId,
        author_name: record.authorName,
        caption: record.caption,
        storage_bucket: record.storageBucket,
        storage_path: record.storagePath,
        mime_type: record.mimeType,
        file_size_bytes: record.fileSizeBytes,
        metadata_stripped: record.metadataStripped,
        permission_confirmed: record.permissionConfirmed,
        status: record.status,
      })
      .select('*')
      .single();
    if (error) {
      throw new HttpError(500, error.message, 'PHOTO_RECORD_INSERT_FAILED');
    }
    return mapPhotoRow(data as Record<string, unknown>);
  }

  async updatePhotoRecord(
    photoId: string,
    patch: {
      status: ModerationStatus;
      storageBucket?: 'school-photos-pending' | 'school-photos-public';
      storagePath?: string;
      fileSizeBytes?: number;
      metadataStripped?: boolean;
      moderationNote: string | null;
      moderatedBy: string;
      moderatedAt: string;
    },
    accessToken?: string,
  ): Promise<StoredPhotoRecord> {
    const client = this.getModClient(accessToken);
    const updatePayload: Record<string, unknown> = {
      status: patch.status,
      moderation_note: patch.moderationNote,
      moderated_by: patch.moderatedBy,
      moderated_at: patch.moderatedAt,
      updated_at: new Date().toISOString(),
    };
    if (patch.storageBucket) updatePayload.storage_bucket = patch.storageBucket;
    if (patch.storagePath) updatePayload.storage_path = patch.storagePath;
    if (patch.fileSizeBytes !== undefined) updatePayload.file_size_bytes = patch.fileSizeBytes;
    if (patch.metadataStripped !== undefined) {
      updatePayload.metadata_stripped = patch.metadataStripped;
    }

    const { data, error } = await client
      .from('school_photos')
      .update(updatePayload)
      .eq('id', photoId)
      .select('*')
      .single();
    if (error) {
      throw new HttpError(500, error.message, 'PHOTO_UPDATE_FAILED');
    }
    return mapPhotoRow(data as Record<string, unknown>);
  }

  async deletePhotoRecord(
    photoId: string,
    accessToken?: string,
    asModerator = false,
  ): Promise<void> {
    const client = asModerator
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const { error } = await client.from('school_photos').delete().eq('id', photoId);
    if (error) {
      throw new HttpError(500, error.message, 'PHOTO_DELETE_FAILED');
    }
  }

  async listApprovedFaculty(schoolId: string): Promise<FacultyEntry[]> {
    const client = createAnonSupabaseClient();
    if (!client) return [];
    const { data, error } = await client
      .from('school_faculty')
      .select('*')
      .eq('school_id', schoolId)
      .eq('status', 'approved')
      .order('department', { ascending: true })
      .order('full_name', { ascending: true })
      .order('id', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'FACULTY_QUERY_FAILED');
    }
    return (data ?? []).map((row) => mapFacultyRow(row as Record<string, unknown>));
  }

  async listApprovedFacultyPage(
    schoolId: string,
    offset: number,
    limit: number,
  ): Promise<{ items: FacultyEntry[]; totalCount: number }> {
    const client = createAnonSupabaseClient();
    if (!client) return { items: [], totalCount: 0 };
    const { data, count, error } = await client
      .from('school_faculty')
      .select('*', { count: 'exact' })
      .eq('school_id', schoolId)
      .eq('status', 'approved')
      .order('department', { ascending: true })
      .order('full_name', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + limit - 1);
    if (error) {
      if (isMissingTableError(error)) return { items: [], totalCount: 0 };
      throw new HttpError(500, error.message, 'FACULTY_QUERY_FAILED');
    }
    return {
      items: (data ?? []).slice(0, limit).map((row) => mapFacultyRow(row as Record<string, unknown>)),
      totalCount: count ?? 0,
    };
  }

  async listSchoolFacultyDrafts(
    schoolId: string,
    accessToken?: string,
  ): Promise<FacultyEntry[]> {
    const client = this.getUserClient(accessToken);
    const { data, error } = await client
      .from('school_faculty')
      .select('*')
      .eq('school_id', schoolId)
      .in('status', ['pending', 'rejected'])
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'FACULTY_QUERY_FAILED');
    }
    return (data ?? []).map((row) => mapFacultyRow(row as Record<string, unknown>));
  }

  async getFacultyById(facultyId: string, accessToken?: string): Promise<FacultyEntry | null> {
    const client = accessToken
      ? createServiceSupabaseClient() ?? this.getUserClient(accessToken)
      : this.getReadClient();
    const { data, error } = await client
      .from('school_faculty')
      .select('*')
      .eq('id', facultyId)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return null;
      throw new HttpError(500, error.message, 'FACULTY_LOOKUP_FAILED');
    }
    return data ? mapFacultyRow(data as Record<string, unknown>) : null;
  }

  async insertFaculty(
    input: {
      schoolId: string;
      department: string;
      fullName: string;
      roleTitle: string;
      subjects: string[];
      qualifications: string[];
      sourceUrl: string;
      lastCheckedAt: string;
      status: ModerationStatus;
      submittedBy: string;
      moderatedBy: string | null;
      moderatedAt: string | null;
    },
    accessToken?: string,
    asModerator = false,
  ): Promise<FacultyEntry> {
    const client = asModerator
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const { data, error } = await client
      .from('school_faculty')
      .insert({
        school_id: input.schoolId,
        department: input.department,
        full_name: input.fullName,
        role_title: input.roleTitle,
        subjects: input.subjects,
        qualifications: input.qualifications,
        source_url: input.sourceUrl,
        last_checked_at: input.lastCheckedAt,
        status: input.status,
        submitted_by: input.submittedBy,
        moderated_by: input.moderatedBy,
        moderated_at: input.moderatedAt,
      })
      .select('*')
      .single();
    if (error) {
      throw new HttpError(500, error.message, 'FACULTY_CREATE_FAILED');
    }
    return mapFacultyRow(data as Record<string, unknown>);
  }

  async updateFaculty(
    facultyId: string,
    patch: Partial<{
      department: string;
      fullName: string;
      roleTitle: string;
      subjects: string[];
      qualifications: string[];
      sourceUrl: string;
      lastCheckedAt: string;
      status: ModerationStatus;
      moderationNote: string | null;
      moderatedBy: string | null;
      moderatedAt: string | null;
    }>,
    accessToken?: string,
    asModerator = false,
  ): Promise<FacultyEntry> {
    const client = asModerator
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.department !== undefined) payload.department = patch.department;
    if (patch.fullName !== undefined) payload.full_name = patch.fullName;
    if (patch.roleTitle !== undefined) payload.role_title = patch.roleTitle;
    if (patch.subjects !== undefined) payload.subjects = patch.subjects;
    if (patch.qualifications !== undefined) payload.qualifications = patch.qualifications;
    if (patch.sourceUrl !== undefined) payload.source_url = patch.sourceUrl;
    if (patch.lastCheckedAt !== undefined) payload.last_checked_at = patch.lastCheckedAt;
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.moderationNote !== undefined) payload.moderation_note = patch.moderationNote;
    if (patch.moderatedBy !== undefined) payload.moderated_by = patch.moderatedBy;
    if (patch.moderatedAt !== undefined) payload.moderated_at = patch.moderatedAt;

    const { data, error } = await client
      .from('school_faculty')
      .update(payload)
      .eq('id', facultyId)
      .select('*')
      .single();
    if (error) {
      throw new HttpError(500, error.message, 'FACULTY_UPDATE_FAILED');
    }
    return mapFacultyRow(data as Record<string, unknown>);
  }

  async deleteFaculty(
    facultyId: string,
    accessToken?: string,
    asModerator = false,
  ): Promise<void> {
    const client = asModerator
      ? this.getModClient(accessToken)
      : this.getUserClient(accessToken);
    const { error } = await client.from('school_faculty').delete().eq('id', facultyId);
    if (error) {
      throw new HttpError(500, error.message, 'FACULTY_DELETE_FAILED');
    }
  }

  async listPendingReviews(accessToken?: string): Promise<SchoolReview[]> {
    const client = this.getModClient(accessToken);
    const { data, error } = await client
      .from('school_reviews')
      .select('*')
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'MOD_QUEUE_FAILED');
    }
    return (data ?? []).map((row) => mapReviewRow(row as Record<string, unknown>));
  }

  async listOpenReports(accessToken?: string): Promise<SchoolReviewReport[]> {
    const client = this.getModClient(accessToken);
    const { data, error } = await client
      .from('school_review_reports')
      .select('*')
      .eq('status', 'open')
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'MOD_QUEUE_FAILED');
    }
    const reports = (data ?? []).map((row) => mapReportRow(row as Record<string, unknown>));
    if (reports.length === 0) return [];
    const reviewIds = Array.from(new Set(reports.map((r) => r.reviewId)));
    const { data: reviewRows } = await client
      .from('school_reviews')
      .select('*')
      .in('id', reviewIds);
    const reviewMap = new Map(
      (reviewRows ?? []).map((row) => {
        const mapped = mapReviewRow(row as Record<string, unknown>);
        return [mapped.id, mapped] as const;
      }),
    );
    return reports.map((r) => ({ ...r, review: reviewMap.get(r.reviewId) ?? null }));
  }

  async listPendingPhotos(accessToken?: string): Promise<StoredPhotoRecord[]> {
    const client = this.getModClient(accessToken);
    const { data, error } = await client
      .from('school_photos')
      .select('*')
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'MOD_QUEUE_FAILED');
    }
    return (data ?? []).map((row) => mapPhotoRow(row as Record<string, unknown>));
  }

  async listPendingFaculty(accessToken?: string): Promise<FacultyEntry[]> {
    const client = this.getModClient(accessToken);
    const { data, error } = await client
      .from('school_faculty')
      .select('*')
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      throw new HttpError(500, error.message, 'MOD_QUEUE_FAILED');
    }
    return (data ?? []).map((row) => mapFacultyRow(row as Record<string, unknown>));
  }
}

export const defaultContributionsRepo = new SupabaseContributionsRepository();

// ----------------------------------------------------------------------------
// Business Logic Service Operations
// ----------------------------------------------------------------------------

async function toPublicPhotoView(
  record: StoredPhotoRecord,
  repo: ContributionsRepository,
  viewerId: string | null,
  accessToken?: string,
): Promise<SchoolPhoto> {
  const url =
    record.status === 'approved' && record.storageBucket === PUBLIC_PHOTOS_BUCKET
      ? repo.getPublicPhotoUrl(record.storagePath)
      : await repo.getSignedPendingPhotoUrl(record.storagePath, accessToken);

  return {
    id: record.id,
    schoolId: record.schoolId,
    userId: record.userId,
    authorName: record.authorName,
    caption: record.caption,
    url,
    mimeType: record.mimeType,
    fileSizeBytes: record.fileSizeBytes,
    metadataStripped: record.metadataStripped,
    status: record.status,
    moderationNote: record.moderationNote,
    createdAt: record.createdAt,
    isOwn: Boolean(viewerId && record.userId === viewerId),
  };
}

export async function getSchoolContributions(
  rawSchoolId: unknown,
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<SchoolContributionsPayload> {
  const schoolId = validateSchoolId(rawSchoolId);
  const viewerId = authCtx?.user.id ?? null;
  const isModerator = Boolean(authCtx?.user.isModerator);
  const isSchoolStaff = Boolean(authCtx?.user.staffSchoolIds.includes(schoolId));
  const canSubmitFaculty = isModerator || isSchoolStaff;

  const [approvedReviews, approvedPhotos, approvedFaculty] = await Promise.all([
    repo.listApprovedReviews(schoolId),
    repo.listApprovedPhotos(schoolId),
    repo.listApprovedFaculty(schoolId),
  ]);

  let ownReview: SchoolReview | null = null;
  let ownPhotos: SchoolPhoto[] = [];
  let ownFacultyDrafts: FacultyEntry[] = [];

  if (authCtx) {
    const [userReview, userPhotos, staffDrafts] = await Promise.all([
      repo.getUserReviewForSchool(schoolId, authCtx.user.id, authCtx.accessToken),
      repo.listUserPhotosForSchool(schoolId, authCtx.user.id, authCtx.accessToken),
      canSubmitFaculty
        ? repo.listSchoolFacultyDrafts(schoolId, authCtx.accessToken)
        : Promise.resolve([]),
    ]);

    ownReview = userReview ? { ...userReview, isOwn: true } : null;
    ownPhotos = await Promise.all(
      userPhotos.map((rec) =>
        toPublicPhotoView(rec, repo, viewerId, authCtx.accessToken),
      ),
    );
    ownFacultyDrafts = staffDrafts.map((f) => ({
      ...f,
      canEdit:
        isModerator ||
        (isSchoolStaff &&
          f.submittedBy === authCtx.user.id &&
          (f.status === 'pending' || f.status === 'rejected')),
    }));
  }

  const publicPhotos = await Promise.all(
    approvedPhotos.map((rec) =>
      toPublicPhotoView(rec, repo, viewerId, authCtx?.accessToken),
    ),
  );

  const annotatedReviews = approvedReviews.map((r) => ({
    ...r,
    isOwn: Boolean(viewerId && r.userId === viewerId),
  }));

  const annotatedFaculty = approvedFaculty.map((f) => ({
    ...f,
    canEdit: isModerator,
  }));

  return {
    schoolId,
    authConfigured: isSupabaseAuthConfigured(),
    ratingSummary: computeRatingSummary(approvedReviews),
    reviews: annotatedReviews,
    ownReview,
    photos: publicPhotos,
    ownPhotos,
    facultyGroups: groupFacultyByDepartment(annotatedFaculty),
    ownFacultyDrafts,
    permissions: {
      canSubmitReview: Boolean(authCtx),
      canUploadPhoto: Boolean(authCtx),
      canSubmitFaculty,
      isModerator,
      isSchoolStaff,
    },
  };
}

function parseBatchBounds(
  rawLimit: unknown,
  rawOffset: unknown,
  defaultLimit: number,
  maxLimit: number,
): { limit: number; offset: number } {
  const parsedLimit = Number.parseInt(String(rawLimit ?? ''), 10);
  const parsedOffset = Number.parseInt(String(rawOffset ?? ''), 10);
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(1, parsedLimit), maxLimit)
    : defaultLimit;
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0;
  return { limit, offset };
}

export async function getSchoolReviewsBatch(
  input: { schoolId: unknown; limit?: unknown; offset?: unknown },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<ReviewsBatchPayload> {
  const schoolId = validateSchoolId(input.schoolId);
  const { limit, offset } = parseBatchBounds(input.limit, input.offset, 6, 20);
  const viewerId = authCtx?.user.id ?? null;

  const [pageResult, ratingSummary, ownReviewRaw] = await Promise.all([
    repo.listApprovedReviewsPage(schoolId, offset, limit),
    repo.getApprovedRatingSummary(schoolId),
    offset === 0 && authCtx
      ? repo.getUserReviewForSchool(schoolId, authCtx.user.id, authCtx.accessToken)
      : Promise.resolve(null),
  ]);

  const items = pageResult.items.map((r) => ({
    ...r,
    isOwn: Boolean(viewerId && r.userId === viewerId),
  }));
  const nextOffset =
    offset + items.length < pageResult.totalCount ? offset + items.length : null;

  return {
    schoolId,
    authConfigured: isSupabaseAuthConfigured(),
    ratingSummary,
    items,
    totalCount: pageResult.totalCount,
    limit,
    offset,
    hasMore: nextOffset !== null,
    nextOffset,
    ownReview: ownReviewRaw ? { ...ownReviewRaw, isOwn: true } : null,
    canSubmitReview: Boolean(authCtx),
  };
}

export async function getSchoolPhotosBatch(
  input: { schoolId: unknown; limit?: unknown; offset?: unknown },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<PhotosBatchPayload> {
  const schoolId = validateSchoolId(input.schoolId);
  const { limit, offset } = parseBatchBounds(input.limit, input.offset, 6, 20);
  const viewerId = authCtx?.user.id ?? null;

  const [pageResult, ownPhotoRows] = await Promise.all([
    repo.listApprovedPhotosPage(schoolId, offset, limit),
    offset === 0 && authCtx
      ? repo.listUserPhotosForSchool(schoolId, authCtx.user.id, authCtx.accessToken)
      : Promise.resolve([]),
  ]);

  const [items, ownPhotos] = await Promise.all([
    Promise.all(
      pageResult.items.map((rec) =>
        toPublicPhotoView(rec, repo, viewerId, authCtx?.accessToken),
      ),
    ),
    Promise.all(
      ownPhotoRows.map((rec) =>
        toPublicPhotoView(rec, repo, viewerId, authCtx?.accessToken),
      ),
    ),
  ]);

  const nextOffset =
    offset + items.length < pageResult.totalCount ? offset + items.length : null;

  return {
    schoolId,
    authConfigured: isSupabaseAuthConfigured(),
    items,
    totalCount: pageResult.totalCount,
    limit,
    offset,
    hasMore: nextOffset !== null,
    nextOffset,
    ownPhotos,
    canUploadPhoto: Boolean(authCtx),
  };
}

export async function getSchoolFacultyBatch(
  input: { schoolId: unknown; limit?: unknown; offset?: unknown },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<FacultyBatchPayload> {
  const schoolId = validateSchoolId(input.schoolId);
  const { limit, offset } = parseBatchBounds(input.limit, input.offset, 10, 25);
  const isModerator = Boolean(authCtx?.user.isModerator);
  const isSchoolStaff = Boolean(authCtx?.user.staffSchoolIds.includes(schoolId));
  const canSubmitFaculty = isModerator || isSchoolStaff;

  const [pageResult, staffDrafts] = await Promise.all([
    repo.listApprovedFacultyPage(schoolId, offset, limit),
    offset === 0 && authCtx && canSubmitFaculty
      ? repo.listSchoolFacultyDrafts(schoolId, authCtx.accessToken)
      : Promise.resolve([]),
  ]);

  const items = pageResult.items.map((f) => ({ ...f, canEdit: isModerator }));
  const ownFacultyDrafts = staffDrafts.map((f) => ({
    ...f,
    canEdit:
      isModerator ||
      (isSchoolStaff &&
        f.submittedBy === authCtx?.user.id &&
        (f.status === 'pending' || f.status === 'rejected')),
  }));

  const nextOffset =
    offset + items.length < pageResult.totalCount ? offset + items.length : null;

  return {
    schoolId,
    authConfigured: isSupabaseAuthConfigured(),
    items,
    totalCount: pageResult.totalCount,
    limit,
    offset,
    hasMore: nextOffset !== null,
    nextOffset,
    ownFacultyDrafts,
    canSubmitFaculty,
    isModerator,
    isSchoolStaff,
  };
}

export async function createReview(
  input: { schoolId: unknown; rating: unknown; body: unknown },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<SchoolReview> {
  const ctx = requireAuth(authCtx);
  const schoolId = validateSchoolId(input.schoolId);
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, 'Rating must be a whole number from 1 to 5.', 'INVALID_RATING');
  }
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (body.length < 10 || body.length > 2000) {
    throw new HttpError(
      400,
      'Review text must be between 10 and 2,000 characters.',
      'INVALID_REVIEW_BODY',
    );
  }

  const existing = await repo.getUserReviewForSchool(
    schoolId,
    ctx.user.id,
    ctx.accessToken,
  );
  if (existing) {
    throw new HttpError(
      409,
      'You have already reviewed this school. Edit or delete your existing review instead.',
      'DUPLICATE_REVIEW',
    );
  }

  const created = await repo.insertReview(
    {
      schoolId,
      userId: ctx.user.id,
      authorName: ctx.user.name,
      rating,
      body,
    },
    ctx.accessToken,
  );
  return { ...created, isOwn: true };
}

export async function editOwnReview(
  input: { reviewId: unknown; rating: unknown; body: unknown },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<SchoolReview> {
  const ctx = requireAuth(authCtx);
  const reviewId = validateRecordId(input.reviewId, 'review');
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, 'Rating must be a whole number from 1 to 5.', 'INVALID_RATING');
  }
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (body.length < 10 || body.length > 2000) {
    throw new HttpError(
      400,
      'Review text must be between 10 and 2,000 characters.',
      'INVALID_REVIEW_BODY',
    );
  }

  const existing = await repo.getReviewById(reviewId, ctx.accessToken);
  if (!existing) {
    throw new HttpError(404, 'Review not found.', 'NOT_FOUND');
  }
  if (existing.userId !== ctx.user.id) {
    throw new HttpError(403, 'You can only edit your own review.', 'FORBIDDEN');
  }

  // Always send edited reviews back through moderation
  const updated = await repo.updateReview(
    reviewId,
    {
      rating,
      body,
      status: 'pending',
      moderationNote: null,
      moderatedBy: null,
      moderatedAt: null,
    },
    ctx.accessToken,
    false,
  );
  return { ...updated, isOwn: true };
}

export async function deleteOwnReview(
  rawReviewId: unknown,
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<void> {
  const ctx = requireAuth(authCtx);
  const reviewId = validateRecordId(rawReviewId, 'review');

  const existing = await repo.getReviewById(reviewId, ctx.accessToken);
  if (!existing) {
    throw new HttpError(404, 'Review not found.', 'NOT_FOUND');
  }
  if (existing.userId !== ctx.user.id && !ctx.user.isModerator) {
    throw new HttpError(403, 'You can only delete your own review.', 'FORBIDDEN');
  }

  await repo.deleteReview(reviewId, ctx.accessToken, existing.userId !== ctx.user.id);
}

export async function reportPublishedReview(
  input: { reviewId: unknown; reason: unknown; details?: unknown },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<SchoolReviewReport> {
  const ctx = requireAuth(authCtx);
  const reviewId = validateRecordId(input.reviewId, 'review');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!REPORT_REASONS.has(reason as ReviewReportReason)) {
    throw new HttpError(400, 'Please select a valid report reason.', 'INVALID_REASON');
  }
  const details =
    typeof input.details === 'string' && input.details.trim()
      ? input.details.trim().slice(0, 500)
      : null;

  const review = await repo.getReviewById(reviewId, ctx.accessToken);
  if (!review || review.status !== 'approved') {
    throw new HttpError(404, 'Published review not found.', 'NOT_FOUND');
  }
  if (review.userId === ctx.user.id) {
    throw new HttpError(
      400,
      'You cannot report your own review. You can edit or delete it instead.',
      'CANNOT_REPORT_OWN',
    );
  }

  return repo.insertReviewReport(
    {
      reviewId: review.id,
      schoolId: review.schoolId,
      reporterUserId: ctx.user.id,
      reason: reason as ReviewReportReason,
      details,
    },
    ctx.accessToken,
  );
}

export async function uploadCampusPhoto(
  input: {
    schoolId: unknown;
    caption?: unknown;
    fileBase64: unknown;
    mimeType?: unknown;
    permissionConfirmed: unknown;
  },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<SchoolPhoto> {
  const ctx = requireAuth(authCtx);
  const schoolId = validateSchoolId(input.schoolId);

  if (input.permissionConfirmed !== true) {
    throw new HttpError(
      400,
      'Please confirm that you have permission to share this photo and that it does not show identifiable students.',
      'PERMISSION_REQUIRED',
    );
  }

  const caption =
    typeof input.caption === 'string' && input.caption.trim()
      ? input.caption.trim().slice(0, 240)
      : null;

  if (typeof input.fileBase64 !== 'string' || !input.fileBase64.trim()) {
    throw new HttpError(400, 'Please choose a photo to upload.', 'EMPTY_IMAGE');
  }

  let sanitized;
  try {
    const rawBuffer = decodeBase64Image(input.fileBase64);
    const declaredMime =
      typeof input.mimeType === 'string' ? input.mimeType.trim() : undefined;
    sanitized = validateAndStripImageMetadata(rawBuffer, declaredMime);
  } catch (err) {
    if (err instanceof ImageValidationError) {
      throw new HttpError(err.status, err.message, err.code);
    }
    throw err;
  }

  const photoId = crypto.randomUUID();
  const storagePath = `${ctx.user.id}/${schoolId}/${photoId}.${sanitized.extension}`;

  // 1. Upload EXIF-stripped bytes into private pending bucket
  await repo.uploadStorageObject(
    PENDING_PHOTOS_BUCKET,
    storagePath,
    sanitized.buffer,
    sanitized.mimeType,
    ctx.accessToken,
    false,
  );

  // 2. Insert DB metadata row; rollback storage object if DB insert fails so state stays consistent
  try {
    const record = await repo.insertPhotoRecord(
      {
        id: photoId,
        schoolId,
        userId: ctx.user.id,
        authorName: ctx.user.name,
        caption,
        storageBucket: PENDING_PHOTOS_BUCKET,
        storagePath,
        mimeType: sanitized.mimeType,
        fileSizeBytes: sanitized.sanitizedBytes,
        metadataStripped: sanitized.metadataStripped,
        permissionConfirmed: true,
        status: 'pending',
        moderationNote: null,
        moderatedBy: null,
        moderatedAt: null,
      },
      ctx.accessToken,
    );

    return toPublicPhotoView(record, repo, ctx.user.id, ctx.accessToken);
  } catch (dbErr) {
    await repo.deleteStorageObject(
      PENDING_PHOTOS_BUCKET,
      storagePath,
      ctx.accessToken,
      false,
    );
    throw dbErr;
  }
}

export async function deleteOwnPhoto(
  rawPhotoId: unknown,
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<void> {
  const ctx = requireAuth(authCtx);
  const photoId = validateRecordId(rawPhotoId, 'photo');

  const existing = await repo.getPhotoById(photoId, ctx.accessToken);
  if (!existing) {
    throw new HttpError(404, 'Photo not found.', 'NOT_FOUND');
  }
  const isOwner = existing.userId === ctx.user.id;
  if (!isOwner && !ctx.user.isModerator) {
    throw new HttpError(403, 'You can only remove your own uploads.', 'FORBIDDEN');
  }

  // Remove DB record first so no broken reference can ever remain, then clean up storage object
  await repo.deletePhotoRecord(photoId, ctx.accessToken, !isOwner);
  await repo.deleteStorageObject(
    existing.storageBucket,
    existing.storagePath,
    ctx.accessToken,
    !isOwner,
  );
}

export async function createFacultyEntry(
  input: {
    schoolId: unknown;
    department: unknown;
    fullName: unknown;
    roleTitle: unknown;
    subjects?: unknown;
    qualifications?: unknown;
    sourceUrl: unknown;
    lastCheckedAt: unknown;
    publishImmediately?: unknown;
  },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<FacultyEntry> {
  const ctx = requireAuth(authCtx);
  const schoolId = validateSchoolId(input.schoolId);

  const isModerator = ctx.user.isModerator;
  const isAssignedStaff = ctx.user.staffSchoolIds.includes(schoolId);
  if (!isModerator && !isAssignedStaff) {
    throw new HttpError(
      403,
      'Only authorized school staff for this school or moderators can submit faculty entries.',
      'FORBIDDEN',
    );
  }

  const department = typeof input.department === 'string' ? input.department.trim() : '';
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  const roleTitle = typeof input.roleTitle === 'string' ? input.roleTitle.trim() : '';

  if (department.length < 2 || department.length > 100) {
    throw new HttpError(400, 'Department or subject group must be 2–100 characters.', 'INVALID_DEPARTMENT');
  }
  if (fullName.length < 2 || fullName.length > 120) {
    throw new HttpError(400, 'Teacher name must be 2–120 characters.', 'INVALID_NAME');
  }
  if (roleTitle.length < 2 || roleTitle.length > 120) {
    throw new HttpError(400, 'Teacher role must be 2–120 characters.', 'INVALID_ROLE');
  }

  const subjects = sanitizeStringList(input.subjects, 12, 80);
  const qualifications = sanitizeStringList(input.qualifications, 12, 120);
  const sourceUrl = validateSafeSourceUrl(input.sourceUrl);
  const lastCheckedAt = validateDateString(input.lastCheckedAt);

  // Moderators can publish directly from official school sources; school staff always create pending drafts
  const shouldPublish = isModerator && input.publishImmediately !== false;
  const nowIso = new Date().toISOString();

  const created = await repo.insertFaculty(
    {
      schoolId,
      department,
      fullName,
      roleTitle,
      subjects,
      qualifications,
      sourceUrl,
      lastCheckedAt,
      status: shouldPublish ? 'approved' : 'pending',
      submittedBy: ctx.user.id,
      moderatedBy: shouldPublish ? ctx.user.id : null,
      moderatedAt: shouldPublish ? nowIso : null,
    },
    ctx.accessToken,
    isModerator,
  );

  return { ...created, canEdit: true };
}

export async function updateFacultyEntry(
  input: {
    facultyId: unknown;
    department?: unknown;
    fullName?: unknown;
    roleTitle?: unknown;
    subjects?: unknown;
    qualifications?: unknown;
    sourceUrl?: unknown;
    lastCheckedAt?: unknown;
  },
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<FacultyEntry> {
  const ctx = requireAuth(authCtx);
  const facultyId = validateRecordId(input.facultyId, 'faculty');
  const existing = await repo.getFacultyById(facultyId, ctx.accessToken);
  if (!existing) {
    throw new HttpError(404, 'Faculty entry not found.', 'NOT_FOUND');
  }

  const isModerator = ctx.user.isModerator;
  const isAssignedStaff = ctx.user.staffSchoolIds.includes(existing.schoolId);
  const isOwnDraft =
    isAssignedStaff &&
    existing.submittedBy === ctx.user.id &&
    (existing.status === 'pending' || existing.status === 'rejected');

  if (!isModerator && !isOwnDraft) {
    throw new HttpError(
      403,
      'You can only edit your own pending faculty drafts for your assigned school.',
      'FORBIDDEN',
    );
  }

  const department =
    input.department !== undefined
      ? String(input.department).trim()
      : existing.department;
  const fullName =
    input.fullName !== undefined ? String(input.fullName).trim() : existing.fullName;
  const roleTitle =
    input.roleTitle !== undefined ? String(input.roleTitle).trim() : existing.roleTitle;

  if (department.length < 2 || department.length > 100) {
    throw new HttpError(400, 'Department must be 2–100 characters.', 'INVALID_DEPARTMENT');
  }
  if (fullName.length < 2 || fullName.length > 120) {
    throw new HttpError(400, 'Teacher name must be 2–120 characters.', 'INVALID_NAME');
  }
  if (roleTitle.length < 2 || roleTitle.length > 120) {
    throw new HttpError(400, 'Role must be 2–120 characters.', 'INVALID_ROLE');
  }

  const subjects =
    input.subjects !== undefined
      ? sanitizeStringList(input.subjects, 12, 80)
      : existing.subjects;
  const qualifications =
    input.qualifications !== undefined
      ? sanitizeStringList(input.qualifications, 12, 120)
      : existing.qualifications;
  const sourceUrl =
    input.sourceUrl !== undefined
      ? validateSafeSourceUrl(input.sourceUrl)
      : existing.sourceUrl;
  const lastCheckedAt =
    input.lastCheckedAt !== undefined
      ? validateDateString(input.lastCheckedAt)
      : existing.lastCheckedAt;

  const updated = await repo.updateFaculty(
    facultyId,
    {
      department,
      fullName,
      roleTitle,
      subjects,
      qualifications,
      sourceUrl,
      lastCheckedAt,
      status: isModerator ? existing.status : 'pending',
      moderationNote: isModerator ? existing.moderationNote : null,
      moderatedBy: isModerator ? ctx.user.id : null,
      moderatedAt: isModerator ? new Date().toISOString() : null,
    },
    ctx.accessToken,
    isModerator,
  );
  return { ...updated, canEdit: true };
}

export async function deleteFacultyEntry(
  rawFacultyId: unknown,
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<void> {
  const ctx = requireAuth(authCtx);
  const facultyId = validateRecordId(rawFacultyId, 'faculty');
  const existing = await repo.getFacultyById(facultyId, ctx.accessToken);
  if (!existing) {
    throw new HttpError(404, 'Faculty entry not found.', 'NOT_FOUND');
  }

  const isModerator = ctx.user.isModerator;
  const isOwnDraft =
    ctx.user.staffSchoolIds.includes(existing.schoolId) &&
    existing.submittedBy === ctx.user.id &&
    (existing.status === 'pending' || existing.status === 'rejected');

  if (!isModerator && !isOwnDraft) {
    throw new HttpError(
      403,
      'You can only delete your own pending faculty drafts for your assigned school.',
      'FORBIDDEN',
    );
  }

  await repo.deleteFaculty(facultyId, ctx.accessToken, isModerator);
}

export async function getModerationQueue(
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<ModerationQueuePayload> {
  const ctx = requireModerator(authCtx);
  const [reviews, reports, pendingPhotoRows, faculty] = await Promise.all([
    repo.listPendingReviews(ctx.accessToken),
    repo.listOpenReports(ctx.accessToken),
    repo.listPendingPhotos(ctx.accessToken),
    repo.listPendingFaculty(ctx.accessToken),
  ]);

  const photos = await Promise.all(
    pendingPhotoRows.map((rec) =>
      toPublicPhotoView(rec, repo, ctx.user.id, ctx.accessToken),
    ),
  );

  return { reviews, reports, photos, faculty };
}

export interface ModerationActionInput {
  targetType: 'review' | 'report' | 'photo' | 'faculty';
  targetId: string;
  decision: 'approve' | 'reject' | 'dismiss' | 'remove_review';
  note?: string;
}

export async function executeModerationAction(
  input: ModerationActionInput,
  authCtx: AuthenticatedContext | null,
  repo: ContributionsRepository = defaultContributionsRepo,
): Promise<{ ok: true }> {
  const ctx = requireModerator(authCtx);
  const targetId = validateRecordId(input.targetId, input.targetType);
  const note =
    typeof input.note === 'string' && input.note.trim()
      ? input.note.trim().slice(0, 500)
      : null;
  const nowIso = new Date().toISOString();

  if (input.targetType === 'review') {
    if (input.decision !== 'approve' && input.decision !== 'reject') {
      throw new HttpError(400, 'Invalid review moderation decision.', 'INVALID_DECISION');
    }
    const existing = await repo.getReviewById(targetId, ctx.accessToken);
    if (!existing) throw new HttpError(404, 'Review not found.', 'NOT_FOUND');

    await repo.updateReview(
      targetId,
      {
        status: input.decision === 'approve' ? 'approved' : 'rejected',
        moderationNote: note,
        moderatedBy: ctx.user.id,
        moderatedAt: nowIso,
      },
      ctx.accessToken,
      true,
    );
    return { ok: true };
  }

  if (input.targetType === 'report') {
    if (input.decision !== 'dismiss' && input.decision !== 'remove_review') {
      throw new HttpError(400, 'Invalid report resolution decision.', 'INVALID_DECISION');
    }
    const report = await repo.getReportById(targetId, ctx.accessToken);
    if (!report) throw new HttpError(404, 'Report not found.', 'NOT_FOUND');

    if (input.decision === 'remove_review') {
      const review = await repo.getReviewById(report.reviewId, ctx.accessToken);
      if (review) {
        await repo.updateReview(
          review.id,
          {
            status: 'rejected',
            moderationNote: note ?? 'Removed after moderation review of a report.',
            moderatedBy: ctx.user.id,
            moderatedAt: nowIso,
          },
          ctx.accessToken,
          true,
        );
      }
      await repo.updateReportStatus(
        report.id,
        {
          status: 'resolved_removed',
          resolutionNote: note,
          resolvedBy: ctx.user.id,
          resolvedAt: nowIso,
        },
        ctx.accessToken,
      );
    } else {
      await repo.updateReportStatus(
        report.id,
        {
          status: 'dismissed',
          resolutionNote: note,
          resolvedBy: ctx.user.id,
          resolvedAt: nowIso,
        },
        ctx.accessToken,
      );
    }
    return { ok: true };
  }

  if (input.targetType === 'photo') {
    if (input.decision !== 'approve' && input.decision !== 'reject') {
      throw new HttpError(400, 'Invalid photo moderation decision.', 'INVALID_DECISION');
    }
    const photo = await repo.getPhotoById(targetId, ctx.accessToken);
    if (!photo) throw new HttpError(404, 'Photo not found.', 'NOT_FOUND');

    if (input.decision === 'reject') {
      await repo.updatePhotoRecord(
        photo.id,
        {
          status: 'rejected',
          moderationNote: note,
          moderatedBy: ctx.user.id,
          moderatedAt: nowIso,
        },
        ctx.accessToken,
      );
      return { ok: true };
    }

    // Approve: download pending bytes, guarantee metadata is stripped before publishing,
    // upload to public bucket, update DB record, and delete pending object (with rollback if DB fails)
    if (photo.storageBucket === PENDING_PHOTOS_BUCKET) {
      const pendingBytes = await repo.downloadStorageObject(
        PENDING_PHOTOS_BUCKET,
        photo.storagePath,
        ctx.accessToken,
      );
      const reSanitized = validateAndStripImageMetadata(pendingBytes, photo.mimeType);
      const publicPath = `${photo.userId}/${photo.schoolId}/${photo.id}.${reSanitized.extension}`;

      await repo.uploadStorageObject(
        PUBLIC_PHOTOS_BUCKET,
        publicPath,
        reSanitized.buffer,
        reSanitized.mimeType,
        ctx.accessToken,
        true,
      );

      try {
        await repo.updatePhotoRecord(
          photo.id,
          {
            status: 'approved',
            storageBucket: PUBLIC_PHOTOS_BUCKET,
            storagePath: publicPath,
            fileSizeBytes: reSanitized.sanitizedBytes,
            metadataStripped: true,
            moderationNote: note,
            moderatedBy: ctx.user.id,
            moderatedAt: nowIso,
          },
          ctx.accessToken,
        );
      } catch (dbErr) {
        // Roll back newly published public file if DB update failed
        await repo.deleteStorageObject(PUBLIC_PHOTOS_BUCKET, publicPath, ctx.accessToken, true);
        throw dbErr;
      }

      // Clean up private pending copy after public promotion succeeds
      await repo.deleteStorageObject(PENDING_PHOTOS_BUCKET, photo.storagePath, ctx.accessToken, true);
    } else {
      await repo.updatePhotoRecord(
        photo.id,
        {
          status: 'approved',
          moderationNote: note,
          moderatedBy: ctx.user.id,
          moderatedAt: nowIso,
        },
        ctx.accessToken,
      );
    }

    return { ok: true };
  }

  if (input.targetType === 'faculty') {
    if (input.decision !== 'approve' && input.decision !== 'reject') {
      throw new HttpError(400, 'Invalid faculty moderation decision.', 'INVALID_DECISION');
    }
    const entry = await repo.getFacultyById(targetId, ctx.accessToken);
    if (!entry) throw new HttpError(404, 'Faculty entry not found.', 'NOT_FOUND');

    await repo.updateFaculty(
      entry.id,
      {
        status: input.decision === 'approve' ? 'approved' : 'rejected',
        moderationNote: note,
        moderatedBy: ctx.user.id,
        moderatedAt: nowIso,
      },
      ctx.accessToken,
      true,
    );
    return { ok: true };
  }

  throw new HttpError(400, 'Unsupported moderation target.', 'INVALID_TARGET');
}

// ----------------------------------------------------------------------------
// In-memory Repository strictly for automated multi-user verification tests
// ----------------------------------------------------------------------------

export function createInMemoryContributionsRepository(options?: {
  failNextPhotoDbInsert?: boolean;
}): ContributionsRepository & {
  pendingStorage: Map<string, Buffer>;
  publicStorage: Map<string, Buffer>;
  failNextPhotoDbInsert: boolean;
} {
  const reviews = new Map<string, SchoolReview>();
  const reports = new Map<string, SchoolReviewReport>();
  const photos = new Map<string, StoredPhotoRecord>();
  const faculty = new Map<string, FacultyEntry>();
  const pendingStorage = new Map<string, Buffer>();
  const publicStorage = new Map<string, Buffer>();

  const repo = {
    pendingStorage,
    publicStorage,
    failNextPhotoDbInsert: Boolean(options?.failNextPhotoDbInsert),

    async listApprovedReviews(schoolId: string) {
      return Array.from(reviews.values())
        .filter((r) => r.schoolId === schoolId && r.status === 'approved')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    },
    async listApprovedReviewsPage(schoolId: string, offset: number, limit: number) {
      const all = Array.from(reviews.values())
        .filter((r) => r.schoolId === schoolId && r.status === 'approved')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
      return { items: all.slice(offset, offset + limit), totalCount: all.length };
    },
    async getApprovedRatingSummary(schoolId: string) {
      const all = Array.from(reviews.values()).filter(
        (r) => r.schoolId === schoolId && r.status === 'approved',
      );
      return computeRatingSummary(all);
    },
    async getUserReviewForSchool(schoolId: string, userId: string) {
      return (
        Array.from(reviews.values()).find(
          (r) => r.schoolId === schoolId && r.userId === userId,
        ) ?? null
      );
    },
    async getReviewById(reviewId: string) {
      return reviews.get(reviewId) ?? null;
    },
    async insertReview(input: {
      schoolId: string;
      userId: string;
      authorName: string;
      rating: number;
      body: string;
    }) {
      const dup = Array.from(reviews.values()).find(
        (r) => r.schoolId === input.schoolId && r.userId === input.userId,
      );
      if (dup) {
        throw new HttpError(409, 'Duplicate review for this school.', 'DUPLICATE_REVIEW');
      }
      const now = new Date().toISOString();
      const row: SchoolReview = {
        id: crypto.randomUUID(),
        schoolId: input.schoolId,
        userId: input.userId,
        authorName: input.authorName,
        rating: input.rating,
        body: input.body,
        status: 'pending',
        moderationNote: null,
        createdAt: now,
        updatedAt: now,
      };
      reviews.set(row.id, row);
      return { ...row };
    },
    async updateReview(
      reviewId: string,
      patch: {
        rating?: number;
        body?: string;
        status: ModerationStatus;
        moderationNote: string | null;
      },
    ) {
      const existing = reviews.get(reviewId);
      if (!existing) throw new HttpError(404, 'Not found', 'NOT_FOUND');
      const next: SchoolReview = {
        ...existing,
        rating: patch.rating ?? existing.rating,
        body: patch.body ?? existing.body,
        status: patch.status,
        moderationNote: patch.moderationNote,
        updatedAt: new Date().toISOString(),
      };
      reviews.set(reviewId, next);
      return { ...next };
    },
    async deleteReview(reviewId: string) {
      reviews.delete(reviewId);
    },

    async insertReviewReport(input: {
      reviewId: string;
      schoolId: string;
      reporterUserId: string;
      reason: ReviewReportReason;
      details: string | null;
    }) {
      const dup = Array.from(reports.values()).find(
        (r) =>
          r.reviewId === input.reviewId && r.reporterUserId === input.reporterUserId,
      );
      if (dup) {
        throw new HttpError(409, 'Already reported.', 'DUPLICATE_REPORT');
      }
      const row: SchoolReviewReport = {
        id: crypto.randomUUID(),
        reviewId: input.reviewId,
        schoolId: input.schoolId,
        reporterUserId: input.reporterUserId,
        reason: input.reason,
        details: input.details,
        status: 'open',
        resolutionNote: null,
        createdAt: new Date().toISOString(),
      };
      reports.set(row.id, row);
      return { ...row };
    },
    async getReportById(reportId: string) {
      return reports.get(reportId) ?? null;
    },
    async updateReportStatus(
      reportId: string,
      patch: { status: ReviewReportStatus; resolutionNote: string | null },
    ) {
      const existing = reports.get(reportId);
      if (!existing) throw new HttpError(404, 'Not found', 'NOT_FOUND');
      const next: SchoolReviewReport = {
        ...existing,
        status: patch.status,
        resolutionNote: patch.resolutionNote,
      };
      reports.set(reportId, next);
      return { ...next };
    },

    async listApprovedPhotos(schoolId: string) {
      return Array.from(photos.values())
        .filter((p) => p.schoolId === schoolId && p.status === 'approved')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    },
    async listApprovedPhotosPage(schoolId: string, offset: number, limit: number) {
      const all = Array.from(photos.values())
        .filter((p) => p.schoolId === schoolId && p.status === 'approved')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
      return { items: all.slice(offset, offset + limit), totalCount: all.length };
    },
    async listUserPhotosForSchool(schoolId: string, userId: string) {
      return Array.from(photos.values()).filter(
        (p) => p.schoolId === schoolId && p.userId === userId,
      );
    },
    async getPhotoById(photoId: string) {
      return photos.get(photoId) ?? null;
    },
    async uploadStorageObject(
      bucket: 'school-photos-pending' | 'school-photos-public',
      path: string,
      buffer: Buffer,
    ) {
      const target = bucket === PENDING_PHOTOS_BUCKET ? pendingStorage : publicStorage;
      target.set(path, Buffer.from(buffer));
    },
    async downloadStorageObject(
      bucket: 'school-photos-pending' | 'school-photos-public',
      path: string,
    ) {
      const target = bucket === PENDING_PHOTOS_BUCKET ? pendingStorage : publicStorage;
      const found = target.get(path);
      if (!found) throw new HttpError(404, 'Storage object missing', 'STORAGE_MISSING');
      return Buffer.from(found);
    },
    async deleteStorageObject(
      bucket: 'school-photos-pending' | 'school-photos-public',
      path: string,
    ) {
      const target = bucket === PENDING_PHOTOS_BUCKET ? pendingStorage : publicStorage;
      target.delete(path);
    },
    async getSignedPendingPhotoUrl(path: string) {
      return `https://signed.local/${PENDING_PHOTOS_BUCKET}/${path}?token=test`;
    },
    getPublicPhotoUrl(path: string) {
      return `https://public.local/${PUBLIC_PHOTOS_BUCKET}/${path}`;
    },
    async insertPhotoRecord(record: Omit<StoredPhotoRecord, 'createdAt' | 'updatedAt'>) {
      if (repo.failNextPhotoDbInsert) {
        repo.failNextPhotoDbInsert = false;
        throw new HttpError(500, 'Simulated DB insert failure', 'DB_SIMULATED_FAILURE');
      }
      const now = new Date().toISOString();
      const row: StoredPhotoRecord = { ...record, createdAt: now, updatedAt: now };
      photos.set(row.id, row);
      return { ...row };
    },
    async updatePhotoRecord(
      photoId: string,
      patch: {
        status: ModerationStatus;
        storageBucket?: 'school-photos-pending' | 'school-photos-public';
        storagePath?: string;
        fileSizeBytes?: number;
        metadataStripped?: boolean;
        moderationNote: string | null;
        moderatedBy: string;
        moderatedAt: string;
      },
    ) {
      const existing = photos.get(photoId);
      if (!existing) throw new HttpError(404, 'Not found', 'NOT_FOUND');
      const next: StoredPhotoRecord = {
        ...existing,
        status: patch.status,
        storageBucket: patch.storageBucket ?? existing.storageBucket,
        storagePath: patch.storagePath ?? existing.storagePath,
        fileSizeBytes: patch.fileSizeBytes ?? existing.fileSizeBytes,
        metadataStripped: patch.metadataStripped ?? existing.metadataStripped,
        moderationNote: patch.moderationNote,
        moderatedBy: patch.moderatedBy,
        moderatedAt: patch.moderatedAt,
        updatedAt: new Date().toISOString(),
      };
      photos.set(photoId, next);
      return { ...next };
    },
    async deletePhotoRecord(photoId: string) {
      photos.delete(photoId);
    },

    async listApprovedFaculty(schoolId: string) {
      return Array.from(faculty.values())
        .filter((f) => f.schoolId === schoolId && f.status === 'approved')
        .sort(
          (a, b) =>
            a.department.localeCompare(b.department) ||
            a.fullName.localeCompare(b.fullName) ||
            a.id.localeCompare(b.id),
        );
    },
    async listApprovedFacultyPage(schoolId: string, offset: number, limit: number) {
      const all = Array.from(faculty.values())
        .filter((f) => f.schoolId === schoolId && f.status === 'approved')
        .sort(
          (a, b) =>
            a.department.localeCompare(b.department) ||
            a.fullName.localeCompare(b.fullName) ||
            a.id.localeCompare(b.id),
        );
      return { items: all.slice(offset, offset + limit), totalCount: all.length };
    },
    async listSchoolFacultyDrafts(schoolId: string) {
      return Array.from(faculty.values()).filter(
        (f) =>
          f.schoolId === schoolId &&
          (f.status === 'pending' || f.status === 'rejected'),
      );
    },
    async getFacultyById(facultyId: string) {
      return faculty.get(facultyId) ?? null;
    },
    async insertFaculty(input: {
      schoolId: string;
      department: string;
      fullName: string;
      roleTitle: string;
      subjects: string[];
      qualifications: string[];
      sourceUrl: string;
      lastCheckedAt: string;
      status: ModerationStatus;
      submittedBy: string;
    }) {
      const now = new Date().toISOString();
      const row: FacultyEntry = {
        id: crypto.randomUUID(),
        schoolId: input.schoolId,
        department: input.department,
        fullName: input.fullName,
        roleTitle: input.roleTitle,
        subjects: [...input.subjects],
        qualifications: [...input.qualifications],
        sourceUrl: input.sourceUrl,
        lastCheckedAt: input.lastCheckedAt,
        status: input.status,
        submittedBy: input.submittedBy,
        moderationNote: null,
        createdAt: now,
        updatedAt: now,
      };
      faculty.set(row.id, row);
      return { ...row };
    },
    async updateFaculty(
      facultyId: string,
      patch: Partial<{
        department: string;
        fullName: string;
        roleTitle: string;
        subjects: string[];
        qualifications: string[];
        sourceUrl: string;
        lastCheckedAt: string;
        status: ModerationStatus;
        moderationNote: string | null;
      }>,
    ) {
      const existing = faculty.get(facultyId);
      if (!existing) throw new HttpError(404, 'Not found', 'NOT_FOUND');
      const next: FacultyEntry = {
        ...existing,
        department: patch.department ?? existing.department,
        fullName: patch.fullName ?? existing.fullName,
        roleTitle: patch.roleTitle ?? existing.roleTitle,
        subjects: patch.subjects ? [...patch.subjects] : existing.subjects,
        qualifications: patch.qualifications
          ? [...patch.qualifications]
          : existing.qualifications,
        sourceUrl: patch.sourceUrl ?? existing.sourceUrl,
        lastCheckedAt: patch.lastCheckedAt ?? existing.lastCheckedAt,
        status: patch.status ?? existing.status,
        moderationNote:
          patch.moderationNote !== undefined
            ? patch.moderationNote
            : existing.moderationNote,
        updatedAt: new Date().toISOString(),
      };
      faculty.set(facultyId, next);
      return { ...next };
    },
    async deleteFaculty(facultyId: string) {
      faculty.delete(facultyId);
    },

    async listPendingReviews() {
      return Array.from(reviews.values()).filter((r) => r.status === 'pending');
    },
    async listOpenReports() {
      return Array.from(reports.values())
        .filter((r) => r.status === 'open')
        .map((r) => ({ ...r, review: reviews.get(r.reviewId) ?? null }));
    },
    async listPendingPhotos() {
      return Array.from(photos.values()).filter((p) => p.status === 'pending');
    },
    async listPendingFaculty() {
      return Array.from(faculty.values()).filter((f) => f.status === 'pending');
    },
  };

  return repo;
}
