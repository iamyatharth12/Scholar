import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fetchAuthStatus, logoutFromSupabase } from './api/authApi';
import {
  SchoolsApiError,
  SchoolsPageResponse,
  fetchSchoolById,
  fetchSchoolSummariesByIds,
  fetchSchoolsByIds,
  fetchSchoolsPage,
} from './api/schoolsApi';
import { CompareView } from './components/CompareView';
import { FiltersDrawer } from './components/FiltersDrawer';
import { LoginView } from './components/LoginView';
import { ModerationView } from './components/ModerationView';
import { Navbar } from './components/Navbar';
import { Pagination } from './components/Pagination';
import { SavedView } from './components/SavedView';
import { SchoolCard } from './components/SchoolCard';
import { SchoolDetailModal } from './components/SchoolDetailModal';
import { SearchPanel } from './components/SearchPanel';
import type { AuthUser } from './types/contributions';
import {
  AppTab,
  CityName,
  School,
  SchoolCardSummary,
  SchoolFilters,
  SortOption,
} from './types/school';
import { DEFAULT_FILTERS, getActiveFilterChips } from './utils/filterSchools';
import {
  dispatchScrollSync,
  loadScrollPosition,
  readScrollTop,
  saveScrollPosition,
  scrollToElementTop,
  writeScrollTop,
} from './utils/scrollRestoration';
import {
  AppUrlState,
  getDiscoverQueryKey,
  parseAppUrlState,
  serializeAppUrlState,
} from './utils/urlState';

const STORAGE_SAVED_KEY = 'scholr_saved_ids_v1';
const STORAGE_COMPARE_KEY = 'scholr_compare_ids_v1';
const MAX_PAGE_CACHE_ENTRIES = 40;
const SKELETON_COUNT = 24;

type PendingScrollAction =
  | { type: 'restore'; targetKey: string }
  | { type: 'heading' }
  | { type: 'heading-if-below' }
  | { type: 'none' };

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

function getScrollKeyForState(state: AppUrlState): string {
  if (state.tab === 'compare') return 'tab:compare';
  if (state.tab === 'saved') return 'tab:saved';
  const discoverKey = getDiscoverQueryKey(
    state.filters,
    state.sortBy,
    state.page,
    state.invalidPage,
    state.rawPage,
  );
  return `discover:${discoverKey}`;
}

function formatRangeSummary(result: SchoolsPageResponse): string {
  const fmt = (n: number) => n.toLocaleString('en-US');
  if (result.totalCount === 0) return '0 schools';
  if (result.outOfRange || result.items.length === 0) {
    return `${fmt(result.totalCount)} ${result.totalCount === 1 ? 'school' : 'schools'}`;
  }
  const start = (result.page - 1) * result.pageSize + 1;
  const end = start + result.items.length - 1;
  const noun = result.totalCount === 1 ? 'school' : 'schools';
  return `${fmt(start)}–${fmt(end)} of ${fmt(result.totalCount)} ${noun}`;
}

export function App() {
  const [urlState, setUrlState] = useState<AppUrlState>(() =>
    parseAppUrlState(typeof window !== 'undefined' ? window.location.search : ''),
  );
  const [showLogin, setShowLogin] = useState(false);
  const [showModeration, setShowModeration] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [savedIds, setSavedIds] = useState<string[]>(() =>
    readStoredIds(STORAGE_SAVED_KEY),
  );
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    readStoredIds(STORAGE_COMPARE_KEY),
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [discoverFadeKey, setDiscoverFadeKey] = useState(0);

  // Lightweight card summaries fetched on demand from Discover pages & Saved hydration
  const [schoolSummariesById, setSchoolSummariesById] = useState<
    Record<string, SchoolCardSummary>
  >({});
  // Full school profile records fetched strictly on demand when opening a profile or Compare tab
  const [schoolDetailsById, setSchoolDetailsById] = useState<Record<string, School>>({});

  // In-memory LRU page cache so tab switches & Back/Forward render the matching Discover page immediately
  const pageCacheRef = useRef<Map<string, SchoolsPageResponse>>(new Map());
  const [pageCacheVersion, setPageCacheVersion] = useState(0);

  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const discoverReqSeqRef = useRef(0);

  const [hydratingSavedCompare, setHydratingSavedCompare] = useState(false);
  const [selectedSchoolLoading, setSelectedSchoolLoading] = useState(false);
  const [selectedSchoolError, setSelectedSchoolError] = useState<string | null>(null);
  const [selectedSchoolRetryTick, setSelectedSchoolRetryTick] = useState(0);

  const browseHeadingRef = useRef<HTMLDivElement>(null);
  const pendingScrollRef = useRef<PendingScrollAction | null>({
    type: 'restore',
    targetKey: getScrollKeyForState(urlState),
  });
  const isApplyingScrollRef = useRef(false);
  const openedSchoolViaPushRef = useRef(false);
  const urlStateRef = useRef<AppUrlState>(urlState);
  urlStateRef.current = urlState;

  const { tab: activeTab, page, invalidPage, rawPage, schoolId, filters, sortBy } = urlState;

  const discoverQueryKey = useMemo(
    () => getDiscoverQueryKey(filters, sortBy, page, invalidPage, rawPage),
    [filters, sortBy, page, invalidPage, rawPage],
  );

  const currentScrollKey = useMemo(() => getScrollKeyForState(urlState), [urlState]);
  const currentScrollKeyRef = useRef(currentScrollKey);
  currentScrollKeyRef.current = currentScrollKey;

  const activeDiscoverResult = useMemo(() => {
    void pageCacheVersion;
    if (invalidPage) return null;
    return pageCacheRef.current.get(discoverQueryKey) ?? null;
  }, [discoverQueryKey, invalidPage, pageCacheVersion]);

  const mergeSchoolSummaries = useCallback((list: SchoolCardSummary[]) => {
    if (list.length === 0) return;
    setSchoolSummariesById((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of list) {
        if (!next[s.id]) {
          next[s.id] = s;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const mergeSchoolDetails = useCallback((list: School[]) => {
    if (list.length === 0) return;
    setSchoolDetailsById((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of list) {
        if (!next[s.id]) {
          next[s.id] = s;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setSchoolSummariesById((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of list) {
        if (!next[s.id]) {
          next[s.id] = {
            id: s.id,
            name: s.name,
            locality: s.locality,
            city: s.city,
            board: s.board,
            classesLabel: s.classesLabel,
            imageUrl: s.imageUrl,
            fallbackImageUrl: s.fallbackImageUrl,
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  // Restore authenticated session from HttpOnly cookie on initial load without altering URL/route
  useEffect(() => {
    const controller = new AbortController();
    fetchAuthStatus(controller.signal)
      .then((status) => {
        setUser(status.user ?? null);
        setAuthLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setUser(null);
        setAuthLoading(false);
      });
    return () => controller.abort();
  }, []);

  // Disable browser automatic scroll restoration so our layout-ready restoration owns Back/Forward cleanly
  useEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      const prev = window.history.scrollRestoration;
      window.history.scrollRestoration = 'manual';
      return () => {
        window.history.scrollRestoration = prev;
      };
    }
  }, []);

  // Continuously save scroll position for the active tab/page while browsing so hardware Back always has latest Y
  useEffect(() => {
    let rafId: number | null = null;
    const onScroll = () => {
      if (
        isApplyingScrollRef.current ||
        pendingScrollRef.current !== null ||
        showLogin ||
        urlStateRef.current.schoolId
      ) {
        return;
      }
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (
          isApplyingScrollRef.current ||
          pendingScrollRef.current !== null ||
          showLogin ||
          urlStateRef.current.schoolId
        ) {
          return;
        }
        saveScrollPosition(currentScrollKeyRef.current, readScrollTop());
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [showLogin]);

  // Browser Back & Forward handling
  useEffect(() => {
    const onPopState = () => {
      const next = parseAppUrlState(window.location.search);
      const prev = urlStateRef.current;

      // Returning from a school modal or navigating between tabs/pages via browser history -> restore saved Y
      if (!next.schoolId) {
        openedSchoolViaPushRef.current = false;
        pendingScrollRef.current = {
          type: 'restore',
          targetKey: getScrollKeyForState(next),
        };
      } else if (!prev.schoolId) {
        // Pressed Forward into a school profile; keep current scroll untouched behind the modal
        pendingScrollRef.current = { type: 'none' };
      }

      setUrlState(next);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const commitUrlState = useCallback(
    (
      next: AppUrlState,
      options: { historyMode: 'push' | 'replace'; scrollAction: PendingScrollAction },
    ) => {
      const current = urlStateRef.current;
      // Persist current scroll position before switching views (unless a modal/login overlay is currently active)
      if (!current.schoolId && !showLogin) {
        saveScrollPosition(getScrollKeyForState(current), readScrollTop());
      }

      const nextUrl = serializeAppUrlState(next);
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl !== currentUrl) {
        if (options.historyMode === 'push') {
          window.history.pushState(null, '', nextUrl);
        } else {
          window.history.replaceState(null, '', nextUrl);
        }
      }

      pendingScrollRef.current = options.scrollAction;
      setUrlState(next);
    },
    [showLogin],
  );

  // Fetch paginated Discover schools from backend (Supabase or 1,000-school catalog fallback)
  // Uses AbortController + sequence counter so a slow earlier request can NEVER overwrite the latest page.
  useEffect(() => {
    if (activeTab !== 'discover') return;
    if (invalidPage) {
      setDiscoverLoading(false);
      setDiscoverError(null);
      return;
    }

    const cached = pageCacheRef.current.get(discoverQueryKey);
    if (cached && retryTick === 0) {
      setDiscoverLoading(false);
      setDiscoverError(null);
      mergeSchoolSummaries(cached.items);
      return;
    }

    const controller = new AbortController();
    const seq = ++discoverReqSeqRef.current;
    setDiscoverLoading(true);
    setDiscoverError(null);

    fetchSchoolsPage({ filters, sortBy, page }, controller.signal)
      .then((result) => {
        if (seq !== discoverReqSeqRef.current) return;

        // Refresh LRU entry
        pageCacheRef.current.delete(discoverQueryKey);
        pageCacheRef.current.set(discoverQueryKey, result);
        if (pageCacheRef.current.size > MAX_PAGE_CACHE_ENTRIES) {
          const oldest = pageCacheRef.current.keys().next().value;
          if (oldest !== undefined) pageCacheRef.current.delete(oldest);
        }

        mergeSchoolSummaries(result.items);
        setPageCacheVersion((v) => v + 1);
        setDiscoverLoading(false);
        setDiscoverError(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== discoverReqSeqRef.current) return;

        const message =
          err instanceof SchoolsApiError
            ? err.message
            : 'Unable to load schools. Check your connection and try again.';
        setDiscoverError(message);
        setDiscoverLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [
    activeTab,
    discoverQueryKey,
    filters,
    invalidPage,
    mergeSchoolSummaries,
    page,
    retryTick,
    sortBy,
  ]);

  // Hydrate Saved or Compare strictly on demand when that tab is open (zero requests while on Discover)
  useEffect(() => {
    if (activeTab === 'discover') {
      setHydratingSavedCompare(false);
      return;
    }

    if (activeTab === 'saved') {
      const neededIds = savedIds.filter((id) => !schoolSummariesById[id]);
      if (neededIds.length === 0) {
        setHydratingSavedCompare(false);
        return;
      }

      const controller = new AbortController();
      setHydratingSavedCompare(true);

      fetchSchoolSummariesByIds(neededIds, controller.signal)
        .then((items) => {
          mergeSchoolSummaries(items);
          setHydratingSavedCompare(false);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setHydratingSavedCompare(false);
        });

      return () => controller.abort();
    }

    if (activeTab === 'compare') {
      const neededIds = compareIds.filter((id) => !schoolDetailsById[id]);
      if (neededIds.length === 0) {
        setHydratingSavedCompare(false);
        return;
      }

      const controller = new AbortController();
      setHydratingSavedCompare(true);

      fetchSchoolsByIds(neededIds, controller.signal)
        .then((items) => {
          mergeSchoolDetails(items);
          setHydratingSavedCompare(false);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setHydratingSavedCompare(false);
        });

      return () => controller.abort();
    }
  }, [
    activeTab,
    savedIds,
    compareIds,
    schoolSummariesById,
    schoolDetailsById,
    mergeSchoolSummaries,
    mergeSchoolDetails,
  ]);

  // Fetch full school details strictly when a school profile opens (?school=<id>)
  useEffect(() => {
    if (!schoolId || schoolDetailsById[schoolId]) {
      setSelectedSchoolLoading(false);
      setSelectedSchoolError(null);
      return;
    }

    const controller = new AbortController();
    setSelectedSchoolLoading(true);
    setSelectedSchoolError(null);

    fetchSchoolById(schoolId, controller.signal)
      .then((school) => {
        if (school) {
          mergeSchoolDetails([school]);
        } else {
          // School ID not found; remove invalid school param without losing Discover state
          commitUrlState(
            { ...urlStateRef.current, schoolId: null },
            { historyMode: 'replace', scrollAction: { type: 'none' } },
          );
          setToastMessage('School profile not found.');
        }
        setSelectedSchoolLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setSelectedSchoolError(
          err instanceof SchoolsApiError
            ? err.message
            : 'Could not load full school details. Please try again.',
        );
        setSelectedSchoolLoading(false);
      });

    return () => controller.abort();
  }, [
    schoolId,
    schoolDetailsById,
    selectedSchoolRetryTick,
    mergeSchoolDetails,
    commitUrlState,
  ]);

  // Determine whether the current view's matching results & layout are ready for scroll restoration
  const isLayoutReadyForScroll = useMemo(() => {
    if (showLogin || schoolId) return false;
    if (activeTab === 'discover') {
      if (invalidPage) return true;
      return Boolean(activeDiscoverResult) || Boolean(discoverError);
    }
    return !hydratingSavedCompare;
  }, [
    showLogin,
    schoolId,
    activeTab,
    invalidPage,
    activeDiscoverResult,
    discoverError,
    hydratingSavedCompare,
  ]);

  // Synchronously restore or align scroll BEFORE browser paint once matching results and layout are ready
  useLayoutEffect(() => {
    const action = pendingScrollRef.current;
    if (!action || !isLayoutReadyForScroll) return;

    pendingScrollRef.current = null;

    if (action.type === 'none') {
      dispatchScrollSync(readScrollTop());
      return;
    }

    isApplyingScrollRef.current = true;
    let raf1 = 0;
    let raf2 = 0;

    const releaseGuard = () => {
      raf2 = window.requestAnimationFrame(() => {
        isApplyingScrollRef.current = false;
      });
    };

    if (action.type === 'restore') {
      const targetY = loadScrollPosition(action.targetKey);
      writeScrollTop(targetY);

      // Re-verify once after layout settles in case webfonts adjusted vertical height slightly
      raf1 = window.requestAnimationFrame(() => {
        if (Math.abs(readScrollTop() - targetY) > 2) {
          writeScrollTop(targetY);
        }
        releaseGuard();
      });
    } else if (action.type === 'heading') {
      scrollToElementTop(browseHeadingRef.current, 88, 16);
      raf1 = window.requestAnimationFrame(releaseGuard);
    } else if (action.type === 'heading-if-below') {
      const headingEl = browseHeadingRef.current;
      if (headingEl) {
        const offset = window.innerWidth >= 768 ? 88 : 16;
        const rect = headingEl.getBoundingClientRect();
        if (rect.top < offset) {
          scrollToElementTop(headingEl, 88, 16);
        } else {
          dispatchScrollSync(readScrollTop());
        }
      } else {
        dispatchScrollSync(readScrollTop());
      }
      raf1 = window.requestAnimationFrame(releaseGuard);
    }

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      isApplyingScrollRef.current = false;
    };
  }, [activeTab, discoverQueryKey, isLayoutReadyForScroll]);

  useEffect(() => {
    localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(savedIds));
  }, [savedIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_COMPARE_KEY, JSON.stringify(compareIds));
  }, [compareIds]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const activeChips = useMemo(() => getActiveFilterChips(filters), [filters]);
  const selectedSchoolDetails = schoolId ? schoolDetailsById[schoolId] ?? null : null;
  const selectedSchoolSummary = schoolId
    ? schoolSummariesById[schoolId] ?? selectedSchoolDetails ?? null
    : null;

  const savedSchools = useMemo(
    () =>
      savedIds
        .map((id) => schoolSummariesById[id])
        .filter((s): s is SchoolCardSummary => Boolean(s)),
    [savedIds, schoolSummariesById],
  );

  const compareSchools = useMemo(
    () =>
      compareIds
        .map((id) => schoolDetailsById[id])
        .filter((s): s is School => Boolean(s)),
    [compareIds, schoolDetailsById],
  );

  // Navigation & filter mutation handlers
  const handleSelectTab = useCallback(
    (nextTab: AppTab) => {
      setShowModeration(false);
      const current = urlStateRef.current;
      if (current.tab === nextTab && !current.schoolId) return;

      const nextState: AppUrlState = {
        ...current,
        tab: nextTab,
        schoolId: null,
      };
      commitUrlState(nextState, {
        historyMode: 'push',
        scrollAction: { type: 'restore', targetKey: getScrollKeyForState(nextState) },
      });
    },
    [commitUrlState],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const safePage = Math.max(1, Math.floor(nextPage));
      const current = urlStateRef.current;
      if (current.tab === 'discover' && !current.invalidPage && current.page === safePage) {
        return;
      }

      const nextState: AppUrlState = {
        ...current,
        tab: 'discover',
        page: safePage,
        invalidPage: false,
        rawPage: null,
        schoolId: null,
      };
      setRetryTick(0);
      commitUrlState(nextState, {
        historyMode: 'push',
        scrollAction: { type: 'heading' },
      });
    },
    [commitUrlState],
  );

  const handleUpdateFilters = useCallback(
    (nextFilters: SchoolFilters, scrollAction: PendingScrollAction = { type: 'heading-if-below' }) => {
      const current = urlStateRef.current;
      const nextState: AppUrlState = {
        ...current,
        tab: 'discover',
        page: 1,
        invalidPage: false,
        rawPage: null,
        schoolId: null,
        filters: nextFilters,
      };
      setRetryTick(0);
      commitUrlState(nextState, {
        historyMode: 'push',
        scrollAction,
      });
    },
    [commitUrlState],
  );

  const handleSortChange = useCallback(
    (nextSort: SortOption) => {
      const current = urlStateRef.current;
      const nextState: AppUrlState = {
        ...current,
        tab: 'discover',
        page: 1,
        invalidPage: false,
        rawPage: null,
        schoolId: null,
        sortBy: nextSort,
      };
      setRetryTick(0);
      commitUrlState(nextState, {
        historyMode: 'push',
        scrollAction: { type: 'heading-if-below' },
      });
    },
    [commitUrlState],
  );

  const handleSelectCityChip = useCallback(
    (city: CityName) => {
      const current = urlStateRef.current;
      handleUpdateFilters({
        ...current.filters,
        city: current.filters.city === city ? '' : city,
      });
    },
    [handleUpdateFilters],
  );

  const handleOpenSchool = useCallback(
    (school: SchoolCardSummary) => {
      mergeSchoolSummaries([school]);
      openedSchoolViaPushRef.current = true;
      commitUrlState(
        { ...urlStateRef.current, schoolId: school.id },
        { historyMode: 'push', scrollAction: { type: 'none' } },
      );
    },
    [commitUrlState, mergeSchoolSummaries],
  );

  const handleCloseSchool = useCallback(() => {
    if (openedSchoolViaPushRef.current) {
      openedSchoolViaPushRef.current = false;
      window.history.back();
      return;
    }
    const nextState: AppUrlState = { ...urlStateRef.current, schoolId: null };
    commitUrlState(nextState, {
      historyMode: 'replace',
      scrollAction: { type: 'restore', targetKey: getScrollKeyForState(nextState) },
    });
  }, [commitUrlState]);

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

  const handleRetryFetch = () => {
    pageCacheRef.current.delete(discoverQueryKey);
    setPageCacheVersion((v) => v + 1);
    setDiscoverError(null);
    setRetryTick((t) => t + 1);
  };

  if (showLogin) {
    return (
      <LoginView
        onSuccess={(signedInUser) => {
          setUser(signedInUser);
          setAuthLoading(false);
          setDiscoverFadeKey((k) => k + 1);
          setShowLogin(false);
          setToastMessage(`Signed in as ${signedInUser.name}`);
          if (!urlStateRef.current.schoolId) {
            pendingScrollRef.current = {
              type: 'restore',
              targetKey: getScrollKeyForState(urlStateRef.current),
            };
          }
        }}
        onCancel={() => {
          setShowLogin(false);
          pendingScrollRef.current = {
            type: 'restore',
            targetKey: getScrollKeyForState(urlStateRef.current),
          };
        }}
      />
    );
  }

  const schoolsOnPage = activeDiscoverResult?.items ?? [];
  const totalPages = activeDiscoverResult?.totalPages ?? 0;
  const isOutOfRange = Boolean(activeDiscoverResult?.outOfRange);
  const showSkeletonGrid = !invalidPage && discoverLoading && !activeDiscoverResult;
  const rangeLabel = invalidPage
    ? 'Invalid page'
    : showSkeletonGrid
      ? 'Loading schools…'
      : activeDiscoverResult
        ? formatRangeSummary(activeDiscoverResult)
        : '';

  return (
    <div
      key={discoverFadeKey}
      className={`min-h-screen w-full flex flex-col bg-light-surface text-light-on-surface relative overflow-x-clip ${
        discoverFadeKey > 0 ? 'animate-discover-reveal' : ''
      }`}
    >
      {/* Atmospheric cobalt-blue light wash behind floating Frost Veil header & search glass */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-[400px] overflow-hidden"
      >
        <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-[720px] h-[230px] rounded-full bg-[#6FA6FF]/38 blur-[72px]" />
        <div className="absolute -top-8 left-[2%] w-[420px] h-[190px] rounded-full bg-[#80B4FF]/34 blur-[70px]" />
        <div className="absolute top-10 right-[8%] w-[360px] h-[170px] rounded-full bg-[#7DB0FF]/28 blur-[74px]" />
      </div>

      <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        compareCount={compareIds.length}
        savedCount={savedIds.length}
        user={user}
        authLoading={authLoading}
        onOpenLogin={() => {
          saveScrollPosition(currentScrollKeyRef.current, readScrollTop());
          setShowLogin(true);
        }}
        onOpenModeration={() => {
          saveScrollPosition(currentScrollKeyRef.current, readScrollTop());
          setShowModeration(true);
        }}
        onSignOut={() => {
          setUser(null);
          setShowModeration(false);
          void logoutFromSupabase().finally(() => {
            setToastMessage('Signed out');
          });
        }}
      />

      <main
        style={{ paddingBottom: 'calc(7.75rem + env(safe-area-inset-bottom))' }}
        className="relative z-10 w-full max-w-[960px] mx-auto px-gutter-md md:px-gutter-lg pt-3 md:pt-9 md:!pb-14 flex flex-col gap-5 md:gap-7"
      >
        {showModeration ? (
          <ModerationView
            user={user}
            authLoading={authLoading}
            onClose={() => {
              setShowModeration(false);
              pendingScrollRef.current = {
                type: 'restore',
                targetKey: getScrollKeyForState(urlStateRef.current),
              };
            }}
            onNotify={(msg) => setToastMessage(msg)}
          />
        ) : (
          <>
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
                handleUpdateFilters({ ...filters, query, city })
              }
              onSelectCityChip={handleSelectCityChip}
            />

            {/* 4. Browse Schools + Range Summary + Filters & Sort */}
            <section
              ref={browseHeadingRef}
              aria-label="Browse schools"
              className="flex flex-col gap-3.5 md:gap-5 scroll-mt-24"
            >
              {/* Desktop Header Row */}
              <div className="hidden md:flex items-center justify-between gap-4">
                <div className="flex items-baseline gap-3">
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    Browse schools
                  </h2>
                  {rangeLabel && (
                    <span
                      aria-live="polite"
                      className="font-body text-body-md text-light-on-surface-variant tabular-nums"
                    >
                      {rangeLabel}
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
                    onChange={(e) => handleSortChange(e.target.value as SortOption)}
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
                  {rangeLabel && (
                    <span
                      aria-live="polite"
                      className="font-label text-label-sm text-light-on-surface-variant tabular-nums shrink-0"
                    >
                      {rangeLabel}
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
                    onChange={(e) => handleSortChange(e.target.value as SortOption)}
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
                        onClick={() => handleUpdateFilters(chip.onRemove(filters))}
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
                        handleUpdateFilters({
                          ...DEFAULT_FILTERS,
                          query: filters.query,
                        })
                      }
                      className="font-label text-label-sm text-light-primary underline underline-offset-4 px-1 hover:opacity-80"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              )}

              {/* 5. Results Grid, Loading Skeletons, Invalid Page, Out-of-Range, Retryable Error, or Empty State */}
              {invalidPage ? (
                <div className="liquid-frost liquid-frost-search p-8 text-center flex flex-col items-center gap-3">
                  <span
                    className="material-symbols-outlined text-[34px] text-light-primary"
                    aria-hidden="true"
                  >
                    find_in_page
                  </span>
                  <h3 className="font-headline text-headline-sm text-light-on-surface">
                    Invalid page number
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
                    “{rawPage}” isn’t a valid page number. Start from page 1 to browse matching schools.
                  </p>
                  <button
                    type="button"
                    onClick={() => handlePageChange(1)}
                    className="mt-1 px-4 py-2.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95"
                  >
                    Go to page 1
                  </button>
                </div>
              ) : discoverError && !activeDiscoverResult ? (
                <div
                  role="alert"
                  className="liquid-frost liquid-frost-search p-8 text-center flex flex-col items-center gap-3"
                >
                  <span
                    className="material-symbols-outlined text-[34px] text-light-error"
                    aria-hidden="true"
                  >
                    cloud_off
                  </span>
                  <h3 className="font-headline text-headline-sm text-light-on-surface">
                    Couldn’t load schools
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
                    {discoverError}
                  </p>
                  <button
                    type="button"
                    onClick={handleRetryFetch}
                    className="mt-1 px-4 py-2.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95"
                  >
                    Retry
                  </button>
                </div>
              ) : showSkeletonGrid ? (
                <div
                  aria-busy="true"
                  aria-label="Loading schools"
                  className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 items-stretch"
                >
                  {Array.from({ length: SKELETON_COUNT }).map((_, idx) => (
                    <div
                      key={idx}
                      className="bg-light-surface-container-lowest border border-light-outline-variant rounded-[22px] overflow-hidden shadow-sm flex flex-col h-full animate-pulse"
                    >
                      <div className="aspect-[16/9] w-full shrink-0 bg-light-surface-container" />
                      <div className="p-4 flex flex-col gap-2.5 flex-1 justify-between">
                        <div className="flex flex-col gap-2">
                          <div className="h-6 w-3/4 rounded-md bg-light-surface-container" />
                          <div className="h-4 w-1/2 rounded-md bg-light-surface-container-low" />
                          <div className="h-3.5 w-2/5 rounded-md bg-light-surface-container-low mt-1" />
                        </div>
                        <div className="pt-3 border-t border-light-outline-variant/60 flex items-center justify-between">
                          <div className="h-7 w-24 rounded-full bg-light-surface-container-low" />
                          <div className="h-5 w-14 rounded-md bg-light-surface-container-low" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : isOutOfRange && activeDiscoverResult ? (
                <div className="liquid-frost liquid-frost-search p-8 text-center flex flex-col items-center gap-3">
                  <span
                    className="material-symbols-outlined text-[34px] text-light-primary"
                    aria-hidden="true"
                  >
                    last_page
                  </span>
                  <h3 className="font-headline text-headline-sm text-light-on-surface">
                    Page {page.toLocaleString('en-US')} isn’t available
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
                    There {totalPages === 1 ? 'is' : 'are'} {totalPages.toLocaleString('en-US')}{' '}
                    {totalPages === 1 ? 'page' : 'pages'} of matching schools (
                    {activeDiscoverResult.totalCount.toLocaleString('en-US')} total).
                  </p>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handlePageChange(1)}
                      className="px-4 py-2.5 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95"
                    >
                      Go to page 1
                    </button>
                    {totalPages > 1 && (
                      <button
                        type="button"
                        onClick={() => handlePageChange(totalPages)}
                        className="px-4 py-2.5 rounded-[14px] bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-mint-glass/60"
                      >
                        Go to page {totalPages.toLocaleString('en-US')}
                      </button>
                    )}
                  </div>
                </div>
              ) : activeDiscoverResult && activeDiscoverResult.totalCount === 0 ? (
                <div className="liquid-frost liquid-frost-search p-8 text-center flex flex-col items-center gap-3">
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
                    onClick={() => handleUpdateFilters(DEFAULT_FILTERS)}
                    className="mt-1 px-4 py-2 rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95"
                  >
                    Reset all filters
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 items-stretch">
                    {schoolsOnPage.map((school, idx) => (
                      <SchoolCard
                        key={school.id}
                        school={school}
                        eager={idx < 2}
                        isSaved={savedIds.includes(school.id)}
                        isCompared={compareIds.includes(school.id)}
                        onToggleSave={handleToggleSave}
                        onToggleCompare={handleToggleCompare}
                        onSelectSchool={handleOpenSchool}
                      />
                    ))}
                  </div>

                  {totalPages > 1 && (
                    <Pagination
                      currentPage={page}
                      totalPages={totalPages}
                      onPageChange={handlePageChange}
                      isLoading={discoverLoading}
                    />
                  )}
                </>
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
            onBrowseSchools={() => handleSelectTab('discover')}
            onSelectSchool={handleOpenSchool}
          />
        )}

        {activeTab === 'saved' && (
          <SavedView
            schools={savedSchools}
            savedIds={savedIds}
            compareIds={compareIds}
            onToggleSave={handleToggleSave}
            onToggleCompare={handleToggleCompare}
            onSelectSchool={handleOpenSchool}
            onBrowseSchools={() => handleSelectTab('discover')}
          />
        )}
          </>
        )}
      </main>

      <FiltersDrawer
        open={filtersOpen}
        filters={filters}
        onClose={() => setFiltersOpen(false)}
        onApply={(nextFilters) => handleUpdateFilters(nextFilters)}
      />

      <SchoolDetailModal
        schoolSummary={selectedSchoolSummary}
        schoolDetails={selectedSchoolDetails}
        detailsLoading={selectedSchoolLoading}
        detailsError={selectedSchoolError}
        onRetryDetails={() => setSelectedSchoolRetryTick((t) => t + 1)}
        isSaved={schoolId ? savedIds.includes(schoolId) : false}
        isCompared={schoolId ? compareIds.includes(schoolId) : false}
        user={user}
        authLoading={authLoading}
        onClose={handleCloseSchool}
        onToggleSave={handleToggleSave}
        onToggleCompare={handleToggleCompare}
        onRequireLogin={() => {
          setShowLogin(true);
        }}
        onNotify={(msg) => setToastMessage(msg)}
      />

      {selectedSchoolLoading && !selectedSchoolSummary && (
        <div
          role="status"
          className="fixed inset-0 z-50 flex items-center justify-center bg-light-on-surface/25 backdrop-blur-[2px]"
        >
          <div className="liquid-frost liquid-frost-nav px-5 py-3 font-label text-label-md text-light-on-surface">
            Loading school profile…
          </div>
        </div>
      )}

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
