const STORAGE_SCROLL_KEY = 'scholr_scroll_positions_v1';
const MAX_STORED_ENTRIES = 60;

export const SCROLL_SYNC_EVENT = 'scholr:scroll-sync';

const memoryScrollStore = new Map<string, number>();
let hydratedFromSession = false;

function ensureHydrated(): void {
  if (hydratedFromSession || typeof window === 'undefined') return;
  hydratedFromSession = true;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_SCROLL_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      for (const [key, val] of Object.entries(parsed)) {
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
          memoryScrollStore.set(key, val);
        }
      }
    }
  } catch {
    // Ignore storage read errors in restricted iframes
  }
}

function persistToSession(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memoryScrollStore.entries()).slice(-MAX_STORED_ENTRIES);
    const obj: Record<string, number> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    window.sessionStorage.setItem(STORAGE_SCROLL_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage quota/access errors
  }
}

/**
 * Returns the actual scrolling root element for the page.
 */
export function getScrollContainer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return (document.scrollingElement as HTMLElement | null) || document.documentElement;
}

export function readScrollTop(): number {
  if (typeof window === 'undefined') return 0;
  const el = getScrollContainer();
  const top = el ? el.scrollTop : window.scrollY;
  return Math.max(0, Math.round(top || window.scrollY || 0));
}

export function dispatchScrollSync(y: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<{ y: number }>(SCROLL_SYNC_EVENT, { detail: { y } }));
}

export function writeScrollTop(y: number): number {
  if (typeof window === 'undefined') return 0;
  const el = getScrollContainer();
  const maxScroll = el ? Math.max(0, el.scrollHeight - window.innerHeight) : y;
  const clamped = Math.max(0, Math.min(Math.round(y), maxScroll));

  if (el) {
    el.scrollTop = clamped;
  }
  window.scrollTo({ top: clamped, left: 0, behavior: 'instant' as ScrollBehavior });
  dispatchScrollSync(clamped);
  return clamped;
}

export function saveScrollPosition(key: string, y: number): void {
  ensureHydrated();
  const safeY = Math.max(0, Math.round(y));
  // Refresh insertion order for LRU trimming
  memoryScrollStore.delete(key);
  memoryScrollStore.set(key, safeY);
  if (memoryScrollStore.size > MAX_STORED_ENTRIES) {
    const oldest = memoryScrollStore.keys().next().value;
    if (oldest !== undefined) memoryScrollStore.delete(oldest);
  }
  persistToSession();
}

export function loadScrollPosition(key: string): number {
  ensureHydrated();
  return memoryScrollStore.get(key) ?? 0;
}

export function scrollToElementTop(
  element: HTMLElement | null,
  desktopOffset = 88,
  mobileOffset = 16,
): number {
  if (typeof window === 'undefined' || !element) {
    return writeScrollTop(0);
  }
  const offset = window.innerWidth >= 768 ? desktopOffset : mobileOffset;
  const rect = element.getBoundingClientRect();
  const targetY = Math.max(0, Math.round(readScrollTop() + rect.top - offset));
  return writeScrollTop(targetY);
}
