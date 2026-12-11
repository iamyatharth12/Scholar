import React, { useEffect, useRef, useState } from 'react';
import { fetchSchoolsCount } from '../api/schoolsApi';
import {
  AdmissionClassOption,
  BoardType,
  CityName,
  FacilityKey,
  MediumType,
  SchoolFilters,
  SchoolTypeTag,
  StreamType,
  TuitionBracket,
} from '../types/school';
import { DEFAULT_FILTERS } from '../utils/filterSchools';

interface FiltersDrawerProps {
  open: boolean;
  filters: SchoolFilters;
  onClose: () => void;
  onApply: (nextFilters: SchoolFilters) => void;
}

const CITIES: CityName[] = ['Guwahati', 'Nagaon', 'Tezpur', 'Jorhat', 'Dibrugarh'];
const BOARDS: BoardType[] = ['CBSE', 'SEBA / AHSEC', 'ICSE / ISC', 'IB'];
const ADMISSION_CLASSES: AdmissionClassOption[] = [
  'All classes',
  'Nursery',
  'Class 1',
  'Class 6',
  'Class 9',
  'Class 11',
  'Class 12',
];
const MEDIUMS: MediumType[] = ['English', 'Assamese', 'Hindi', 'Bilingual'];
const STREAMS: StreamType[] = ['Science', 'Commerce', 'Arts'];
const TUITION_BRACKETS: TuitionBracket[] = [
  'Under ₹50,000',
  '₹50,000 – ₹1,00,000',
  '₹1,00,000 – ₹2,00,000',
  'Above ₹2,00,000',
];
const SCHOOL_TYPES: SchoolTypeTag[] = [
  'Co-ed',
  'Boys',
  'Girls',
  'Day school',
  'Boarding',
];
const FACILITIES: { key: FacilityKey; label: string; fullSpan?: boolean }[] = [
  { key: 'bus', label: 'Bus transport' },
  { key: 'sports', label: 'Sports' },
  { key: 'scienceLabs', label: 'Science labs' },
  { key: 'computerLabs', label: 'Computer labs' },
  { key: 'accessibility', label: 'Accessibility features', fullSpan: true },
];

function toggleItem<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export const FiltersDrawer: React.FC<FiltersDrawerProps> = ({
  open,
  filters,
  onClose,
  onApply,
}) => {
  const [draft, setDraft] = useState<SchoolFilters>(filters);
  const [isMounted, setIsMounted] = useState(open);
  const [isVisible, setIsVisible] = useState(open);

  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);

  useEffect(() => {
    if (open) {
      setDraft(filters);
      setDragY(0);
      setIsDragging(false);
      setIsMounted(true);

      if (prefersReducedMotion()) {
        setIsVisible(true);
        return;
      }

      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }

    setIsVisible(false);
    setDragY(0);
    setIsDragging(false);

    if (prefersReducedMotion()) {
      setIsMounted(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsMounted(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, filters]);

  useEffect(() => {
    if (!isMounted) return;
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
  }, [isMounted, onClose]);

  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [countLoading, setCountLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setCountLoading(true);
    const timer = window.setTimeout(() => {
      fetchSchoolsCount(draft, controller.signal)
        .then((count) => {
          setPreviewCount(count);
          setCountLoading(false);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setCountLoading(false);
        });
    }, 120);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, draft]);

  if (!isMounted) return null;

  const showStreams =
    draft.admissionClass === 'Class 11' || draft.admissionClass === 'Class 12';

  const chipClass = (active: boolean) =>
    `px-3 py-1.5 rounded-full font-label text-label-sm border transition-[transform,opacity] duration-[120ms] ease-out active:scale-95 whitespace-nowrap ${
      active
        ? 'bg-light-primary text-light-on-primary border-light-primary'
        : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:bg-mint-glass'
    }`;

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 768) return;
    // Ignore taps on the close button
    if ((e.target as HTMLElement).closest('button')) return;
    dragStartYRef.current = e.clientY;
    dragStartTimeRef.current = performance.now();
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    setDragY(delta > 0 ? delta : 0);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || dragStartYRef.current === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const delta = Math.max(0, e.clientY - dragStartYRef.current);
    const elapsed = Math.max(1, performance.now() - dragStartTimeRef.current);
    const velocity = delta / elapsed;

    dragStartYRef.current = null;
    setIsDragging(false);

    if (delta > 96 || velocity > 0.45) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };

  const scrimOpacity = !isVisible
    ? 0
    : isDragging
      ? Math.max(0.15, 1 - dragY / 360)
      : 1;

  return (
    <div className="fixed inset-0 z-40">
      {/* Scrim */}
      <div
        className={`fixed inset-0 bg-light-on-surface/30 md:bg-light-on-surface/25 ${
          isDragging
            ? ''
            : isVisible
              ? 'transition-opacity duration-[220ms] ease-[cubic-bezier(0.2,0,0,1)]'
              : 'transition-opacity duration-[180ms] ease-[cubic-bezier(0.3,0,1,1)]'
        }`}
        style={{ opacity: scrimOpacity }}
        aria-hidden="true"
        onClick={onClose}
      />

      {/* Responsive Right Drawer (Desktop) / Bottom Sheet (Mobile) */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="filters-drawer-title"
        style={
          isDragging && dragY > 0
            ? { transform: `translate3d(0, ${dragY}px, 0)` }
            : undefined
        }
        className={`fixed inset-x-0 bottom-0 top-14 rounded-t-[30px] scholr-sheet-surface md:inset-x-auto md:top-0 md:right-0 md:bottom-0 md:w-[420px] md:max-w-full md:rounded-none md:rounded-l-[30px] md:scholr-drawer-surface z-50 flex flex-col overflow-hidden will-change-transform ${
          isDragging
            ? 'transition-none'
            : isVisible
              ? 'translate-y-0 md:translate-x-0 transition-transform duration-[220ms] ease-[cubic-bezier(0.2,0,0,1)]'
              : 'translate-y-full md:translate-y-0 md:translate-x-full transition-transform duration-[180ms] ease-[cubic-bezier(0.3,0,1,1)]'
        }`}
      >
        {/* Mobile drag handle + Header (swipe down from here to dismiss) */}
        <header
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          className="pt-2.5 pb-3 px-4 md:px-6 md:py-4 border-b border-light-outline-variant shrink-0 touch-none select-none cursor-grab active:cursor-grabbing md:cursor-auto"
        >
          <div
            aria-hidden="true"
            className="w-10 h-1.5 rounded-full bg-light-outline-variant mx-auto mb-2.5 md:hidden"
          />
          <div className="flex items-center justify-between">
            <h2
              id="filters-drawer-title"
              className="font-headline text-headline-sm text-light-on-surface"
            >
              Filters
            </h2>
            <button
              type="button"
              aria-label="Close filters"
              onClick={onClose}
              className="p-1.5 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-light-on-surface hover:bg-light-surface-container-low active:scale-90 transition-[transform,opacity] duration-[120ms] ease-out"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        </header>

        {/* Scrollable Filter Groups */}
        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 md:py-5 flex flex-col gap-5 md:gap-6">
          {/* 1. Location */}
          <section className="flex flex-col gap-2.5 md:gap-3">
            <h3 className="font-title text-title-md text-light-on-surface">Location</h3>
            <div className="grid grid-cols-2 gap-2 md:gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  City
                </span>
                <select
                  value={draft.city}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      city: e.target.value as CityName | '',
                    }))
                  }
                  className="w-full px-3 py-2 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-body text-body-md focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none"
                >
                  <option value="">All cities</option>
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Locality
                </span>
                <input
                  type="text"
                  value={draft.locality}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, locality: e.target.value }))
                  }
                  placeholder="e.g. Panbazar, Beltola"
                  className="w-full px-3 py-2 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-body text-body-md placeholder:text-light-on-surface-variant focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none"
                />
              </label>
            </div>
          </section>

          <hr className="border-light-outline-variant/60" />

          {/* 2. Academics */}
          <section className="flex flex-col gap-3">
            <h3 className="font-title text-title-md text-light-on-surface">Academics</h3>

            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Board
              </span>
              <div className="flex flex-wrap gap-2">
                {BOARDS.map((board) => {
                  const pressed = draft.boards.includes(board);
                  return (
                    <button
                      key={board}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          boards: toggleItem(prev.boards, board),
                        }))
                      }
                      className={chipClass(pressed)}
                    >
                      {board}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 md:gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Admission class
                </span>
                <select
                  value={draft.admissionClass}
                  onChange={(e) => {
                    const nextClass = e.target.value as AdmissionClassOption;
                    setDraft((prev) => ({
                      ...prev,
                      admissionClass: nextClass,
                      streams:
                        nextClass === 'Class 11' || nextClass === 'Class 12'
                          ? prev.streams
                          : [],
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-body text-body-md focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none"
                >
                  {ADMISSION_CLASSES.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Medium
                </span>
                <select
                  value={draft.medium}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      medium: e.target.value as MediumType | '',
                    }))
                  }
                  className="w-full px-3 py-2 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-body text-body-md focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none"
                >
                  <option value="">All mediums</option>
                  {MEDIUMS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* 3. Streams (when Class 11 or 12 selected) */}
          {showStreams && (
            <>
              <hr className="border-light-outline-variant/60" />
              <section className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-title text-title-md text-light-on-surface">
                    Streams
                  </h3>
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    For Class 11–12
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {STREAMS.map((stream) => {
                    const pressed = draft.streams.includes(stream);
                    return (
                      <button
                        key={stream}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            streams: toggleItem(prev.streams, stream),
                          }))
                        }
                        className={chipClass(pressed)}
                      >
                        {stream}
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          <hr className="border-light-outline-variant/60" />

          {/* 4. Annual tuition */}
          <section className="flex flex-col gap-2.5 md:gap-3">
            <h3 className="font-title text-title-md text-light-on-surface">
              Annual tuition
            </h3>
            <div className="flex flex-wrap gap-2">
              {TUITION_BRACKETS.map((bracket) => {
                const pressed = draft.tuitionBrackets.includes(bracket);
                return (
                  <button
                    key={bracket}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        tuitionBrackets: toggleItem(prev.tuitionBrackets, bracket),
                      }))
                    }
                    className={chipClass(pressed)}
                  >
                    {bracket}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.includeUnpublishedFees}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    includeUnpublishedFees: e.target.checked,
                  }))
                }
                className="w-4 h-4 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
              />
              <span className="font-body text-body-md text-light-on-surface">
                Include schools with unpublished fees
              </span>
            </label>
          </section>

          <hr className="border-light-outline-variant/60" />

          {/* 5. Admissions */}
          <section className="flex flex-col gap-2.5">
            <h3 className="font-title text-title-md text-light-on-surface">
              Admissions
            </h3>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.admissionsOpenOnly}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    admissionsOpenOnly: e.target.checked,
                  }))
                }
                className="w-4 h-4 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
              />
              <span className="font-body text-body-md text-light-on-surface">
                Open for{' '}
                {draft.admissionClass === 'All classes'
                  ? 'admissions'
                  : draft.admissionClass}{' '}
                (where confirmed)
              </span>
            </label>
          </section>

          <hr className="border-light-outline-variant/60" />

          {/* 6. School type */}
          <section className="flex flex-col gap-2.5">
            <h3 className="font-title text-title-md text-light-on-surface">
              School type
            </h3>
            <div className="flex flex-wrap gap-2">
              {SCHOOL_TYPES.map((type) => {
                const pressed = draft.schoolTypes.includes(type);
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        schoolTypes: toggleItem(prev.schoolTypes, type),
                      }))
                    }
                    className={chipClass(pressed)}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
          </section>

          <hr className="border-light-outline-variant/60" />

          {/* 7. Facilities */}
          <section className="flex flex-col gap-2.5 pb-2">
            <h3 className="font-title text-title-md text-light-on-surface">
              Facilities
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {FACILITIES.map((fac) => {
                const checked = draft.facilities.includes(fac.key);
                return (
                  <label
                    key={fac.key}
                    className={`flex items-center gap-2 cursor-pointer ${
                      fac.fullSpan ? 'col-span-2' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setDraft((prev) => ({
                          ...prev,
                          facilities: toggleItem(prev.facilities, fac.key),
                        }))
                      }
                      className="w-4 h-4 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                    />
                    <span className="font-body text-body-md text-light-on-surface">
                      {fac.label}
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
        </div>

        {/* Pinned Footer */}
        <footer
          style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}
          className="px-4 md:px-6 pt-3.5 md:py-4 border-t border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-3 shrink-0"
        >
          <button
            type="button"
            onClick={() =>
              setDraft({
                ...DEFAULT_FILTERS,
                query: draft.query,
              })
            }
            className="px-4 py-2.5 min-h-[44px] rounded-[14px] border border-light-outline-variant text-light-on-surface font-label text-label-md md:text-label-lg hover:bg-light-surface-container-low active:scale-[0.97] transition-[transform,opacity] duration-[120ms] ease-out whitespace-nowrap"
          >
            Clear all
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
            className="flex-1 px-4 md:px-5 py-2.5 min-h-[44px] rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:opacity-95 active:scale-[0.98] transition-[transform,opacity] duration-[120ms] ease-out whitespace-nowrap tabular-nums"
          >
            {previewCount === null
              ? 'Show matching schools'
              : countLoading
                ? `Show ${previewCount.toLocaleString('en-US')} ${previewCount === 1 ? 'school' : 'schools'}…`
                : `Show ${previewCount.toLocaleString('en-US')} ${previewCount === 1 ? 'school' : 'schools'}`}
          </button>
        </footer>
      </aside>
    </div>
  );
};
