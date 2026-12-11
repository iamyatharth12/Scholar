import React, { useCallback, useEffect, useState } from 'react';
import type { AuthUser, SchoolRatingSummary } from '../types/contributions';
import type { School, SchoolCardSummary } from '../types/school';
import {
  type ContributionSectionKey,
  type ProfileSectionTab,
  SchoolContributionsSection,
} from './SchoolContributionsSection';

interface SchoolDetailModalProps {
  schoolSummary: SchoolCardSummary | null;
  schoolDetails: School | null;
  detailsLoading: boolean;
  detailsError: string | null;
  onRetryDetails: () => void;
  isSaved: boolean;
  isCompared: boolean;
  user: AuthUser | null;
  authLoading?: boolean;
  onClose: () => void;
  onToggleSave: (id: string) => void;
  onToggleCompare: (id: string) => void;
  onRequireLogin: () => void;
  onNotify: (message: string) => void;
}

export const SchoolDetailModal: React.FC<SchoolDetailModalProps> = ({
  schoolSummary,
  schoolDetails,
  detailsLoading,
  detailsError,
  onRetryDetails,
  isSaved,
  isCompared,
  user,
  authLoading = false,
  onClose,
  onToggleSave,
  onToggleCompare,
  onRequireLogin,
  onNotify,
}) => {
  const headerSchool = schoolDetails ?? schoolSummary;
  const [imgSrc, setImgSrc] = useState(headerSchool?.imageUrl || '');
  const [activeSection, setActiveSection] = useState<ProfileSectionTab>('overview');
  const [hasOpenedContributions, setHasOpenedContributions] = useState(false);
  const [ratingSummary, setRatingSummary] = useState<SchoolRatingSummary | null>(null);
  const [sectionCounts, setSectionCounts] = useState<
    Partial<Record<ContributionSectionKey, number>>
  >({});

  useEffect(() => {
    if (headerSchool) {
      setImgSrc(headerSchool.imageUrl);
      setActiveSection('overview');
      setHasOpenedContributions(false);
      setRatingSummary(null);
      setSectionCounts({});
    }
  }, [headerSchool?.id]);

  useEffect(() => {
    if (!headerSchool) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [headerSchool, onClose]);

  const handleSelectSection = useCallback((tab: ProfileSectionTab) => {
    setActiveSection(tab);
    if (tab !== 'overview') {
      setHasOpenedContributions(true);
    }
  }, []);

  const handleReviewsSummary = useCallback((summary: SchoolRatingSummary) => {
    setRatingSummary(summary);
  }, []);

  const handleSectionCount = useCallback(
    (section: ContributionSectionKey, totalCount: number) => {
      setSectionCounts((prev) =>
        prev[section] === totalCount ? prev : { ...prev, [section]: totalCount },
      );
    },
    [],
  );

  if (!headerSchool) return null;

  const facilityItems = schoolDetails
    ? [
        { key: 'bus', label: 'Bus transport', enabled: schoolDetails.facilities.bus },
        { key: 'sports', label: 'Sports grounds', enabled: schoolDetails.facilities.sports },
        {
          key: 'scienceLabs',
          label: 'Science labs',
          enabled: schoolDetails.facilities.scienceLabs,
        },
        {
          key: 'computerLabs',
          label: 'Computer labs',
          enabled: schoolDetails.facilities.computerLabs,
        },
        {
          key: 'accessibility',
          label: 'Accessibility features',
          enabled: schoolDetails.facilities.accessibility,
        },
      ]
    : [];

  const reviewCount = sectionCounts.reviews;
  const photoCount = sectionCounts.photos;
  const facultyCount = sectionCounts.faculty;

  const sectionTabs: { id: ProfileSectionTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    {
      id: 'reviews',
      label: reviewCount && reviewCount > 0 ? `Reviews (${reviewCount})` : 'Reviews',
    },
    {
      id: 'photos',
      label: photoCount && photoCount > 0 ? `Photos (${photoCount})` : 'Photos',
    },
    {
      id: 'faculty',
      label: facultyCount && facultyCount > 0 ? `Faculty (${facultyCount})` : 'Faculty',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-6">
      <div
        className="fixed inset-0 bg-light-on-surface/35 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="school-detail-title"
        className="relative z-10 w-full md:max-w-[700px] max-h-[92vh] bg-light-surface-container-lowest border border-light-outline-variant rounded-t-[30px] md:rounded-[30px] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="relative aspect-[16/9] w-full max-h-[240px] bg-light-surface-container shrink-0">
          <img
            src={imgSrc}
            width={640}
            height={360}
            decoding="async"
            alt={`${headerSchool.name} campus`}
            referrerPolicy="no-referrer"
            onError={() => {
              if (imgSrc !== headerSchool.fallbackImageUrl) {
                setImgSrc(headerSchool.fallbackImageUrl);
              }
            }}
            className="absolute inset-0 w-full h-full object-cover"
          />
          <button
            type="button"
            aria-label="Close school details"
            onClick={onClose}
            className="absolute top-3 right-3 w-9 h-9 rounded-full bg-light-surface-container-lowest/90 border border-light-outline-variant text-light-on-surface flex items-center justify-center shadow-sm hover:bg-light-surface-container-lowest"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Sticky Profile Header + Section Tabs */}
        <div className="px-5 md:px-6 pt-4 pb-3 border-b border-light-outline-variant/60 bg-light-surface-container-lowest shrink-0 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="school-detail-title"
                className="font-headline text-headline-md text-light-on-surface"
              >
                {headerSchool.name}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 font-body text-body-md text-light-on-surface-variant">
                <span className="inline-flex items-center gap-1">
                  <span
                    className="material-symbols-outlined text-[16px] text-light-primary"
                    aria-hidden="true"
                  >
                    location_on
                  </span>
                  <span>
                    {headerSchool.locality}, {headerSchool.city}, Assam
                  </span>
                </span>
                {ratingSummary !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    {ratingSummary.reviewCount > 0 && ratingSummary.averageRating !== null ? (
                      <span className="inline-flex items-center gap-1 text-light-on-surface font-label text-label-sm tabular-nums">
                        <span
                          className="material-symbols-outlined text-[15px] text-amber-500"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                          aria-hidden="true"
                        >
                          star
                        </span>
                        <span>
                          {ratingSummary.averageRating.toFixed(1)} ({ratingSummary.reviewCount})
                        </span>
                      </span>
                    ) : (
                      <span className="font-body text-label-sm text-light-on-surface-variant">
                        No reviews yet
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              aria-label={isSaved ? 'Remove from saved' : 'Save school'}
              onClick={() => onToggleSave(headerSchool.id)}
              className={`p-2 rounded-full border text-light-primary hover:bg-mint-glass/60 shrink-0 ${
                isSaved ? 'bg-mint-glass/70 border-mint-border' : 'border-light-outline-variant'
              }`}
            >
              <span
                className="material-symbols-outlined text-[20px]"
                style={isSaved ? { fontVariationSettings: "'FILL' 1" } : undefined}
                aria-hidden="true"
              >
                {isSaved ? 'bookmark' : 'bookmark_border'}
              </span>
            </button>
          </div>

          <div
            role="tablist"
            aria-label="School profile sections"
            className="flex items-center gap-1 p-1 rounded-[14px] bg-light-surface-container-low overflow-x-auto"
          >
            {sectionTabs.map((tab) => {
              const isSelected = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectSection(tab.id)}
                  className={`flex-1 min-w-fit px-3 py-1.5 rounded-[10px] font-label text-label-sm whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'bg-light-surface-container-lowest text-light-primary shadow-sm'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 md:p-6 flex flex-col gap-5">
          {activeSection === 'overview' && (
            <>
              {detailsLoading && !schoolDetails ? (
                <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
                  <div className="flex flex-col gap-2">
                    <div className="h-4 w-full rounded bg-light-surface-container" />
                    <div className="h-4 w-5/6 rounded bg-light-surface-container-low" />
                  </div>
                  <hr className="border-light-outline-variant/60" />
                  <div className="grid grid-cols-2 gap-4">
                    <div className="h-10 rounded bg-light-surface-container-low" />
                    <div className="h-10 rounded bg-light-surface-container-low" />
                    <div className="h-10 rounded bg-light-surface-container-low" />
                    <div className="h-10 rounded bg-light-surface-container-low" />
                  </div>
                  <div className="h-24 rounded-[14px] bg-light-surface-container-low" />
                </div>
              ) : detailsError && !schoolDetails ? (
                <div role="alert" className="py-6 flex flex-col items-start gap-2.5">
                  <p className="font-body text-body-md text-light-error">{detailsError}</p>
                  <button
                    type="button"
                    onClick={onRetryDetails}
                    className="px-3.5 py-2 rounded-[12px] border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
                  >
                    Try again
                  </button>
                </div>
              ) : schoolDetails ? (
                <>
                  <p className="font-body text-body-md text-light-on-surface leading-relaxed">
                    {schoolDetails.summary}
                  </p>

                  <hr className="border-light-outline-variant/60" />

                  <dl className="grid grid-cols-2 gap-4">
                    <div>
                      <dt className="font-label text-label-sm text-light-on-surface-variant">
                        Board & Classes
                      </dt>
                      <dd className="font-label text-label-md text-light-on-surface mt-0.5">
                        {schoolDetails.classesLabel}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-label text-label-sm text-light-on-surface-variant">
                        Annual Tuition
                      </dt>
                      <dd className="font-label text-label-md text-light-on-surface mt-0.5 tabular-nums">
                        {schoolDetails.tuitionLabel}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-label text-label-sm text-light-on-surface-variant">
                        Medium & Type
                      </dt>
                      <dd className="font-label text-label-md text-light-on-surface mt-0.5">
                        {schoolDetails.medium} · {schoolDetails.schoolTypes.join(', ')}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-label text-label-sm text-light-on-surface-variant">
                        Established & Ratio
                      </dt>
                      <dd className="font-label text-label-md text-light-on-surface mt-0.5 tabular-nums">
                        Est. {schoolDetails.established} · {schoolDetails.studentTeacherRatio} ratio
                      </dd>
                    </div>
                  </dl>

                  {schoolDetails.streams.length > 0 && (
                    <div>
                      <h3 className="font-label text-label-sm text-light-on-surface-variant mb-1">
                        Senior Secondary Streams (Class 11–12)
                      </h3>
                      <p className="font-body text-body-md text-light-on-surface">
                        {schoolDetails.streams.join(' · ')}
                      </p>
                    </div>
                  )}

                  <div>
                    <h3 className="font-label text-label-sm text-light-on-surface-variant mb-1">
                      Admissions Open For
                    </h3>
                    <p className="font-body text-body-md text-light-on-surface">
                      {schoolDetails.admissionsOpenFor.length > 0
                        ? schoolDetails.admissionsOpenFor.join(' · ')
                        : 'Contact school office for seat availability'}
                    </p>
                  </div>

                  <div>
                    <h3 className="font-label text-label-sm text-light-on-surface-variant mb-2">
                      Campus Facilities
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      {facilityItems.map((item) => (
                        <div
                          key={item.key}
                          className={`flex items-center gap-2 font-body text-body-md ${
                            item.enabled
                              ? 'text-light-on-surface'
                              : 'text-light-on-surface-variant/60 line-through'
                          }`}
                        >
                          <span
                            className={`material-symbols-outlined text-[18px] ${
                              item.enabled
                                ? 'text-light-primary'
                                : 'text-light-on-surface-variant/50'
                            }`}
                            aria-hidden="true"
                          >
                            {item.enabled ? 'check_circle' : 'cancel'}
                          </span>
                          <span>{item.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </>
          )}

          {hasOpenedContributions && (
            <SchoolContributionsSection
              schoolId={headerSchool.id}
              schoolName={headerSchool.name}
              activeSection={activeSection}
              user={user}
              authLoading={authLoading}
              onRequireLogin={onRequireLogin}
              onNotify={onNotify}
              onReviewsSummary={handleReviewsSummary}
              onSectionCount={handleSectionCount}
            />
          )}
        </div>

        <footer className="px-5 md:px-6 py-4 border-t border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onToggleCompare(headerSchool.id)}
            className={`px-4 py-2.5 rounded-[14px] border font-label text-label-md inline-flex items-center gap-1.5 transition-[transform,opacity] duration-[120ms] ease-out active:scale-[0.97] ${
              isCompared
                ? 'bg-mint-glass border-mint-border text-light-primary'
                : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-mint-glass/50'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {isCompared ? 'check' : 'compare_arrows'}
            </span>
            <span>{isCompared ? 'Added to compare' : 'Add to compare'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-95 active:scale-[0.98] transition-[transform,opacity] duration-[120ms] ease-out"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
};
