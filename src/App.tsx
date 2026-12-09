import { useEffect, useMemo, useState } from 'react';
import { CompareView } from './components/CompareView';
import { FiltersDrawer } from './components/FiltersDrawer';
import { LoginView } from './components/LoginView';
import { Navbar } from './components/Navbar';
import { SavedView } from './components/SavedView';
import { SchoolCard } from './components/SchoolCard';
import { SchoolDetailModal } from './components/SchoolDetailModal';
import { SearchPanel } from './components/SearchPanel';
import { ASSAM_SCHOOLS } from './data/schools';
import {
  AppTab,
  CityName,
  School,
  SchoolFilters,
  SortOption,
  UserSession,
} from './types/school';
import {
  DEFAULT_FILTERS,
  filterSchools,
  getActiveFilterChips,
  sortSchools,
} from './utils/filterSchools';

const STORAGE_SAVED_KEY = 'scholr_saved_ids_v1';
const STORAGE_COMPARE_KEY = 'scholr_compare_ids_v1';
const STORAGE_USER_KEY = 'scholr_user_v1';

function readStoredIds(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredUser(): UserSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UserSession;
  } catch {
    return null;
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('discover');
  const [showLogin, setShowLogin] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState<SchoolFilters>(DEFAULT_FILTERS);
  const [sortBy, setSortBy] = useState<SortOption>('relevance');

  const [savedIds, setSavedIds] = useState<string[]>(() =>
    readStoredIds(STORAGE_SAVED_KEY),
  );
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    readStoredIds(STORAGE_COMPARE_KEY),
  );
  const [user, setUser] = useState<UserSession | null>(() => readStoredUser());
  const [selectedSchool, setSelectedSchool] = useState<School | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [discoverFadeKey, setDiscoverFadeKey] = useState(0);

  useEffect(() => {
    localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(savedIds));
  }, [savedIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_COMPARE_KEY, JSON.stringify(compareIds));
  }, [compareIds]);

  useEffect(() => {
    if (user) {
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_USER_KEY);
    }
  }, [user]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const activeChips = useMemo(() => getActiveFilterChips(filters), [filters]);
  const hasActiveFilters = activeChips.length > 0 || filters.query.trim().length > 0;

  const filteredSchools = useMemo(() => {
    const matched = filterSchools(ASSAM_SCHOOLS, filters);
    return sortSchools(matched, sortBy);
  }, [filters, sortBy]);

  const savedSchools = useMemo(
    () => ASSAM_SCHOOLS.filter((s) => savedIds.includes(s.id)),
    [savedIds],
  );

  const compareSchools = useMemo(
    () =>
      compareIds
        .map((id) => ASSAM_SCHOOLS.find((s) => s.id === id))
        .filter((s): s is School => Boolean(s)),
    [compareIds],
  );

  const handleToggleSave = (id: string) => {
    setSavedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleToggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 4) {
        setToastMessage('You can compare up to 4 schools at a time.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSelectCityChip = (city: CityName) => {
    setFilters((prev) => ({
      ...prev,
      city: prev.city === city ? '' : city,
    }));
  };

  if (showLogin) {
    return (
      <LoginView
        onSuccess={(signedInUser) => {
          setUser(signedInUser);
          setActiveTab('discover');
          setDiscoverFadeKey((k) => k + 1);
          setShowLogin(false);
          setToastMessage(`Signed in as ${signedInUser.name}`);
        }}
        onCancel={() => setShowLogin(false)}
      />
    );
  }

  return (
    <div
      key={discoverFadeKey}
      className={`min-h-screen w-full flex flex-col bg-light-surface text-light-on-surface relative overflow-x-clip ${
        discoverFadeKey > 0 ? 'animate-discover-reveal' : ''
      }`}
    >
      {/* Subtle atmospheric blurred blue aura behind floating header & search glass */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-[360px] overflow-hidden"
      >
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[680px] h-[220px] rounded-full bg-[#8CB8FF]/28 blur-[80px]" />
        <div className="absolute top-20 left-[12%] w-[360px] h-[180px] rounded-full bg-[#9EC5FF]/20 blur-[90px]" />
        <div className="absolute top-24 right-[12%] w-[360px] h-[180px] rounded-full bg-[#9EC5FF]/20 blur-[90px]" />
      </div>

      <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        compareCount={compareIds.length}
        savedCount={savedIds.length}
        user={user}
        onOpenLogin={() => setShowLogin(true)}
        onSignOut={() => {
          setUser(null);
          setToastMessage('Signed out');
        }}
      />

      <main
        style={{ paddingBottom: 'calc(7.75rem + env(safe-area-inset-bottom))' }}
        className="relative z-10 w-full max-w-[960px] mx-auto px-gutter-md md:px-gutter-lg pt-3 md:pt-9 md:!pb-14 flex flex-col gap-5 md:gap-7"
      >
        {activeTab === 'discover' && (
          <>
            {/* 1. Compact Heading */}
            <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-light-on-surface">
              Find a school in Assam
            </h1>

            {/* 2 & 3. Frosted Search Panel + City Shortcuts */}
            <SearchPanel
              query={filters.query}
              city={filters.city}
              onSearchSubmit={(query, city) =>
                setFilters((prev) => ({ ...prev, query, city }))
              }
              onSelectCityChip={handleSelectCityChip}
            />

            {/* 4. Browse Schools + Filters & Sort */}
            <section aria-label="Browse schools" className="flex flex-col gap-3.5 md:gap-5">
              {/* Desktop Header Row */}
              <div className="hidden md:flex items-center justify-between gap-4">
                <div className="flex items-baseline gap-3">
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    Browse schools
                  </h2>
                  {hasActiveFilters && (
                    <span className="font-body text-body-md text-light-on-surface-variant tabular-nums">
                      {filteredSchools.length}{' '}
                      {filteredSchools.length === 1 ? 'school' : 'schools'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(true)}
                    className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-[12px] font-label text-label-md border active:scale-[0.97] transition-[transform,opacity] duration-[120ms] ease-out whitespace-nowrap ${
                      activeChips.length > 0
                        ? 'bg-mint-glass text-light-primary border-mint-border hover:opacity-90'
                        : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:bg-light-surface-container-low'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      tune
                    </span>
                    <span>
                      {activeChips.length > 0
                        ? `Filters · ${activeChips.length}`
                        : 'Filters'}
                    </span>
                  </button>

                  <label htmlFor="sort-select-desktop" className="sr-only">
                    Sort by
                  </label>
                  <select
                    id="sort-select-desktop"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="px-3.5 py-2 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
                  >
                    <option value="relevance">Sort by: Relevance</option>
                    <option value="name">Sort by: Name (A–Z)</option>
                    <option value="city">Sort by: City</option>
                    <option value="tuition-asc">Sort by: Tuition (Low to High)</option>
                  </select>
                </div>
              </div>

              {/* Mobile Header Row */}
              <div className="flex md:hidden flex-col gap-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Browse schools
                  </h2>
                  {hasActiveFilters && (
                    <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums shrink-0">
                      {filteredSchools.length}{' '}
                      {filteredSchools.length === 1 ? 'school' : 'schools'}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-[12px] border font-label text-label-sm shrink-0 active:scale-[0.96] transition-[transform,opacity] duration-[120ms] ease-out ${
                      activeChips.length > 0
                        ? 'bg-mint-glass border-mint-border text-light-primary'
                        : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      tune
                    </span>
                    <span>
                      {activeChips.length > 0
                        ? `Filters · ${activeChips.length}`
                        : 'Filters'}
                    </span>
                  </button>

                  <select
                    aria-label="Sort by"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="px-2.5 py-1.5 min-h-[38px] rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-sm focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none"
                  >
                    <option value="relevance">Sort by: Relevance</option>
                    <option value="name">Name (A–Z)</option>
                    <option value="city">City</option>
                    <option value="tuition-asc">Tuition (Low–High)</option>
                  </select>
                </div>
              </div>

              {/* Removable Active Filter Chips */}
              {activeChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {activeChips.map((chip) => (
                    <span
                      key={chip.id}
                      className="inline-flex items-center gap-1 md:gap-1.5 pl-3 pr-2 py-1 rounded-full bg-mint-glass border border-mint-border text-light-on-primary-container font-label text-label-sm md:text-label-md"
                    >
                      <span>{chip.label}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${chip.label}`}
                        onClick={() => setFilters((prev) => chip.onRemove(prev))}
                        className="inline-flex items-center justify-center w-4 h-4 rounded-full hover:bg-light-primary/15"
                      >
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          close
                        </span>
                      </button>
                    </span>
                  ))}
                  {activeChips.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...DEFAULT_FILTERS,
                          query: prev.query,
                        }))
                      }
                      className="font-label text-label-sm text-light-primary underline underline-offset-4 px-1 hover:opacity-80"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              )}

              {/* 5. Responsive School Grid (2-col desktop, 1-col mobile) */}
              {filteredSchools.length === 0 ? (
                <div className="scholr-glass-search rounded-[22px] p-8 text-center flex flex-col items-center gap-3">
                  <span
                    className="material-symbols-outlined text-[34px] text-light-primary"
                    aria-hidden="true"
                  >
                    search_off
                  </span>
                  <h3 className="font-headline text-headline-sm text-light-on-surface">
                    No schools match these filters
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
                    Try clearing one of your active filters or broadening your search across cities in Assam.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_FILTERS)}
                    className="mt-1 px-4 py-2 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95"
                  >
                    Reset all filters
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 items-stretch">
                  {filteredSchools.map((school) => (
                    <SchoolCard
                      key={school.id}
                      school={school}
                      isSaved={savedIds.includes(school.id)}
                      isCompared={compareIds.includes(school.id)}
                      onToggleSave={handleToggleSave}
                      onToggleCompare={handleToggleCompare}
                      onSelectSchool={setSelectedSchool}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'compare' && (
          <CompareView
            schools={compareSchools}
            onRemoveCompare={(id) =>
              setCompareIds((prev) => prev.filter((item) => item !== id))
            }
            onClearCompare={() => setCompareIds([])}
            onBrowseSchools={() => setActiveTab('discover')}
            onSelectSchool={setSelectedSchool}
          />
        )}

        {activeTab === 'saved' && (
          <SavedView
            schools={savedSchools}
            savedIds={savedIds}
            compareIds={compareIds}
            onToggleSave={handleToggleSave}
            onToggleCompare={handleToggleCompare}
            onSelectSchool={setSelectedSchool}
            onBrowseSchools={() => setActiveTab('discover')}
          />
        )}
      </main>

      <FiltersDrawer
        open={filtersOpen}
        filters={filters}
        onClose={() => setFiltersOpen(false)}
        onApply={setFilters}
      />

      <SchoolDetailModal
        school={selectedSchool}
        isSaved={selectedSchool ? savedIds.includes(selectedSchool.id) : false}
        isCompared={selectedSchool ? compareIds.includes(selectedSchool.id) : false}
        onClose={() => setSelectedSchool(null)}
        onToggleSave={handleToggleSave}
        onToggleCompare={handleToggleCompare}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-light-on-surface text-light-surface-container-lowest font-label text-label-md shadow-lg whitespace-nowrap"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default App;
