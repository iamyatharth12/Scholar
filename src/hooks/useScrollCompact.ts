import { useEffect, useRef, useState } from 'react';
import { SCROLL_SYNC_EVENT, readScrollTop } from '../utils/scrollRestoration';

interface UseScrollCompactOptions {
  /** Scroll offset (px) past which the navbar enters the compact state. */
  enterOffset?: number;
  /** Scroll offset (px) at or below which the navbar restores the expanded state (hysteresis prevents flicker). */
  exitOffset?: number;
}

/**
 * Tracks whether the floating navigation should compact once the page scrolls
 * past `enterOffset` (default 48px) and restore expanded size/position when
 * returning near the top (`<= exitOffset`). Also synchronizes immediately when
 * scroll position is programmatically restored across tab switches or Back/Forward.
 */
export function useScrollCompact({
  enterOffset = 48,
  exitOffset = 32,
}: UseScrollCompactOptions = {}): boolean {
  const [isCompact, setIsCompact] = useState(() => readScrollTop() > enterOffset);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const evaluate = () => {
      rafRef.current = null;
      const y = readScrollTop();

      setIsCompact((prev) => {
        if (!prev && y > enterOffset) return true;
        if (prev && y <= exitOffset) return false;
        return prev;
      });
    };

    const handleProgrammaticSync = (event: Event) => {
      const detail = (event as CustomEvent<{ y?: number }>).detail;
      const y = typeof detail?.y === 'number' ? detail.y : readScrollTop();
      setIsCompact(y > enterOffset);
    };

    // Sync initial state on mount (e.g. restored scroll position)
    setIsCompact(readScrollTop() > enterOffset);

    const onScroll = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(evaluate);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener(SCROLL_SYNC_EVENT, handleProgrammaticSync);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener(SCROLL_SYNC_EVENT, handleProgrammaticSync);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [enterOffset, exitOffset]);

  return isCompact;
}
