import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useScrollCompact } from '../hooks/useScrollCompact';
import type { AuthUser } from '../types/contributions';
import { AppTab } from '../types/school';
import { BrandMark } from './BrandMark';

interface NavbarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  compareCount: number;
  savedCount: number;
  user: AuthUser | null;
  authLoading?: boolean;
  onOpenLogin: () => void;
  onSignOut: () => void;
  onOpenModeration?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  compareCount,
  savedCount,
  user,
  authLoading = false,
  onOpenLogin,
  onSignOut,
  onOpenModeration,
}) => {
  const isCompact = useScrollCompact({
    enterOffset: 48,
    exitOffset: 32,
  });

  const [accountOpen, setAccountOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<AppTab, HTMLButtonElement | null>>({
    discover: null,
    compare: null,
    saved: null,
  });
  const [bubbleStyle, setBubbleStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 92,
  });

  const updateBubble = () => {
    const activeEl = tabRefs.current[activeTab];
    if (activeEl) {
      setBubbleStyle({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
      });
    }
  };

  useLayoutEffect(() => {
    updateBubble();
  }, [activeTab, compareCount, savedCount, isCompact]);

  useEffect(() => {
    const container = tabsContainerRef.current;
    window.addEventListener('resize', updateBubble);

    let observer: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateBubble();
      });
      observer.observe(container);
      Object.values(tabRefs.current).forEach((btn) => {
        if (btn) observer?.observe(btn);
      });
    }

    // Re-sync after the 200ms compact/expand padding transition settles
    const settleTimer = window.setTimeout(updateBubble, 210);

    return () => {
      window.removeEventListener('resize', updateBubble);
      observer?.disconnect();
      window.clearTimeout(settleTimer);
    };
  }, [activeTab, isCompact]);

  useEffect(() => {
    if (!user) {
      setAccountOpen(false);
    }
  }, [user]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideDesktop = menuRef.current?.contains(target) ?? false;
      const insideMobile = mobileMenuRef.current?.contains(target) ?? false;
      if (!insideDesktop && !insideMobile) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const avatarLetter = user ? user.name.charAt(0).toUpperCase() : 'A';

  const navItems: { id: AppTab; label: string; mobileIcon: string; count?: number }[] = [
    { id: 'discover', label: 'Discover', mobileIcon: 'explore' },
    { id: 'compare', label: 'Compare', mobileIcon: 'compare_arrows', count: compareCount },
    { id: 'saved', label: 'Saved', mobileIcon: 'bookmark_border', count: savedCount },
  ];

  const activeIndex = navItems.findIndex((i) => i.id === activeTab);

  const renderAccountDropdown = () =>
    user &&
    accountOpen && (
      <div
        role="menu"
        aria-label="Account options"
        className="liquid-frost liquid-frost-dropdown absolute right-0 mt-2.5 w-60 p-2 z-50"
      >
        <div className="px-3 py-2 border-b border-light-outline-variant/60 mb-1">
          <p className="font-label text-label-md text-light-on-surface truncate">
            {user.name}
          </p>
          <p className="font-body text-label-sm text-light-on-surface-variant truncate">
            {user.email}
          </p>
          {user.isModerator && (
            <p className="font-label text-[11px] text-light-primary mt-0.5">
              Moderator
            </p>
          )}
        </div>
        {user.isModerator && onOpenModeration && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAccountOpen(false);
              onOpenModeration();
            }}
            className="w-full text-left px-3 py-2 rounded-[12px] font-label text-label-md text-light-primary hover:bg-mint-glass/60 flex items-center justify-between"
          >
            <span>Moderation queue</span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              verified_user
            </span>
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setAccountOpen(false);
            onSelectTab('saved');
          }}
          className="w-full text-left px-3 py-2 rounded-[12px] font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low flex items-center justify-between"
        >
          <span>Saved schools</span>
          <span className="text-light-on-surface-variant tabular-nums">{savedCount}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setAccountOpen(false);
            onSelectTab('compare');
          }}
          className="w-full text-left px-3 py-2 rounded-[12px] font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low flex items-center justify-between"
        >
          <span>Compare list</span>
          <span className="text-light-on-surface-variant tabular-nums">{compareCount}</span>
        </button>
        <hr className="my-1 border-light-outline-variant/60" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setAccountOpen(false);
            onSignOut();
          }}
          className="w-full text-left px-3 py-2 rounded-[12px] font-label text-label-md text-light-error hover:bg-light-error-container/40"
        >
          Sign out
        </button>
      </div>
    );

  return (
    <>
      {/* Constant-height flow placeholder so desktop page content never shifts when fixed nav compacts */}
      <div aria-hidden="true" className="hidden md:block h-[80px] shrink-0" />

      {/* Desktop Fixed Header: zero wrapper top padding/sticky offset; translates cleanly from 24px (expanded) to 8px (compact) */}
      <header
        data-nav-state={isCompact ? 'compact' : 'expanded'}
        className="hidden md:grid fixed top-0 inset-x-0 box-border z-30 grid-cols-[1fr_auto_1fr] items-center gap-4 px-gutter-lg pointer-events-none transition-transform duration-[200ms] ease-out"
        style={{
          transform: isCompact
            ? 'translate3d(0, 8px, 0)'
            : 'translate3d(0, 24px, 0)',
        }}
      >
        <div aria-hidden="true" />

        <nav
          aria-label="Primary navigation"
          data-nav-state={isCompact ? 'compact' : 'expanded'}
          className={`pointer-events-auto justify-self-center relative flex items-center liquid-frost liquid-frost-nav transition-[height,padding,gap] duration-[200ms] ease-out ${
            isCompact ? 'h-[44px] px-4 gap-4' : 'h-[56px] px-6 gap-7'
          }`}
        >
          <a
            href="#discover"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('discover');
            }}
            className={`relative z-10 flex items-center whitespace-nowrap shrink-0 scholr-frost-label transition-[padding] duration-[200ms] ease-out ${
              isCompact ? 'pr-0.5' : 'pr-2'
            }`}
          >
            <BrandMark />
          </a>

          <div
            ref={tabsContainerRef}
            className={`relative z-10 flex items-center transition-[gap] duration-[200ms] ease-out ${
              isCompact ? 'gap-1' : 'gap-2'
            }`}
          >
            <div
              aria-hidden="true"
              className="scholr-nav-bubble absolute top-0 bottom-0 left-0 rounded-full pointer-events-none transition-[transform,width] duration-[200ms] ease-out"
              style={{
                width: `${bubbleStyle.width}px`,
                transform: `translate3d(${bubbleStyle.left}px, 0, 0)`,
              }}
            />
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[item.id] = el;
                  }}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelectTab(item.id)}
                  className={`relative z-10 rounded-full font-label text-label-md whitespace-nowrap shrink-0 scholr-frost-label transition-[padding,color,opacity] duration-[200ms] ease-out ${
                    isCompact ? 'px-3 py-1' : 'px-4 py-1.5'
                  } ${
                    isActive
                      ? 'text-light-primary'
                      : 'text-light-on-surface hover:text-light-primary'
                  }`}
                >
                  <span>
                    {item.label}
                    {typeof item.count === 'number' && item.count > 0
                      ? ` (${item.count})`
                      : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Far Top-Right Account Control: moves up in lockstep with header & stays vertically aligned */}
        <div
          ref={menuRef}
          className="pointer-events-auto justify-self-end relative shrink-0"
        >
          {user ? (
            <>
              <button
                type="button"
                aria-label="Account menu"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((prev) => !prev)}
                className="liquid-frost liquid-frost-nav inline-flex items-center gap-1.5 pl-1 pr-2.5 h-[40px] hover:opacity-90 active:scale-[0.97] transition-[transform,opacity] duration-[120ms] ease-out"
              >
                <span className="w-8 h-8 rounded-full bg-mint-glass border border-mint-border flex items-center justify-center font-label text-label-md text-light-primary">
                  {avatarLetter}
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  expand_more
                </span>
              </button>
              {renderAccountDropdown()}
            </>
          ) : authLoading ? (
            <div
              aria-hidden="true"
              className={`w-[72px] rounded-[14px] bg-light-surface-container/70 animate-pulse ${
                isCompact ? 'h-[36px]' : 'h-[40px]'
              }`}
            />
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className={`inline-flex items-center justify-center rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-md shadow-[0_6px_16px_-4px_rgba(23,82,209,0.42)] hover:opacity-95 active:scale-[0.97] transition-[height,padding,transform,opacity] duration-[200ms] ease-out whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 ${
                isCompact ? 'h-[36px] px-3.5' : 'h-[40px] px-4'
              }`}
            >
              Log in
            </button>
          )}
        </div>
      </header>

      {/* Mobile Slim Top Row */}
      <header className="flex md:hidden px-gutter-md pt-4 pb-2 items-center justify-between">
        <a
          href="#discover"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('discover');
          }}
          className="flex items-center"
        >
          <BrandMark />
        </a>

        <div ref={mobileMenuRef} className="relative flex items-center">
          {user ? (
            <>
              <button
                type="button"
                aria-label="Account menu"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((prev) => !prev)}
                className="flex items-center gap-1 rounded-full min-h-[44px] px-1"
              >
                <span className="w-8 h-8 rounded-full bg-mint-glass border border-mint-border flex items-center justify-center font-label text-label-md text-light-primary">
                  {avatarLetter}
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  expand_more
                </span>
              </button>
              {renderAccountDropdown()}
            </>
          ) : authLoading ? (
            <div
              aria-hidden="true"
              className="w-[72px] h-[40px] rounded-[14px] bg-light-surface-container/70 animate-pulse"
            />
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className="inline-flex items-center justify-center px-4 py-2 min-h-[44px] rounded-[14px] bg-light-primary text-light-on-primary font-label text-label-md shadow-[0_6px_16px_-4px_rgba(23,82,209,0.38)] hover:opacity-95 active:scale-[0.97] transition-[transform,opacity] duration-[120ms] ease-out whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
            >
              Log in
            </button>
          )}
        </div>
      </header>

      {/* Mobile Floating Bottom Glass Capsule: tucks to 6px above safe area and compacts cleanly while keeping >=44px tap targets */}
      <nav
        aria-label="Primary navigation"
        data-nav-state={isCompact ? 'compact' : 'expanded'}
        style={{
          bottom: 'calc(6px + env(safe-area-inset-bottom, 0px))',
          transform: isCompact
            ? 'translate3d(0, 0, 0)'
            : 'translate3d(0, -12px, 0)',
        }}
        className={`md:hidden fixed z-30 liquid-frost liquid-frost-nav-mobile transition-[transform,left,right,padding] duration-[200ms] ease-out ${
          isCompact ? 'left-7 right-7 p-1' : 'left-4 right-4 p-1.5'
        }`}
      >
        <div className="relative z-10 grid grid-cols-3 items-center">
          <div
            aria-hidden="true"
            className="scholr-nav-bubble absolute top-0 bottom-0 left-0 w-1/3 rounded-full pointer-events-none transition-transform duration-[200ms] ease-out"
            style={{
              transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
            }}
          />
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            const iconName =
              item.id === 'saved' && isActive ? 'bookmark' : item.mobileIcon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`relative z-10 flex flex-col items-center justify-center min-w-[44px] rounded-full scholr-frost-label active:scale-[0.96] transition-[min-height,padding,gap,transform,opacity] duration-[200ms] ease-out ${
                  isCompact
                    ? 'min-h-[44px] py-0.5 gap-0'
                    : 'min-h-[48px] py-1.5 gap-0.5'
                } ${
                  isActive
                    ? 'text-light-primary'
                    : 'text-light-on-surface hover:text-light-primary'
                }`}
              >
                <span
                  className={`material-symbols-outlined transition-[font-size] duration-[200ms] ease-out ${
                    isCompact ? 'text-[18px]' : 'text-[20px]'
                  }`}
                  style={
                    isActive && item.id === 'saved'
                      ? { fontVariationSettings: "'FILL' 1" }
                      : undefined
                  }
                  aria-hidden="true"
                >
                  {iconName}
                </span>
                <span
                  className={`font-label whitespace-nowrap tabular-nums transition-[font-size,line-height] duration-[200ms] ease-out ${
                    isCompact ? 'text-[11px] leading-[14px]' : 'text-label-sm'
                  }`}
                >
                  {item.label}
                  {typeof item.count === 'number' && item.count > 0
                    ? ` (${item.count})`
                    : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
