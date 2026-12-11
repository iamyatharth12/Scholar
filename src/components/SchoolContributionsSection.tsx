import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ContributionsApiError,
  createFacultySubmission,
  deleteFacultySubmission,
  deleteSchoolPhoto,
  deleteSchoolReview,
  fetchSchoolFacultyBatch,
  fetchSchoolPhotosBatch,
  fetchSchoolReviewsBatch,
  reportSchoolReview,
  submitSchoolReview,
  updateFacultySubmission,
  updateSchoolReview,
  uploadSchoolPhoto,
} from '../api/contributionsApi';
import type {
  AuthUser,
  FacultyDepartmentGroup,
  FacultyEntry,
  ModerationStatus,
  ReviewReportReason,
  SchoolPhoto,
  SchoolRatingSummary,
  SchoolReview,
} from '../types/contributions';

export type ProfileSectionTab = 'overview' | 'reviews' | 'photos' | 'faculty';
export type ContributionSectionKey = Exclude<ProfileSectionTab, 'overview'>;

interface SchoolContributionsSectionProps {
  schoolId: string;
  schoolName: string;
  activeSection: ProfileSectionTab;
  user: AuthUser | null;
  authLoading?: boolean;
  onRequireLogin: () => void;
  onNotify: (message: string) => void;
  onReviewsSummary?: (summary: SchoolRatingSummary) => void;
  onSectionCount?: (section: ContributionSectionKey, totalCount: number) => void;
}

interface ReviewsSectionState {
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  items: SchoolReview[];
  totalCount: number;
  hasMore: boolean;
  nextOffset: number | null;
  ratingSummary: SchoolRatingSummary;
  ownReview: SchoolReview | null;
}

interface PhotosSectionState {
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  items: SchoolPhoto[];
  totalCount: number;
  hasMore: boolean;
  nextOffset: number | null;
  ownPhotos: SchoolPhoto[];
}

interface FacultySectionState {
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  items: FacultyEntry[];
  totalCount: number;
  hasMore: boolean;
  nextOffset: number | null;
  ownFacultyDrafts: FacultyEntry[];
  canSubmitFaculty: boolean;
  isModerator: boolean;
  isSchoolStaff: boolean;
}

const REVIEWS_BATCH_SIZE = 6;
const PHOTOS_BATCH_SIZE = 6;
const FACULTY_BATCH_SIZE = 10;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function createEmptyReviewsState(): ReviewsSectionState {
  return {
    loaded: false,
    loading: false,
    loadingMore: false,
    error: null,
    items: [],
    totalCount: 0,
    hasMore: false,
    nextOffset: null,
    ratingSummary: { averageRating: null, reviewCount: 0 },
    ownReview: null,
  };
}

function createEmptyPhotosState(): PhotosSectionState {
  return {
    loaded: false,
    loading: false,
    loadingMore: false,
    error: null,
    items: [],
    totalCount: 0,
    hasMore: false,
    nextOffset: null,
    ownPhotos: [],
  };
}

function createEmptyFacultyState(): FacultySectionState {
  return {
    loaded: false,
    loading: false,
    loadingMore: false,
    error: null,
    items: [],
    totalCount: 0,
    hasMore: false,
    nextOffset: null,
    ownFacultyDrafts: [],
    canSubmitFaculty: false,
    isModerator: false,
    isSchoolStaff: false,
  };
}

function appendUniqueById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

function groupFacultyByDepartment(entries: FacultyEntry[]): FacultyDepartmentGroup[] {
  const byDept = new Map<string, FacultyEntry[]>();
  for (const entry of entries) {
    const dept = entry.department.trim() || 'General';
    const list = byDept.get(dept);
    if (list) {
      list.push(entry);
    } else {
      byDept.set(dept, [entry]);
    }
  }
  return Array.from(byDept.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([department, groupEntries]) => ({
      department,
      entries: groupEntries.sort(
        (a, b) => a.fullName.localeCompare(b.fullName) || a.id.localeCompare(b.id),
      ),
    }));
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function statusLabel(status: ModerationStatus): string {
  if (status === 'approved') return 'Published';
  if (status === 'rejected') return 'Not approved';
  return 'Pending review';
}

function statusTextClass(status: ModerationStatus): string {
  if (status === 'approved') return 'text-emerald-700';
  if (status === 'rejected') return 'text-light-error';
  return 'text-amber-700';
}

function renderStars(rating: number): React.ReactNode {
  return (
    <span className="inline-flex items-center gap-0.5 text-amber-600" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span
          key={star}
          className="material-symbols-outlined text-[16px]"
          style={
            star <= Math.round(rating)
              ? { fontVariationSettings: "'FILL' 1" }
              : undefined
          }
          aria-hidden="true"
        >
          star
        </span>
      ))}
    </span>
  );
}

export const SchoolContributionsSection: React.FC<SchoolContributionsSectionProps> = ({
  schoolId,
  schoolName,
  activeSection,
  user,
  authLoading = false,
  onRequireLogin,
  onNotify,
  onReviewsSummary,
  onSectionCount,
}) => {
  const [reviewsState, setReviewsState] = useState<ReviewsSectionState>(createEmptyReviewsState);
  const [photosState, setPhotosState] = useState<PhotosSectionState>(createEmptyPhotosState);
  const [facultyState, setFacultyState] = useState<FacultySectionState>(createEmptyFacultyState);

  const [reviewsReloadTick, setReviewsReloadTick] = useState(0);
  const [photosReloadTick, setPhotosReloadTick] = useState(0);
  const [facultyReloadTick, setFacultyReloadTick] = useState(0);

  // Review form state
  const [rating, setRating] = useState<number>(5);
  const [reviewBody, setReviewBody] = useState('');
  const [editingReview, setEditingReview] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Report form state
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<ReviewReportReason>('inaccurate');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  // Photo upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ url: string; caption: string } | null>(null);

  // Faculty form state
  const [facultyFormOpen, setFacultyFormOpen] = useState(false);
  const [editingFacultyId, setEditingFacultyId] = useState<string | null>(null);
  const [facultyDept, setFacultyDept] = useState('');
  const [facultyName, setFacultyName] = useState('');
  const [facultyRole, setFacultyRole] = useState('');
  const [facultySubjects, setFacultySubjects] = useState('');
  const [facultyQualifications, setFacultyQualifications] = useState('');
  const [facultySourceUrl, setFacultySourceUrl] = useState('');
  const [facultyLastChecked, setFacultyLastChecked] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [facultyPublishNow, setFacultyPublishNow] = useState(true);
  const [facultyBusy, setFacultyBusy] = useState(false);
  const [facultyError, setFacultyError] = useState<string | null>(null);

  // Reset all section states when switching schools or user identity changes
  useEffect(() => {
    setReviewsState(createEmptyReviewsState());
    setPhotosState(createEmptyPhotosState());
    setFacultyState(createEmptyFacultyState());
    setEditingReview(false);
    setReviewError(null);
    setReportingReviewId(null);
    setPhotoError(null);
    setFacultyFormOpen(false);
    setEditingFacultyId(null);
    setFacultyError(null);
  }, [schoolId, user?.id]);

  // 1. On-demand Reviews initial batch (fires ONLY when Reviews tab is active and session check completed)
  useEffect(() => {
    if (activeSection !== 'reviews' || authLoading) return;
    if (reviewsState.loaded && reviewsReloadTick === 0) return;

    const controller = new AbortController();
    setReviewsState((prev) => ({ ...prev, loading: true, error: null }));

    fetchSchoolReviewsBatch(schoolId, 0, REVIEWS_BATCH_SIZE, controller.signal)
      .then((payload) => {
        setReviewsState({
          loaded: true,
          loading: false,
          loadingMore: false,
          error: null,
          items: payload.items,
          totalCount: payload.totalCount,
          hasMore: payload.hasMore,
          nextOffset: payload.nextOffset,
          ratingSummary: payload.ratingSummary,
          ownReview: payload.ownReview,
        });
        setReviewsReloadTick(0);
        onReviewsSummary?.(payload.ratingSummary);
        onSectionCount?.('reviews', payload.totalCount);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setReviewsState((prev) => ({
          ...prev,
          loading: false,
          error:
            err instanceof ContributionsApiError
              ? err.message
              : 'Could not load school reviews.',
        }));
      });

    return () => controller.abort();
  }, [
    activeSection,
    authLoading,
    schoolId,
    user?.id,
    reviewsState.loaded,
    reviewsReloadTick,
    onReviewsSummary,
    onSectionCount,
  ]);

  // 2. On-demand Photos initial batch (fires ONLY when Photos tab is active and session check completed)
  useEffect(() => {
    if (activeSection !== 'photos' || authLoading) return;
    if (photosState.loaded && photosReloadTick === 0) return;

    const controller = new AbortController();
    setPhotosState((prev) => ({ ...prev, loading: true, error: null }));

    fetchSchoolPhotosBatch(schoolId, 0, PHOTOS_BATCH_SIZE, controller.signal)
      .then((payload) => {
        setPhotosState({
          loaded: true,
          loading: false,
          loadingMore: false,
          error: null,
          items: payload.items,
          totalCount: payload.totalCount,
          hasMore: payload.hasMore,
          nextOffset: payload.nextOffset,
          ownPhotos: payload.ownPhotos,
        });
        setPhotosReloadTick(0);
        onSectionCount?.('photos', payload.totalCount);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setPhotosState((prev) => ({
          ...prev,
          loading: false,
          error:
            err instanceof ContributionsApiError
              ? err.message
              : 'Could not load campus photos.',
        }));
      });

    return () => controller.abort();
  }, [
    activeSection,
    authLoading,
    schoolId,
    user?.id,
    photosState.loaded,
    photosReloadTick,
    onSectionCount,
  ]);

  // 3. On-demand Faculty initial batch (fires ONLY when Faculty tab is active and session check completed)
  useEffect(() => {
    if (activeSection !== 'faculty' || authLoading) return;
    if (facultyState.loaded && facultyReloadTick === 0) return;

    const controller = new AbortController();
    setFacultyState((prev) => ({ ...prev, loading: true, error: null }));

    fetchSchoolFacultyBatch(schoolId, 0, FACULTY_BATCH_SIZE, controller.signal)
      .then((payload) => {
        setFacultyState({
          loaded: true,
          loading: false,
          loadingMore: false,
          error: null,
          items: payload.items,
          totalCount: payload.totalCount,
          hasMore: payload.hasMore,
          nextOffset: payload.nextOffset,
          ownFacultyDrafts: payload.ownFacultyDrafts,
          canSubmitFaculty: payload.canSubmitFaculty,
          isModerator: payload.isModerator,
          isSchoolStaff: payload.isSchoolStaff,
        });
        setFacultyReloadTick(0);
        onSectionCount?.('faculty', payload.totalCount);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setFacultyState((prev) => ({
          ...prev,
          loading: false,
          error:
            err instanceof ContributionsApiError
              ? err.message
              : 'Could not load faculty directory.',
        }));
      });

    return () => controller.abort();
  }, [
    activeSection,
    authLoading,
    schoolId,
    user?.id,
    facultyState.loaded,
    facultyReloadTick,
    onSectionCount,
  ]);

  const reloadReviews = useCallback(() => {
    setReviewsReloadTick((t) => t + 1);
  }, []);

  const reloadPhotos = useCallback(() => {
    setPhotosReloadTick((t) => t + 1);
  }, []);

  const reloadFaculty = useCallback(() => {
    setFacultyReloadTick((t) => t + 1);
  }, []);

  const handleLoadMoreReviews = async () => {
    if (reviewsState.loadingMore || !reviewsState.hasMore || reviewsState.nextOffset === null) {
      return;
    }
    setReviewsState((prev) => ({ ...prev, loadingMore: true, error: null }));
    try {
      const payload = await fetchSchoolReviewsBatch(
        schoolId,
        reviewsState.nextOffset,
        REVIEWS_BATCH_SIZE,
      );
      setReviewsState((prev) => ({
        ...prev,
        loadingMore: false,
        items: appendUniqueById(prev.items, payload.items),
        totalCount: payload.totalCount,
        hasMore: payload.hasMore,
        nextOffset: payload.nextOffset,
        ratingSummary: payload.ratingSummary,
        ownReview: payload.ownReview ?? prev.ownReview,
      }));
      onReviewsSummary?.(payload.ratingSummary);
      onSectionCount?.('reviews', payload.totalCount);
    } catch (err) {
      setReviewsState((prev) => ({
        ...prev,
        loadingMore: false,
        error:
          err instanceof ContributionsApiError
            ? err.message
            : 'Could not load more reviews.',
      }));
    }
  };

  const handleLoadMorePhotos = async () => {
    if (photosState.loadingMore || !photosState.hasMore || photosState.nextOffset === null) {
      return;
    }
    setPhotosState((prev) => ({ ...prev, loadingMore: true, error: null }));
    try {
      const payload = await fetchSchoolPhotosBatch(
        schoolId,
        photosState.nextOffset,
        PHOTOS_BATCH_SIZE,
      );
      setPhotosState((prev) => ({
        ...prev,
        loadingMore: false,
        items: appendUniqueById(prev.items, payload.items),
        totalCount: payload.totalCount,
        hasMore: payload.hasMore,
        nextOffset: payload.nextOffset,
      }));
      onSectionCount?.('photos', payload.totalCount);
    } catch (err) {
      setPhotosState((prev) => ({
        ...prev,
        loadingMore: false,
        error:
          err instanceof ContributionsApiError
            ? err.message
            : 'Could not load more photos.',
      }));
    }
  };

  const handleLoadMoreFaculty = async () => {
    if (facultyState.loadingMore || !facultyState.hasMore || facultyState.nextOffset === null) {
      return;
    }
    setFacultyState((prev) => ({ ...prev, loadingMore: true, error: null }));
    try {
      const payload = await fetchSchoolFacultyBatch(
        schoolId,
        facultyState.nextOffset,
        FACULTY_BATCH_SIZE,
      );
      setFacultyState((prev) => ({
        ...prev,
        loadingMore: false,
        items: appendUniqueById(prev.items, payload.items),
        totalCount: payload.totalCount,
        hasMore: payload.hasMore,
        nextOffset: payload.nextOffset,
      }));
      onSectionCount?.('faculty', payload.totalCount);
    } catch (err) {
      setFacultyState((prev) => ({
        ...prev,
        loadingMore: false,
        error:
          err instanceof ContributionsApiError
            ? err.message
            : 'Could not load more faculty entries.',
      }));
    }
  };

  const ownPendingOrRejectedPhotos = useMemo(
    () => photosState.ownPhotos.filter((p) => p.status !== 'approved'),
    [photosState.ownPhotos],
  );

  const facultyGroups = useMemo(
    () => groupFacultyByDepartment(facultyState.items),
    [facultyState.items],
  );

  // Stay silent when Overview tab is selected (keeps already-loaded sections cached in state)
  if (activeSection === 'overview') {
    return null;
  }

  // ---------------- Review handlers ----------------
  const startEditReview = () => {
    if (!reviewsState.ownReview) return;
    setRating(reviewsState.ownReview.rating);
    setReviewBody(reviewsState.ownReview.body);
    setReviewError(null);
    setEditingReview(true);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewError(null);
    const trimmed = reviewBody.trim();
    if (trimmed.length < 10) {
      setReviewError('Please write at least 10 characters in your review.');
      return;
    }
    setReviewBusy(true);
    try {
      if (editingReview && reviewsState.ownReview) {
        await updateSchoolReview({
          reviewId: reviewsState.ownReview.id,
          rating,
          body: trimmed,
        });
        setEditingReview(false);
        onNotify('Review updated and sent for moderation.');
      } else {
        await submitSchoolReview({
          schoolId,
          rating,
          body: trimmed,
        });
        setReviewBody('');
        setRating(5);
        onNotify('Review submitted and pending moderation.');
      }
      reloadReviews();
    } catch (err) {
      setReviewError(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not save your review.',
      );
    } finally {
      setReviewBusy(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    setReviewBusy(true);
    setReviewError(null);
    try {
      await deleteSchoolReview(reviewId);
      setEditingReview(false);
      setReviewBody('');
      onNotify('Your review has been deleted.');
      reloadReviews();
    } catch (err) {
      setReviewError(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not delete your review.',
      );
    } finally {
      setReviewBusy(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingReviewId) return;
    setReportBusy(true);
    try {
      await reportSchoolReview({
        reviewId: reportingReviewId,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setReportingReviewId(null);
      setReportDetails('');
      onNotify('Review reported to moderators.');
    } catch (err) {
      onNotify(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not submit report.',
      );
    } finally {
      setReportBusy(false);
    }
  };

  // ---------------- Photo handlers ----------------
  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!ALLOWED_TYPES.has(file.type)) {
      setPhotoError('Unsupported format. Choose a JPEG, PNG, or WebP photo.');
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError('Photo is larger than 5 MB. Please choose a smaller image.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handlePhotoUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhotoError(null);
    if (!selectedFile) {
      setPhotoError('Please choose a campus photo first.');
      return;
    }
    if (!permissionConfirmed) {
      setPhotoError(
        'Please confirm you have permission to share this photo and that it avoids identifiable students.',
      );
      return;
    }

    setPhotoBusy(true);
    setUploadProgress(5);
    try {
      await uploadSchoolPhoto({
        schoolId,
        file: selectedFile,
        caption: photoCaption.trim() || undefined,
        permissionConfirmed: true,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setSelectedFile(null);
      setPhotoCaption('');
      setPermissionConfirmed(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onNotify('Photo uploaded. Status: Pending review.');
      reloadPhotos();
    } catch (err) {
      setPhotoError(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not upload photo.',
      );
    } finally {
      setPhotoBusy(false);
      window.setTimeout(() => setUploadProgress(null), 500);
    }
  };

  const handleRemovePhoto = async (photoId: string) => {
    setDeletingPhotoId(photoId);
    setPhotoError(null);
    try {
      await deleteSchoolPhoto(photoId);
      onNotify('Photo removed.');
      reloadPhotos();
    } catch (err) {
      setPhotoError(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not remove photo.',
      );
    } finally {
      setDeletingPhotoId(null);
    }
  };

  // ---------------- Faculty handlers ----------------
  const resetFacultyForm = () => {
    setEditingFacultyId(null);
    setFacultyDept('');
    setFacultyName('');
    setFacultyRole('');
    setFacultySubjects('');
    setFacultyQualifications('');
    setFacultySourceUrl('');
    setFacultyLastChecked(new Date().toISOString().slice(0, 10));
    setFacultyPublishNow(Boolean(facultyState.isModerator));
    setFacultyError(null);
    setFacultyFormOpen(false);
  };

  const openEditFaculty = (entry: FacultyEntry) => {
    setEditingFacultyId(entry.id);
    setFacultyDept(entry.department);
    setFacultyName(entry.fullName);
    setFacultyRole(entry.roleTitle);
    setFacultySubjects(entry.subjects.join(', '));
    setFacultyQualifications(entry.qualifications.join('; '));
    setFacultySourceUrl(entry.sourceUrl);
    setFacultyLastChecked(entry.lastCheckedAt);
    setFacultyError(null);
    setFacultyFormOpen(true);
  };

  const handleFacultySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFacultyError(null);

    const subjects = facultySubjects
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const qualifications = facultyQualifications
      .split(/[;\n,]/)
      .map((q) => q.trim())
      .filter(Boolean);

    setFacultyBusy(true);
    try {
      if (editingFacultyId) {
        await updateFacultySubmission({
          facultyId: editingFacultyId,
          department: facultyDept.trim(),
          fullName: facultyName.trim(),
          roleTitle: facultyRole.trim(),
          subjects,
          qualifications,
          sourceUrl: facultySourceUrl.trim(),
          lastCheckedAt: facultyLastChecked,
        });
        onNotify('Faculty entry updated.');
      } else {
        await createFacultySubmission({
          schoolId,
          department: facultyDept.trim(),
          fullName: facultyName.trim(),
          roleTitle: facultyRole.trim(),
          subjects,
          qualifications,
          sourceUrl: facultySourceUrl.trim(),
          lastCheckedAt: facultyLastChecked,
          publishImmediately: facultyState.isModerator ? facultyPublishNow : false,
        });
        onNotify(
          facultyState.isModerator && facultyPublishNow
            ? 'Faculty entry published to directory.'
            : 'Faculty update submitted for moderation.',
        );
      }
      resetFacultyForm();
      reloadFaculty();
    } catch (err) {
      setFacultyError(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not save faculty entry.',
      );
    } finally {
      setFacultyBusy(false);
    }
  };

  const handleDeleteFaculty = async (facultyId: string) => {
    setFacultyBusy(true);
    try {
      await deleteFacultySubmission(facultyId);
      onNotify('Faculty entry removed.');
      reloadFaculty();
    } catch (err) {
      setFacultyError(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not delete faculty entry.',
      );
    } finally {
      setFacultyBusy(false);
    }
  };

  // =========================================================================
  // 1. RATINGS & REVIEWS SECTION
  // =========================================================================
  if (activeSection === 'reviews') {
    if (reviewsState.loading && !reviewsState.loaded) {
      return (
        <div className="py-6 flex flex-col gap-3 animate-pulse" aria-busy="true">
          <div className="h-5 w-44 rounded bg-light-surface-container" />
          <div className="h-20 w-full rounded-[14px] bg-light-surface-container-low" />
          <div className="h-20 w-full rounded-[14px] bg-light-surface-container-low" />
        </div>
      );
    }

    if (reviewsState.error && !reviewsState.loaded) {
      return (
        <div role="alert" className="py-6 flex flex-col items-start gap-2.5">
          <p className="font-body text-body-md text-light-error">{reviewsState.error}</p>
          <button
            type="button"
            onClick={reloadReviews}
            className="px-3.5 py-2 rounded-[12px] border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            Try again
          </button>
        </div>
      );
    }

    const { ratingSummary, items: reviews, ownReview, totalCount, hasMore, loadingMore } = reviewsState;
    const remainingCount = Math.max(0, totalCount - reviews.length);
    const showComposer = Boolean(user) && (!ownReview || editingReview);

    return (
      <section aria-label="Ratings and reviews" className="flex flex-col gap-5">
        {/* Aggregate approved rating summary */}
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-light-outline-variant/60">
          {ratingSummary.reviewCount > 0 && ratingSummary.averageRating !== null ? (
            <div className="flex items-center gap-2.5">
              <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                {ratingSummary.averageRating.toFixed(1)}
              </span>
              {renderStars(ratingSummary.averageRating)}
              <span className="font-body text-body-md text-light-on-surface-variant tabular-nums">
                · {ratingSummary.reviewCount}{' '}
                {ratingSummary.reviewCount === 1 ? 'approved review' : 'approved reviews'}
              </span>
            </div>
          ) : (
            <p className="font-body text-body-md text-light-on-surface-variant">
              No reviews yet
            </p>
          )}
          <span className="font-label text-label-sm text-light-on-surface-variant">
            Only approved reviews count toward the rating
          </span>
        </div>

        {/* Sign-in gate or user's own review status / form */}
        {authLoading && !user ? (
          <div className="py-3 px-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/70">
            <p className="font-body text-body-md text-light-on-surface-variant">
              Checking your session…
            </p>
          </div>
        ) : !user ? (
          <div className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/70">
            <p className="font-body text-body-md text-light-on-surface-variant">
              Sign in to write a review.
            </p>
            <button
              type="button"
              onClick={onRequireLogin}
              className="px-4 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95 whitespace-nowrap"
            >
              Sign in
            </button>
          </div>
        ) : ownReview && !editingReview ? (
          <div className="py-3.5 px-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/70 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-label text-label-sm">
                <span className="text-light-on-surface">Your review</span>
                <span aria-hidden="true">·</span>
                <span className={statusTextClass(ownReview.status)}>
                  {statusLabel(ownReview.status)}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={startEditReview}
                  className="font-label text-label-sm text-light-primary underline underline-offset-4 hover:opacity-80"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={reviewBusy}
                  onClick={() => handleDeleteReview(ownReview.id)}
                  className="font-label text-label-sm text-light-error hover:opacity-80 disabled:opacity-50"
                >
                  Delete
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {renderStars(ownReview.rating)}
              <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
                {ownReview.rating}/5 · Updated {formatDate(ownReview.updatedAt)}
              </span>
            </div>
            <p className="font-body text-body-md text-light-on-surface leading-relaxed">
              {ownReview.body}
            </p>
            {ownReview.moderationNote && (
              <p className="font-body text-label-sm text-light-on-surface-variant">
                Moderator note: {ownReview.moderationNote}
              </p>
            )}
          </div>
        ) : showComposer ? (
          <form onSubmit={handleReviewSubmit} className="flex flex-col gap-3 pb-4 border-b border-light-outline-variant/60">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-label text-label-md text-light-on-surface">
                {editingReview ? 'Edit your review' : 'Write a review'}
              </h3>
              {editingReview && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingReview(false);
                    setReviewError(null);
                  }}
                  className="font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="flex items-center gap-1" role="group" aria-label="Select star rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
                  aria-pressed={rating === star}
                  onClick={() => setRating(star)}
                  className="w-10 h-10 rounded-[10px] flex items-center justify-center hover:bg-mint-glass/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                >
                  <span
                    className={`material-symbols-outlined text-[24px] ${
                      star <= rating ? 'text-amber-500' : 'text-light-outline'
                    }`}
                    style={
                      star <= rating ? { fontVariationSettings: "'FILL' 1" } : undefined
                    }
                    aria-hidden="true"
                  >
                    star
                  </span>
                </button>
              ))}
              <span className="ml-2 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                {rating} / 5
              </span>
            </div>

            <label className="flex flex-col gap-1">
              <span className="sr-only">Written review</span>
              <textarea
                rows={3}
                maxLength={2000}
                value={reviewBody}
                onChange={(e) => setReviewBody(e.target.value)}
                placeholder="Share your experience with academics, teaching quality, or campus life (minimum 10 characters)…"
                className="w-full px-3.5 py-2.5 rounded-[14px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
              />
            </label>

            {reviewError && (
              <p role="alert" className="font-body text-label-sm text-light-error">
                {reviewError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-body text-label-sm text-light-on-surface-variant">
                {editingReview
                  ? 'Edited reviews return to moderation before appearing publicly.'
                  : 'One review per account per school. New reviews are checked by moderators.'}
              </span>
              <button
                type="submit"
                disabled={reviewBusy}
                className="px-4 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
              >
                {reviewBusy
                  ? 'Saving…'
                  : editingReview
                    ? 'Save and resubmit'
                    : 'Submit review'}
              </button>
            </div>
          </form>
        ) : null}

        {/* Published reviews list */}
        {reviews.length === 0 ? (
          <p className="font-body text-body-md text-light-on-surface-variant py-2">
            No published reviews for {schoolName} yet.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col divide-y divide-light-outline-variant/60">
              {reviews.map((rev) => (
                <li key={rev.id} className="py-3.5 first:pt-0 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-label-sm">
                      <span className="font-label text-light-on-surface">{rev.authorName}</span>
                      <span aria-hidden="true" className="text-light-on-surface-variant">·</span>
                      {renderStars(rev.rating)}
                      <span aria-hidden="true" className="text-light-on-surface-variant">·</span>
                      <span className="font-body text-light-on-surface-variant tabular-nums">
                        {formatDate(rev.createdAt)}
                      </span>
                    </div>
                    {user && !rev.isOwn && (
                      <button
                        type="button"
                        onClick={() => {
                          setReportingReviewId(
                            reportingReviewId === rev.id ? null : rev.id,
                          );
                          setReportReason('inaccurate');
                          setReportDetails('');
                        }}
                        className="font-label text-label-sm text-light-on-surface-variant hover:text-light-error"
                      >
                        Report
                      </button>
                    )}
                  </div>

                  <p className="font-body text-body-md text-light-on-surface leading-relaxed">
                    {rev.body}
                  </p>

                  {reportingReviewId === rev.id && (
                    <form
                      onSubmit={handleReportSubmit}
                      className="mt-2 p-3 rounded-[14px] bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="font-label text-label-sm text-light-on-surface">
                          Reason
                        </label>
                        <select
                          value={reportReason}
                          onChange={(e) =>
                            setReportReason(e.target.value as ReviewReportReason)
                          }
                          className="px-2.5 py-1.5 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-label-sm text-light-on-surface"
                        >
                          <option value="inaccurate">Inaccurate or misleading</option>
                          <option value="spam">Spam or promotional</option>
                          <option value="harassment">Harassment or abusive language</option>
                          <option value="privacy">Contains private information</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        maxLength={500}
                        value={reportDetails}
                        onChange={(e) => setReportDetails(e.target.value)}
                        placeholder="Optional details for moderators…"
                        className="w-full px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-label-sm text-light-on-surface"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setReportingReviewId(null)}
                          className="px-3 py-1.5 rounded-[10px] font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={reportBusy}
                          className="px-3.5 py-1.5 rounded-[10px] bg-light-error text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                        >
                          {reportBusy ? 'Sending…' : 'Submit report'}
                        </button>
                      </div>
                    </form>
                  )}
                </li>
              ))}
            </ul>

            {reviewsState.error && (
              <p role="alert" className="font-body text-label-sm text-light-error">
                {reviewsState.error}
              </p>
            )}

            {hasMore && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMoreReviews}
                  className="px-4 py-2 min-h-[40px] rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-60 tabular-nums"
                >
                  {loadingMore
                    ? 'Loading more reviews…'
                    : remainingCount > 0
                      ? `Load more reviews (${remainingCount} remaining)`
                      : 'Load more reviews'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  // =========================================================================
  // 2. CAMPUS PHOTOS SECTION
  // =========================================================================
  if (activeSection === 'photos') {
    if (photosState.loading && !photosState.loaded) {
      return (
        <div className="py-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5 animate-pulse" aria-busy="true">
          <div className="aspect-[16/9] rounded-[14px] bg-light-surface-container" />
          <div className="aspect-[16/9] rounded-[14px] bg-light-surface-container" />
        </div>
      );
    }

    if (photosState.error && !photosState.loaded) {
      return (
        <div role="alert" className="py-6 flex flex-col items-start gap-2.5">
          <p className="font-body text-body-md text-light-error">{photosState.error}</p>
          <button
            type="button"
            onClick={reloadPhotos}
            className="px-3.5 py-2 rounded-[12px] border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            Try again
          </button>
        </div>
      );
    }

    const { items: photos, totalCount, hasMore, loadingMore } = photosState;
    const remainingCount = Math.max(0, totalCount - photos.length);

    return (
      <section aria-label="Campus photos" className="flex flex-col gap-5">
        {/* Approved Public Gallery */}
        {photos.length === 0 ? (
          <p className="font-body text-body-md text-light-on-surface-variant">
            No approved campus photos yet. Contribute a photo of the campus grounds, buildings, or facilities.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {photos.map((photo) => (
                <figure
                  key={photo.id}
                  className="flex flex-col gap-1.5 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      photo.url &&
                      setLightboxPhoto({
                        url: photo.url,
                        caption: photo.caption || `${schoolName} campus`,
                      })
                    }
                    className="relative aspect-[16/9] w-full rounded-[14px] overflow-hidden bg-light-surface-container border border-light-outline-variant/60 block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                  >
                    {photo.url ? (
                      <img
                        src={photo.url}
                        width={640}
                        height={360}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        alt={photo.caption || `${schoolName} campus photo`}
                        className="absolute inset-0 w-full h-full object-cover hover:scale-[1.02] transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-light-on-surface-variant font-label text-label-sm">
                        Preview unavailable
                      </div>
                    )}
                  </button>
                  <figcaption className="flex items-start justify-between gap-2 text-label-sm text-light-on-surface-variant">
                    <div className="min-w-0">
                      {photo.caption && (
                        <p className="font-body text-light-on-surface truncate">
                          {photo.caption}
                        </p>
                      )}
                      <p className="font-body text-label-sm text-light-on-surface-variant">
                        By {photo.authorName} · {formatDate(photo.createdAt)}
                      </p>
                    </div>
                    {photo.isOwn && (
                      <button
                        type="button"
                        disabled={deletingPhotoId === photo.id}
                        onClick={() => handleRemovePhoto(photo.id)}
                        className="font-label text-label-sm text-light-error hover:opacity-80 shrink-0"
                      >
                        {deletingPhotoId === photo.id ? 'Removing…' : 'Remove'}
                      </button>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>

            {photosState.error && (
              <p role="alert" className="font-body text-label-sm text-light-error">
                {photosState.error}
              </p>
            )}

            {hasMore && (
              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMorePhotos}
                  className="px-4 py-2 min-h-[40px] rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-60 tabular-nums"
                >
                  {loadingMore
                    ? 'Loading more photos…'
                    : remainingCount > 0
                      ? `Load more photos (${remainingCount} remaining)`
                      : 'Load more photos'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Author's Private Pending / Rejected Uploads */}
        {ownPendingOrRejectedPhotos.length > 0 && (
          <div className="pt-4 border-t border-light-outline-variant/60 flex flex-col gap-3">
            <h3 className="font-label text-label-md text-light-on-surface">
              Your private uploads
            </h3>
            <ul className="flex flex-col gap-3">
              {ownPendingOrRejectedPhotos.map((photo) => (
                <li
                  key={photo.id}
                  className="flex items-center gap-3 p-3 rounded-[14px] bg-light-surface-container-low border border-light-outline-variant/70"
                >
                  <div className="relative w-24 aspect-[16/9] rounded-[10px] overflow-hidden bg-light-surface-container shrink-0">
                    {photo.url ? (
                      <img
                        src={photo.url}
                        alt={photo.caption || 'Pending campus photo'}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-light-on-surface-variant">
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          image
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`font-label text-label-sm ${statusTextClass(photo.status)}`}>
                      {statusLabel(photo.status)}
                    </p>
                    <p className="font-body text-body-md text-light-on-surface truncate">
                      {photo.caption || 'No caption'}
                    </p>
                    {photo.moderationNote && (
                      <p className="font-body text-label-sm text-light-on-surface-variant">
                        Note: {photo.moderationNote}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={deletingPhotoId === photo.id}
                    onClick={() => handleRemovePhoto(photo.id)}
                    className="px-3 py-1.5 rounded-[10px] font-label text-label-sm text-light-error hover:bg-light-error-container/30 shrink-0"
                  >
                    {deletingPhotoId === photo.id ? 'Removing…' : 'Remove'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Photo Upload Form */}
        <div className="pt-4 border-t border-light-outline-variant/60">
          {authLoading && !user ? (
            <div className="py-3 px-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/70">
              <p className="font-body text-body-md text-light-on-surface-variant">
                Checking your session…
              </p>
            </div>
          ) : !user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/70">
              <p className="font-body text-body-md text-light-on-surface-variant">
                Sign in to upload photos.
              </p>
              <button
                type="button"
                onClick={onRequireLogin}
                className="px-4 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95 whitespace-nowrap"
              >
                Sign in
              </button>
            </div>
          ) : (
            <form onSubmit={handlePhotoUpload} className="flex flex-col gap-3">
              <div>
                <h3 className="font-label text-label-md text-light-on-surface">
                  Upload a campus photo
                </h3>
                <p className="font-body text-label-sm text-light-on-surface-variant mt-0.5">
                  Upload only photos you have permission to share and avoid identifiable students. JPEG, PNG, or WebP up to 5 MB. Location metadata is stripped automatically before publishing, and uploads stay private until approved.
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFilePick}
                className="block w-full font-body text-label-sm text-light-on-surface file:mr-3 file:py-2 file:px-3.5 file:rounded-[10px] file:border file:border-light-outline-variant file:bg-light-surface-container-lowest file:font-label file:text-label-sm file:text-light-on-surface hover:file:bg-light-surface-container-low"
              />

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Caption (optional)
                </span>
                <input
                  type="text"
                  maxLength={240}
                  value={photoCaption}
                  onChange={(e) => setPhotoCaption(e.target.value)}
                  placeholder="e.g., Main academic building and courtyard"
                  className="w-full px-3.5 py-2 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={permissionConfirmed}
                  onChange={(e) => setPermissionConfirmed(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                />
                <span className="font-body text-label-sm text-light-on-surface">
                  I have permission to share this photo and confirm it does not include identifiable students.
                </span>
              </label>

              {uploadProgress !== null && (
                <div className="flex flex-col gap-1" aria-live="polite">
                  <div className="flex items-center justify-between font-label text-label-sm text-light-on-surface-variant tabular-nums">
                    <span>Uploading & stripping metadata…</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-light-surface-container overflow-hidden">
                    <div
                      className="h-full bg-light-primary transition-[width] duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {photoError && (
                <p role="alert" className="font-body text-label-sm text-light-error">
                  {photoError}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={photoBusy || !selectedFile}
                  className="px-4 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95 disabled:opacity-55 whitespace-nowrap"
                >
                  {photoBusy ? 'Uploading…' : 'Upload for review'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Lightbox preview */}
        {lightboxPhoto && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Campus photo preview"
            className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4"
            onClick={() => setLightboxPhoto(null)}
          >
            <div
              className="max-w-3xl w-full flex flex-col gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="px-3 py-1.5 rounded-full bg-white/15 text-white font-label text-label-sm hover:bg-white/25"
                >
                  Close
                </button>
              </div>
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.caption}
                referrerPolicy="no-referrer"
                className="w-full max-h-[75vh] object-contain rounded-[14px] bg-black"
              />
              <p className="text-center font-body text-body-md text-white/90">
                {lightboxPhoto.caption}
              </p>
            </div>
          </div>
        )}
      </section>
    );
  }

  // =========================================================================
  // 3. FACULTY DIRECTORY SECTION
  // =========================================================================
  if (facultyState.loading && !facultyState.loaded) {
    return (
      <div className="py-6 flex flex-col gap-3 animate-pulse" aria-busy="true">
        <div className="h-5 w-48 rounded bg-light-surface-container" />
        <div className="h-16 w-full rounded-[14px] bg-light-surface-container-low" />
        <div className="h-16 w-full rounded-[14px] bg-light-surface-container-low" />
      </div>
    );
  }

  if (facultyState.error && !facultyState.loaded) {
    return (
      <div role="alert" className="py-6 flex flex-col items-start gap-2.5">
        <p className="font-body text-body-md text-light-error">{facultyState.error}</p>
        <button
          type="button"
          onClick={reloadFaculty}
          className="px-3.5 py-2 rounded-[12px] border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
        >
          Try again
        </button>
      </div>
    );
  }

  const {
    ownFacultyDrafts,
    canSubmitFaculty,
    isModerator,
    totalCount: facultyTotalCount,
    items: loadedFacultyItems,
    hasMore: facultyHasMore,
    loadingMore: facultyLoadingMore,
  } = facultyState;
  const remainingFacultyCount = Math.max(0, facultyTotalCount - loadedFacultyItems.length);

  return (
    <section aria-label="Faculty directory" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-label text-label-md text-light-on-surface">
            Published Faculty Directory
          </h3>
          <p className="font-body text-label-sm text-light-on-surface-variant">
            Publicly verified teachers and academic qualifications from official school sources.
          </p>
        </div>

        {canSubmitFaculty && !facultyFormOpen && (
          <button
            type="button"
            onClick={() => {
              resetFacultyForm();
              setFacultyFormOpen(true);
            }}
            className="px-3.5 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-95 whitespace-nowrap"
          >
            Add faculty entry
          </button>
        )}
      </div>

      {authLoading && !user ? (
        <div className="py-3 px-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/70">
          <p className="font-body text-body-md text-light-on-surface-variant">
            Checking your session…
          </p>
        </div>
      ) : !user ? (
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/70">
          <p className="font-body text-body-md text-light-on-surface-variant">
            Sign in to submit faculty updates.
          </p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="px-4 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95 whitespace-nowrap"
          >
            Sign in
          </button>
        </div>
      ) : null}

      {/* Staff / Moderator Faculty Submission Form */}
      {canSubmitFaculty && facultyFormOpen && (
        <form
          onSubmit={handleFacultySubmit}
          className="p-4 rounded-[16px] bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-3"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-label text-label-md text-light-on-surface">
              {editingFacultyId ? 'Edit faculty entry' : 'New faculty entry'}
            </h4>
            <button
              type="button"
              onClick={resetFacultyForm}
              className="font-label text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface">
                Department or Subject Group
              </span>
              <input
                type="text"
                required
                value={facultyDept}
                onChange={(e) => setFacultyDept(e.target.value)}
                placeholder="e.g., Mathematics"
                className="px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface">
                Teacher full name
              </span>
              <input
                type="text"
                required
                value={facultyName}
                onChange={(e) => setFacultyName(e.target.value)}
                placeholder="e.g., Dr. Ananya Baruah"
                className="px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface">
                Role / Designation
              </span>
              <input
                type="text"
                required
                value={facultyRole}
                onChange={(e) => setFacultyRole(e.target.value)}
                placeholder="e.g., Senior Teacher (PGT)"
                className="px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface">
                Subjects (comma-separated)
              </span>
              <input
                type="text"
                value={facultySubjects}
                onChange={(e) => setFacultySubjects(e.target.value)}
                placeholder="e.g., Mathematics, Statistics"
                className="px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface">
              Published academic qualifications (separate multiple with semicolons or commas; leave blank if unavailable)
            </span>
            <input
              type="text"
              value={facultyQualifications}
              onChange={(e) => setFacultyQualifications(e.target.value)}
              placeholder="e.g., M.Sc. in Mathematics; B.Ed."
              className="px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface">
                Official school source URL
              </span>
              <input
                type="url"
                required
                value={facultySourceUrl}
                onChange={(e) => setFacultySourceUrl(e.target.value)}
                placeholder="https://school-website.edu.in/faculty"
                className="px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface">
                Last checked
              </span>
              <input
                type="date"
                required
                value={facultyLastChecked}
                onChange={(e) => setFacultyLastChecked(e.target.value)}
                className="px-3 py-2 rounded-[10px] bg-light-surface-container-lowest border border-light-outline-variant font-body text-body-md text-light-on-surface tabular-nums"
              />
            </label>
          </div>

          <p className="font-body text-label-sm text-light-on-surface-variant">
            Do not include private contact numbers, personal email addresses, or uploaded certificates.
          </p>

          {isModerator && !editingFacultyId && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={facultyPublishNow}
                onChange={(e) => setFacultyPublishNow(e.target.checked)}
                className="h-4 w-4 rounded border-light-outline-variant text-light-primary"
              />
              <span className="font-body text-label-sm text-light-on-surface">
                Publish immediately from official school source
              </span>
            </label>
          )}

          {facultyError && (
            <p role="alert" className="font-body text-label-sm text-light-error">
              {facultyError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={facultyBusy}
              className="px-4 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95 disabled:opacity-55"
            >
              {facultyBusy
                ? 'Saving…'
                : editingFacultyId
                  ? 'Save changes'
                  : isModerator && facultyPublishNow
                    ? 'Publish entry'
                    : 'Submit for approval'}
            </button>
          </div>
        </form>
      )}

      {/* Published Faculty Grouped by Department */}
      {facultyGroups.length === 0 ? (
        <div className="py-6 text-center rounded-[16px] bg-light-surface-container-low border border-light-outline-variant/60 px-4">
          <p className="font-label text-label-md text-light-on-surface">
            No published faculty directory yet
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant mt-1">
            Verified faculty entries from official school records will appear here grouped by department.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {facultyGroups.map((group) => (
            <div key={group.department} className="flex flex-col gap-2">
              <h4 className="font-label text-label-md text-light-primary pb-1 border-b border-light-outline-variant/70">
                {group.department}
              </h4>
              <ul className="divide-y divide-light-outline-variant/50">
                {group.entries.map((teacher) => (
                  <li key={teacher.id} className="py-3 flex flex-col gap-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-1.5">
                        <span className="font-label text-label-md text-light-on-surface">
                          {teacher.fullName}
                        </span>
                        <span aria-hidden="true" className="text-light-on-surface-variant">·</span>
                        <span className="font-body text-body-md text-light-on-surface-variant">
                          {teacher.roleTitle}
                        </span>
                      </div>
                      {teacher.canEdit && (
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openEditFaculty(teacher)}
                            className="font-label text-label-sm text-light-primary hover:opacity-80"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteFaculty(teacher.id)}
                            className="font-label text-label-sm text-light-error hover:opacity-80"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>

                    {teacher.subjects.length > 0 && (
                      <p className="font-body text-label-sm text-light-on-surface-variant">
                        Subjects: {teacher.subjects.join(', ')}
                      </p>
                    )}

                    <p className="font-body text-body-md text-light-on-surface">
                      {teacher.qualifications.length > 0 ? (
                        teacher.qualifications.join(' · ')
                      ) : (
                        <span className="text-light-on-surface-variant italic">
                          Qualifications not published
                        </span>
                      )}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 font-body text-label-sm text-light-on-surface-variant tabular-nums">
                      <a
                        href={teacher.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-light-primary underline underline-offset-2 hover:opacity-80"
                      >
                        Official source
                      </a>
                      <span aria-hidden="true">·</span>
                      <span>Last checked {teacher.lastCheckedAt}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          {facultyState.error && (
            <p role="alert" className="font-body text-label-sm text-light-error">
              {facultyState.error}
            </p>
          )}

          {facultyHasMore && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={facultyLoadingMore}
                onClick={handleLoadMoreFaculty}
                className="px-4 py-2 min-h-[40px] rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-60 tabular-nums"
              >
                {facultyLoadingMore
                  ? 'Loading more faculty…'
                  : remainingFacultyCount > 0
                    ? `Load more faculty (${remainingFacultyCount} remaining)`
                    : 'Load more faculty'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Pending/Rejected Faculty Drafts visible to assigned staff & moderators */}
      {ownFacultyDrafts.length > 0 && (
        <div className="pt-4 border-t border-light-outline-variant/60 flex flex-col gap-2.5">
          <h4 className="font-label text-label-md text-light-on-surface">
            Pending faculty updates
          </h4>
          <ul className="flex flex-col gap-2">
            {ownFacultyDrafts.map((draft) => (
              <li
                key={draft.id}
                className="p-3 rounded-[14px] bg-light-surface-container-low border border-light-outline-variant/70 flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 font-label text-label-sm">
                    <span className="text-light-on-surface">{draft.fullName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-light-on-surface-variant">{draft.department}</span>
                    <span aria-hidden="true">·</span>
                    <span className={statusTextClass(draft.status)}>
                      {statusLabel(draft.status)}
                    </span>
                  </div>
                  {draft.canEdit && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openEditFaculty(draft)}
                        className="font-label text-label-sm text-light-primary hover:opacity-80"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFaculty(draft.id)}
                        className="font-label text-label-sm text-light-error hover:opacity-80"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
                <p className="font-body text-label-sm text-light-on-surface-variant">
                  {draft.roleTitle}
                  {draft.qualifications.length > 0
                    ? ` · ${draft.qualifications.join(', ')}`
                    : ' · Qualifications not published'}
                </p>
                {draft.moderationNote && (
                  <p className="font-body text-label-sm text-light-error">
                    Moderator note: {draft.moderationNote}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
