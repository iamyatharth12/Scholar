import React, { useEffect, useState } from 'react';
import { SchoolCardSummary } from '../types/school';

interface SchoolCardProps {
  school: SchoolCardSummary;
  isSaved: boolean;
  isCompared: boolean;
  eager?: boolean;
  onToggleSave: (id: string) => void;
  onToggleCompare: (id: string) => void;
  onSelectSchool: (school: SchoolCardSummary) => void;
}

export const SchoolCard: React.FC<SchoolCardProps> = ({
  school,
  isSaved,
  isCompared,
  eager = false,
  onToggleSave,
  onToggleCompare,
  onSelectSchool,
}) => {
  const [imgSrc, setImgSrc] = useState(school.imageUrl);
  const [imgFailed, setImgFailed] = useState(false);
  const [saveTick, setSaveTick] = useState(0);
  const [compareTick, setCompareTick] = useState(0);

  useEffect(() => {
    setImgSrc(school.imageUrl);
    setImgFailed(false);
  }, [school.id, school.imageUrl]);

  const handleImageError = () => {
    if (imgSrc !== school.fallbackImageUrl) {
      setImgSrc(school.fallbackImageUrl);
    } else {
      setImgFailed(true);
    }
  };

  const handleSaveClick = () => {
    setSaveTick((t) => t + 1);
    onToggleSave(school.id);
  };

  const handleCompareClick = () => {
    setCompareTick((t) => t + 1);
    onToggleCompare(school.id);
  };

  return (
    <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-[22px] overflow-hidden shadow-sm flex flex-col justify-between h-full">
      <button
        type="button"
        onClick={() => onSelectSchool(school)}
        className="relative aspect-[16/9] w-full shrink-0 bg-light-surface-container rounded-t-[22px] overflow-hidden block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
        aria-label={`View details for ${school.name}`}
      >
        {!imgFailed ? (
          <img
            src={imgSrc}
            width={640}
            height={360}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            alt={`${school.name} campus in ${school.city}`}
            referrerPolicy="no-referrer"
            onError={handleImageError}
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 md:hover:scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-mint-glass via-light-surface-container-low to-light-surface-container flex flex-col items-center justify-center gap-2 p-4 text-center">
            <span
              className="material-symbols-outlined text-[32px] text-light-primary/70"
              aria-hidden="true"
            >
              school
            </span>
            <span className="font-headline text-title-md text-light-on-surface">
              {school.name}
            </span>
          </div>
        )}
      </button>

      <div className="p-4 flex flex-col gap-2.5 flex-1 justify-between">
        <div>
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectSchool(school)}
              className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded-sm"
            >
              <h3 className="font-headline text-title-lg text-light-on-surface hover:text-light-primary transition-colors">
                {school.name}
              </h3>
            </button>
            <button
              type="button"
              aria-label={isSaved ? `Remove ${school.name} from saved` : `Save ${school.name}`}
              aria-pressed={isSaved}
              onClick={handleSaveClick}
              className="min-h-[40px] min-w-[40px] -mr-2 -mt-1.5 flex items-center justify-center rounded-full text-light-primary hover:bg-mint-glass/70 active:scale-[0.86] transition-[transform,opacity] duration-[120ms] ease-out shrink-0"
            >
              <span
                key={saveTick}
                className={`material-symbols-outlined text-[21px] ${
                  saveTick > 0 ? 'animate-save-pop' : ''
                }`}
                style={isSaved ? { fontVariationSettings: "'FILL' 1" } : undefined}
                aria-hidden="true"
              >
                {isSaved ? 'bookmark' : 'bookmark_border'}
              </span>
            </button>
          </div>

          <p className="font-body text-body-md text-light-on-surface-variant flex items-center gap-1 mt-0.5">
            <span
              className="material-symbols-outlined text-[16px] text-light-primary"
              aria-hidden="true"
            >
              location_on
            </span>
            <span>
              {school.locality}, {school.city}
            </span>
          </p>

          <p className="font-label text-label-sm text-light-on-surface-variant mt-1.5">
            {school.classesLabel}
          </p>
        </div>

        <footer className="pt-2 border-t border-light-outline-variant/60 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={isCompared}
            onClick={handleCompareClick}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 -ml-2.5 min-h-[36px] rounded-full border font-label text-label-md active:scale-[0.95] transition-[transform,opacity] duration-[120ms] ease-out whitespace-nowrap ${
              isCompared
                ? 'bg-mint-glass border-mint-border text-light-primary'
                : 'border-transparent text-light-primary hover:opacity-80'
            }`}
          >
            <span
              key={compareTick}
              className={`material-symbols-outlined text-[18px] ${
                compareTick > 0 ? 'animate-save-pop' : ''
              }`}
              aria-hidden="true"
            >
              {isCompared ? 'check' : 'compare_arrows'}
            </span>
            <span>{isCompared ? 'Added to compare' : 'Compare'}</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSchool(school)}
            className="min-h-[36px] px-1 font-label text-label-sm text-light-on-surface-variant hover:text-light-primary active:opacity-70 transition-opacity duration-[120ms] whitespace-nowrap"
          >
            Details
          </button>
        </footer>
      </div>
    </article>
  );
};
