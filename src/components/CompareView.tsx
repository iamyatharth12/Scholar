import React from 'react';
import { School } from '../types/school';

interface CompareViewProps {
  schools: School[];
  onRemoveCompare: (id: string) => void;
  onClearCompare: () => void;
  onBrowseSchools: () => void;
  onSelectSchool: (school: School) => void;
}

export const CompareView: React.FC<CompareViewProps> = ({
  schools,
  onRemoveCompare,
  onClearCompare,
  onBrowseSchools,
  onSelectSchool,
}) => {
  if (schools.length === 0) {
    return (
      <section className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-light-on-surface">
            Compare schools
          </h1>
        </div>

        <div className="scholr-glass-search rounded-[22px] p-8 md:p-12 text-center flex flex-col items-center gap-3">
          <span
            className="material-symbols-outlined text-[36px] text-light-primary"
            aria-hidden="true"
          >
            compare_arrows
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            No schools selected for comparison
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
            Select Compare on up to four schools in Discover to review tuition, boards, senior secondary streams, and facilities side by side.
          </p>
          <button
            type="button"
            onClick={onBrowseSchools}
            className="mt-2 px-5 py-2.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:opacity-95 transition-opacity"
          >
            Browse schools
          </button>
        </div>
      </section>
    );
  }

  const rows: { label: string; render: (s: School) => React.ReactNode }[] = [
    {
      label: 'Location',
      render: (s) => `${s.locality}, ${s.city}`,
    },
    {
      label: 'Board',
      render: (s) => s.board,
    },
    {
      label: 'Classes offered',
      render: (s) => s.classesLabel.split('·')[1]?.trim() || s.classesLabel,
    },
    {
      label: 'Medium',
      render: (s) => s.medium,
    },
    {
      label: 'Annual tuition',
      render: (s) => <span className="tabular-nums">{s.tuitionLabel}</span>,
    },
    {
      label: 'Streams (11–12)',
      render: (s) => (s.streams.length > 0 ? s.streams.join(', ') : 'Up to Class 10'),
    },
    {
      label: 'School type',
      render: (s) => s.schoolTypes.join(' · '),
    },
    {
      label: 'Admissions open',
      render: (s) =>
        s.admissionsOpenFor.length > 0
          ? s.admissionsOpenFor.join(', ')
          : 'Enquire directly',
    },
    {
      label: 'Student–teacher ratio',
      render: (s) => <span className="tabular-nums">{s.studentTeacherRatio}</span>,
    },
    {
      label: 'Bus transport',
      render: (s) => (s.facilities.bus ? 'Available' : 'Not listed'),
    },
    {
      label: 'Science & computer labs',
      render: (s) =>
        s.facilities.scienceLabs && s.facilities.computerLabs
          ? 'Both available'
          : 'Partial',
    },
    {
      label: 'Accessibility',
      render: (s) => (s.facilities.accessibility ? 'Supported' : 'Not listed'),
    },
  ];

  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-light-on-surface">
            Compare schools
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant mt-1">
            Comparing {schools.length} {schools.length === 1 ? 'school' : 'schools'} (up to 4)
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBrowseSchools}
            className="px-3.5 py-2 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low whitespace-nowrap"
          >
            Add more
          </button>
          <button
            type="button"
            onClick={onClearCompare}
            className="px-3.5 py-2 rounded-[12px] border border-light-outline-variant text-light-on-surface-variant font-label text-label-md hover:text-light-on-surface hover:bg-light-surface-container-low whitespace-nowrap"
          >
            Clear all
          </button>
        </div>
      </div>

      {/* Desktop Side-by-Side Table */}
      <div className="hidden md:block bg-light-surface-container-lowest border border-light-outline-variant rounded-[22px] overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-light-outline-variant bg-light-surface-container-low/60">
              <th className="p-4 w-44 font-label text-label-md text-light-on-surface-variant align-top">
                Criteria
              </th>
              {schools.map((school) => (
                <th key={school.id} className="p-4 min-w-[200px] align-top">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectSchool(school)}
                      className="text-left font-headline text-title-lg text-light-on-surface hover:text-light-primary transition-colors"
                    >
                      {school.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${school.name} from compare`}
                      onClick={() => onRemoveCompare(school.id)}
                      className="p-1 rounded-full text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.label}
                className="border-b border-light-outline-variant/60 last:border-b-0"
              >
                <th className="px-4 py-3 font-label text-label-md text-light-on-surface-variant font-medium">
                  {row.label}
                </th>
                {schools.map((school) => (
                  <td
                    key={school.id}
                    className="px-4 py-3 font-body text-body-md text-light-on-surface"
                  >
                    {row.render(school)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Comparison Cards */}
      <div className="flex md:hidden flex-col gap-4">
        {schools.map((school) => (
          <article
            key={school.id}
            className="bg-light-surface-container-lowest border border-light-outline-variant rounded-[22px] p-4 shadow-sm flex flex-col gap-3"
          >
            <div className="flex items-start justify-between gap-2 border-b border-light-outline-variant/60 pb-2.5">
              <button
                type="button"
                onClick={() => onSelectSchool(school)}
                className="text-left font-headline text-title-lg text-light-on-surface"
              >
                {school.name}
              </button>
              <button
                type="button"
                aria-label={`Remove ${school.name} from compare`}
                onClick={() => onRemoveCompare(school.id)}
                className="p-1 rounded-full text-light-on-surface-variant"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3">
              {rows.slice(0, 8).map((row) => (
                <div key={row.label}>
                  <dt className="font-label text-label-sm text-light-on-surface-variant">
                    {row.label}
                  </dt>
                  <dd className="font-body text-body-md text-light-on-surface mt-0.5">
                    {row.render(school)}
                  </dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
};
