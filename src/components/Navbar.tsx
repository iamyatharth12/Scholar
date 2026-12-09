import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useScrollCompact } from '../hooks/useScrollCompact';
import { AppTab, UserSession } from '../types/school';
import { BrandMark } from './BrandMark';

interface NavbarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  compareCount: number;
  savedCount: number;
  user: UserSession | null;
  onOpenLogin: () => void;
  onSignOut: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  compareCount,
  savedCount,
  user,
  onOpenLogin,
  onSignOut,
}) => {
  const isCompact = useScrollCompact({
    activationOffset: 48,
    directionThreshold: 12,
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
  }, [activeTab, compareCount, savedCount]);

  useEffect(() => {
    window.addEventListener('resize', updateBubble);
    return () => window.removeEventListener('resize', updateBubble);
  }, [activeTab]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        mobileMenuRef.current &&
        !mobileMenuRef.current.contains(target)
      ) {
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
    accountOpen && (
      <div
        role="menu"
        aria-label="Account options"
        className="absolute right-0 mt-2.5 w-60 rounded-[18px] bg-light-surface-container-lowest border border-light-outline-variant shadow-lg p-2 z-50"
      >
        {user ? (
          <>
            <div className="px-3 py-2 border-b border-light-outline-variant/60 mb-1">
              <p className="font-label text-label-md text-light-on-surface truncate">
                {user.name}
              </p>
              <p className="font-body text-label-sm text-light-on-surface-variant truncate">
                {user.email}
              </p>
            </div>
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
          </>
        ) : (
          <>
            <div className="px-3 py-2 border-b border-light-outline-variant/60 mb-1">
              <p className="font-label text-label-md text-light-on-surface">
                Guest session
              </p>
              <p className="font-body text-label-sm text-light-on-surface-variant">
                Sign in to sync your saved schools
              </p>
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountOpen(false);
                onOpenLogin();
              }}
              className="w-full text-left px-3 py-2 rounded-[12px] font-label text-label-md text-light-primary hover:bg-mint-glass/60"
            >
              Log in or create account
            </button>
          </>
        )}
      </div>
    );

  return (
    <>
      {/* Desktop Floating Liquid-Glass Top Capsule (compacts on downward scroll via transforms only) */}
      <header className="hidden md:flex sticky top-5 z-30 justify-center px-gutter-lg pt-5">
        <nav
          aria-label="Primary navigation"
          data-nav-state={isCompact ? 'compact' : 'expanded'}
          className="relative px-6 py-2.5 flex items-center gap-7 will-change-transform transition-transform duration-[200ms] ease-out"
          style={{
            transform: isCompact
              ? 'translate3d(0, -8px, 0)'
              : 'translate3d(0, 0, 0)',
          }}
        >
          {/* Separate transform-animated glass shell so text stays crisp & backdrop blur stays constant */}
          <div
            aria-hidden="true"
            className="scholr-glass-capsule absolute inset-0 rounded-full pointer-events-none will-change-transform transition-transform duration-[200ms] ease-out"
            style={{
              transform: isCompact
                ? 'scale3d(0.955, 0.84, 1)'
                : 'scale3d(1, 1, 1)',
            }}
          />

          <a
            href="#discover"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('discover');
            }}
            className="relative z-10 flex items-center pr-2 whitespace-nowrap shrink-0 will-change-transform transition-transform duration-[200ms] ease-out"
            style={{
              transform: isCompact
                ? 'translate3d(8px, 0, 0)'
                : 'translate3d(0, 0, 0)',
            }}
          >
            <BrandMark />
          </a>

          <div ref={tabsContainerRef} className="relative z-10 flex items-center gap-2">
            <div
              aria-hidden="true"
              className="scholr-nav-bubble absolute top-0 bottom-0 left-0 rounded-full pointer-events-none will-change-transform transition-[transform,width] duration-[200ms] ease-out"
              style={{
                width: `${bubbleStyle.width}px`,
                transform: isCompact
                  ? `translate3d(${bubbleStyle.left}px, 0, 0) scaleY(0.9)`
                  : `translate3d(${bubbleStyle.left}px, 0, 0) scaleY(1)`,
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
                  className={`relative z-10 px-4 py-1.5 rounded-full font-label text-label-md whitespace-nowrap shrink-0 transition-opacity duration-[120ms] ease-out ${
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

          <div
            ref={menuRef}
            className="relative z-10 pl-2 shrink-0 will-change-transform transition-transform duration-[200ms] ease-out"
            style={{
              transform: isCompact
                ? 'translate3d(-8px, 0, 0)'
                : 'translate3d(0, 0, 0)',
            }}
          >
            <button
              type="button"
              aria-label="Account menu"
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen((prev) => !prev)}
              className="flex items-center gap-1 rounded-full hover:opacity-85 transition-opacity duration-[120ms]"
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
          </div>
        </nav>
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

        <div ref={mobileMenuRef} className="relative">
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
        </div>
      </header>

      {/* Mobile Floating Bottom Glass Capsule (compacts on downward scroll & stays above safe area) */}
      <nav
        aria-label="Primary navigation"
        data-nav-state={isCompact ? 'compact' : 'expanded'}
        style={{
          bottom: 'max(1rem, env(safe-area-inset-bottom))',
          transform: isCompact
            ? 'translate3d(0, 6px, 0)'
            : 'translate3d(0, 0, 0)',
        }}
        className="md:hidden fixed left-4 right-4 z-30 p-1.5 will-change-transform transition-transform duration-[200ms] ease-out"
      >
        {/* Transform-animated glass shell keeping backdrop blur constant and tap areas >= 44x44px */}
        <div
          aria-hidden="true"
          className="scholr-glass-capsule absolute inset-0 rounded-full pointer-events-none will-change-transform transition-transform duration-[200ms] ease-out"
          style={{
            transform: isCompact
              ? 'scale3d(0.985, 0.86, 1)'
              : 'scale3d(1, 1, 1)',
          }}
        />

        <div className="relative z-10 grid grid-cols-3 items-center">
          <div
            aria-hidden="true"
            className="scholr-nav-bubble absolute top-0 bottom-0 left-0 w-1/3 rounded-full pointer-events-none will-change-transform transition-transform duration-[200ms] ease-out"
            style={{
              transform: isCompact
                ? `translate3d(${activeIndex * 100}%, 0, 0) scaleY(0.86)`
                : `translate3d(${activeIndex * 100}%, 0, 0) scaleY(1)`,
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
                className={`relative z-10 flex flex-col items-center justify-center gap-0.5 py-1.5 min-h-[44px] min-w-[44px] rounded-full active:scale-[0.96] transition-[transform,opacity] duration-[120ms] ease-out ${
                  isActive
                    ? 'text-light-primary'
                    : 'text-light-on-surface hover:text-light-primary'
                }`}
              >
                <span
                  className="material-symbols-outlined text-[20px]"
                  style={
                    isActive && item.id === 'saved'
                      ? { fontVariationSettings: "'FILL' 1" }
                      : undefined
                  }
                  aria-hidden="true"
                >
                  {iconName}
                </span>
                <span className="font-label text-label-sm whitespace-nowrap tabular-nums">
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
