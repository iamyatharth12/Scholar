import { useEffect, useRef, useState } from 'react';

interface UseScrollCompactOptions {
  /** Scroll offset (px) before compacting can activate on downward scroll. */
  activationOffset?: number;
  /** Minimum directional travel (px) required to flip state (prevents jitter). */
  directionThreshold?: number;
}

/**
 * Tracks whether floating navigation should compact on downward scroll
 * and re-expand on upward scroll or near the top of the page.
 */
export function useScrollCompact({
  activationOffset = 48,
  directionThreshold = 12,
}: UseScrollCompactOptions = {}): boolean {
  const [isCompact, setIsCompact] = useState(false);
  const lastScrollYRef = useRef(0);
  const anchorYRef = useRef(0);
  const directionRef = useRef<'up' | 'down' | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const initialY = Math.max(0, window.scrollY || 0);
    lastScrollYRef.current = initialY;
    anchorYRef.current = initialY;

    const evaluate = () => {
      rafRef.current = null;
      const currentY = Math.max(0, window.scrollY || 0);
      const delta = currentY - lastScrollYRef.current;

      if (currentY <= activationOffset) {
        setIsCompact(false);
        directionRef.current = null;
        anchorYRef.current = currentY;
        lastScrollYRef.current = currentY;
        return;
      }

      if (Math.abs(delta) < 1) {
        return;
      }

      const nextDir: 'up' | 'down' = delta > 0 ? 'down' : 'up';
      if (directionRef.current !== nextDir) {
        directionRef.current = nextDir;
        anchorYRef.current = lastScrollYRef.current;
      }

      const travelFromAnchor = currentY - anchorYRef.current;

      if (nextDir === 'down' && travelFromAnchor >= directionThreshold) {
        setIsCompact(true);
      } else if (nextDir === 'up' && travelFromAnchor <= -directionThreshold) {
        setIsCompact(false);
      }

      lastScrollYRef.current = currentY;
    };

    const onScroll = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(evaluate);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [activationOffset, directionThreshold]);

  return isCompact;
}
