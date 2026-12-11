import React, { useEffect, useState } from 'react';
import { School } from '../types/school';

interface SchoolDetailModalProps {
  school: School | null;
  isSaved: boolean;
  isCompared: boolean;
  onClose: () => void;
  onToggleSave: (id: string) => void;
  onToggleCompare: (id: string) => void;
}

export const SchoolDetailModal: React.FC<SchoolDetailModalProps> = ({
  school,
  isSaved,
  isCompared,
  onClose,
  onToggleSave,
  onToggleCompare,
}) => {
  const [imgSrc, setImgSrc] = useState(school?.imageUrl || '');

  useEffect(() => {
    if (school) {
      setImgSrc(school.imageUrl);
    }
  }, [school]);

  useEffect(() => {
    if (!school) return;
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
  }, [school, onClose]);

  if (!school) return null;

  const facilityItems = [
    { key: 'bus', label: 'Bus transport', enabled: school.facilities.bus },
    { key: 'sports', label: 'Sports grounds', enabled: school.facilities.sports },
    { key: 'scienceLabs', label: 'Science labs', enabled: school.facilities.scienceLabs },
    { key: 'computerLabs', label: 'Computer labs', enabled: school.facilities.computerLabs },
    {
      key: 'accessibility',
      label: 'Accessibility features',
      enabled: school.facilities.accessibility,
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
        className="relative z-10 w-full md:max-w-[640px] max-h-[90vh] bg-light-surface-container-lowest border border-light-outline-variant rounded-t-[30px] md:rounded-[30px] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="relative aspect-[16/9] w-full bg-light-surface-container shrink-0">
          <img
            src={imgSrc}
            width={640}
            height={360}
            decoding="async"
            alt={`${school.name} campus`}
            referrerPolicy="no-referrer"
            onError={() => {
              if (imgSrc !== school.fallbackImageUrl) {
                setImgSrc(school.fallbackImageUrl);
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

        <div className="flex-1 overflow-y-auto p-5 md:p-6 flex flex-col gap-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="school-detail-title"
                  className="font-headline text-headline-md text-light-on-surface"
                >
                  {school.name}
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">
                    location_on
                  </span>
                  <span>
                    {school.locality}, {school.city}, Assam
                  </span>
                </p>
              </div>
              <button
                type="button"
                aria-label={isSaved ? 'Remove from saved' : 'Save school'}
                onClick={() => onToggleSave(school.id)}
                className={`p-2 rounded-full border text-light-primary hover:bg-mint-glass/60 ${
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

            <p className="font-body text-body-md text-light-on-surface mt-3 leading-relaxed">
              {school.summary}
            </p>
          </div>

          <hr className="border-light-outline-variant/60" />

          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="font-label text-label-sm text-light-on-surface-variant">
                Board & Classes
              </dt>
              <dd className="font-label text-label-md text-light-on-surface mt-0.5">
                {school.classesLabel}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label-sm text-light-on-surface-variant">
                Annual Tuition
              </dt>
              <dd className="font-label text-label-md text-light-on-surface mt-0.5 tabular-nums">
                {school.tuitionLabel}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label-sm text-light-on-surface-variant">
                Medium & Type
              </dt>
              <dd className="font-label text-label-md text-light-on-surface mt-0.5">
                {school.medium} · {school.schoolTypes.join(', ')}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label-sm text-light-on-surface-variant">
                Established & Ratio
              </dt>
              <dd className="font-label text-label-md text-light-on-surface mt-0.5 tabular-nums">
                Est. {school.established} · {school.studentTeacherRatio} ratio
              </dd>
            </div>
          </dl>

          {school.streams.length > 0 && (
            <div>
              <h3 className="font-label text-label-sm text-light-on-surface-variant mb-1">
                Senior Secondary Streams (Class 11–12)
              </h3>
              <p className="font-body text-body-md text-light-on-surface">
                {school.streams.join(' · ')}
              </p>
            </div>
          )}

          <div>
            <h3 className="font-label text-label-sm text-light-on-surface-variant mb-1">
              Admissions Open For
            </h3>
            <p className="font-body text-body-md text-light-on-surface">
              {school.admissionsOpenFor.length > 0
                ? school.admissionsOpenFor.join(' · ')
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
                      item.enabled ? 'text-light-primary' : 'text-light-on-surface-variant/50'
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
        </div>

        <footer className="px-5 md:px-6 py-4 border-t border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onToggleCompare(school.id)}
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
