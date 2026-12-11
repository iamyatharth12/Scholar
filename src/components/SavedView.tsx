import React from 'react';
import { SchoolCardSummary } from '../types/school';
import { SchoolCard } from './SchoolCard';

interface SavedViewProps {
  schools: SchoolCardSummary[];
  savedIds: string[];
  compareIds: string[];
  onToggleSave: (id: string) => void;
  onToggleCompare: (id: string) => void;
  onSelectSchool: (school: SchoolCardSummary) => void;
  onBrowseSchools: () => void;
}

export const SavedView: React.FC<SavedViewProps> = ({
  schools,
  savedIds,
  compareIds,
  onToggleSave,
  onToggleCompare,
  onSelectSchool,
  onBrowseSchools,
}) => {
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-light-on-surface">
          Saved schools
        </h1>
        <span className="font-body text-body-md text-light-on-surface-variant tabular-nums">
          {schools.length} {schools.length === 1 ? 'school' : 'schools'}
        </span>
      </div>

      {schools.length === 0 ? (
        <div className="liquid-frost liquid-frost-search p-8 md:p-12 text-center flex flex-col items-center gap-3">
          <span
            className="material-symbols-outlined text-[36px] text-light-primary"
            aria-hidden="true"
          >
            bookmark_border
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            No saved schools yet
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
            Tap the bookmark icon on any school in Discover to shortlist campuses for your family.
          </p>
          <button
            type="button"
            onClick={onBrowseSchools}
            className="mt-2 px-5 py-2.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:opacity-95 transition-opacity"
          >
            Explore schools
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 items-stretch">
          {schools.map((school) => (
            <SchoolCard
              key={school.id}
              school={school}
              isSaved={savedIds.includes(school.id)}
              isCompared={compareIds.includes(school.id)}
              onToggleSave={onToggleSave}
              onToggleCompare={onToggleCompare}
              onSelectSchool={onSelectSchool}
            />
          ))}
        </div>
      )}
    </section>
  );
};
