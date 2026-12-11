export type ModerationStatus = 'pending' | 'approved' | 'rejected';

export type ReviewReportReason =
  | 'spam'
  | 'harassment'
  | 'inaccurate'
  | 'privacy'
  | 'other';

export type ReviewReportStatus = 'open' | 'resolved_removed' | 'dismissed';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  isModerator: boolean;
  staffSchoolIds: string[];
}

export interface SchoolRatingSummary {
  averageRating: number | null;
  reviewCount: number;
}

export interface SchoolReview {
  id: string;
  schoolId: string;
  userId: string;
  authorName: string;
  rating: number;
  body: string;
  status: ModerationStatus;
  moderationNote: string | null;
  createdAt: string;
  updatedAt: string;
  isOwn?: boolean;
}

export interface SchoolReviewReport {
  id: string;
  reviewId: string;
  schoolId: string;
  reporterUserId: string;
  reason: ReviewReportReason;
  details: string | null;
  status: ReviewReportStatus;
  resolutionNote: string | null;
  createdAt: string;
  review?: SchoolReview | null;
}

export interface SchoolPhoto {
  id: string;
  schoolId: string;
  userId: string;
  authorName: string;
  caption: string | null;
  url: string | null;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  fileSizeBytes: number;
  metadataStripped: boolean;
  status: ModerationStatus;
  moderationNote: string | null;
  createdAt: string;
  isOwn?: boolean;
}

export interface FacultyEntry {
  id: string;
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
  moderationNote: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit?: boolean;
}

export interface FacultyDepartmentGroup {
  department: string;
  entries: FacultyEntry[];
}

export interface SchoolContributionsPayload {
  schoolId: string;
  authConfigured: boolean;
  ratingSummary: SchoolRatingSummary;
  reviews: SchoolReview[];
  ownReview: SchoolReview | null;
  photos: SchoolPhoto[];
  ownPhotos: SchoolPhoto[];
  facultyGroups: FacultyDepartmentGroup[];
  ownFacultyDrafts: FacultyEntry[];
  permissions: {
    canSubmitReview: boolean;
    canUploadPhoto: boolean;
    canSubmitFaculty: boolean;
    isModerator: boolean;
    isSchoolStaff: boolean;
  };
}

export interface ModerationQueuePayload {
  reviews: SchoolReview[];
  reports: SchoolReviewReport[];
  photos: SchoolPhoto[];
  faculty: FacultyEntry[];
}

export interface ReviewsBatchPayload {
  schoolId: string;
  authConfigured: boolean;
  ratingSummary: SchoolRatingSummary;
  items: SchoolReview[];
  totalCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
  ownReview: SchoolReview | null;
  canSubmitReview: boolean;
}

export interface PhotosBatchPayload {
  schoolId: string;
  authConfigured: boolean;
  items: SchoolPhoto[];
  totalCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
  ownPhotos: SchoolPhoto[];
  canUploadPhoto: boolean;
}

export interface FacultyBatchPayload {
  schoolId: string;
  authConfigured: boolean;
  items: FacultyEntry[];
  totalCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
  ownFacultyDrafts: FacultyEntry[];
  canSubmitFaculty: boolean;
  isModerator: boolean;
  isSchoolStaff: boolean;
}
