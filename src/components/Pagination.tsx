import React from 'react';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  isLoading?: boolean;
}

type PageToken = number | 'ellipsis-left' | 'ellipsis-right';

function getDesktopTokens(current: number, total: number): PageToken[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 2) {
    return [1, 2, 3, 'ellipsis-right', total];
  }
  if (current === 3) {
    return [1, 2, 3, 4, 'ellipsis-right', total];
  }
  if (current >= total - 1) {
    return [1, 'ellipsis-left', total - 2, total - 1, total];
  }
  if (current === total - 2) {
    return [1, 'ellipsis-left', total - 3, total - 2, total - 1, total];
  }
  return [1, 'ellipsis-left', current - 1, current, current + 1, 'ellipsis-right', total];
}

function getMobileNearbyPages(current: number, total: number): number[] {
  if (total <= 3) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 2) {
    return [1, 2, 3];
  }
  if (current >= total - 1) {
    return [total - 2, total - 1, total];
  }
  return [current - 1, current, current + 1];
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  isLoading = false,
}) => {
  if (totalPages <= 1) return null;

  const desktopTokens = getDesktopTokens(currentPage, totalPages);
  const mobilePages = getMobileNearbyPages(currentPage, totalPages);
  const canPrev = currentPage > 1;
  const canNext = currentPage < totalPages;

  return (
    <nav
      aria-label="Schools pagination"
      className="pt-2 flex flex-col items-center gap-2.5 select-none"
    >
      {/* Desktop Rounded Pagination: "Previous  1  2  3  …  42  Next" */}
      <div
        className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-full liquid-frost liquid-frost-nav transition-opacity duration-150 ${
          isLoading ? 'opacity-85' : 'opacity-100'
        }`}
      >
        <button
          type="button"
          disabled={!canPrev}
          onClick={() => canPrev && onPageChange(currentPage - 1)}
          className={`inline-flex items-center gap-1 h-[38px] px-3.5 rounded-full font-label text-label-md transition-colors duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
            canPrev
              ? 'text-light-on-surface hover:bg-mint-glass/80 hover:text-light-primary active:scale-[0.97]'
              : 'text-light-on-surface-variant/45 cursor-not-allowed'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            chevron_left
          </span>
          <span>Previous</span>
        </button>

        <div className="flex items-center gap-1">
          {desktopTokens.map((token) => {
            if (typeof token !== 'number') {
              return (
                <span
                  key={token}
                  aria-hidden="true"
                  className="inline-flex items-center justify-center w-8 h-[38px] font-label text-label-md text-light-on-surface-variant"
                >
                  …
                </span>
              );
            }
            const isActive = token === currentPage;
            return (
              <button
                key={token}
                type="button"
                aria-label={`Page ${token}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => !isActive && onPageChange(token)}
                className={`inline-flex items-center justify-center min-w-[38px] h-[38px] px-2.5 rounded-full font-label text-label-md tabular-nums transition-[background-color,color,transform] duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                  isActive
                    ? 'bg-light-primary text-light-on-primary shadow-[0_6px_14px_-4px_rgba(23,82,209,0.45)]'
                    : 'text-light-on-surface hover:bg-mint-glass/80 hover:text-light-primary active:scale-[0.96]'
                }`}
              >
                {token}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!canNext}
          onClick={() => canNext && onPageChange(currentPage + 1)}
          className={`inline-flex items-center gap-1 h-[38px] px-3.5 rounded-full font-label text-label-md transition-colors duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
            canNext
              ? 'text-light-on-surface hover:bg-mint-glass/80 hover:text-light-primary active:scale-[0.97]'
              : 'text-light-on-surface-variant/45 cursor-not-allowed'
          }`}
        >
          <span>Next</span>
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            chevron_right
          </span>
        </button>
      </div>

      {/* Mobile Rounded Pagination: Previous + Nearby Page Numbers + Next (>=44px tap targets) */}
      <div className="flex sm:hidden flex-col items-center gap-2 w-full">
        <div
          className={`inline-flex items-center justify-between gap-1 px-2 py-1.5 rounded-full liquid-frost liquid-frost-nav-mobile max-w-full transition-opacity duration-150 ${
            isLoading ? 'opacity-85' : 'opacity-100'
          }`}
        >
          <button
            type="button"
            disabled={!canPrev}
            aria-label="Previous page"
            onClick={() => canPrev && onPageChange(currentPage - 1)}
            className={`inline-flex items-center justify-center gap-0.5 min-h-[44px] px-3 rounded-full font-label text-label-sm transition-colors duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
              canPrev
                ? 'text-light-on-surface hover:bg-mint-glass/80 active:scale-[0.96]'
                : 'text-light-on-surface-variant/45 cursor-not-allowed'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              chevron_left
            </span>
            <span>Prev</span>
          </button>

          <div className="flex items-center gap-1">
            {mobilePages.map((pageNum) => {
              const isActive = pageNum === currentPage;
              return (
                <button
                  key={pageNum}
                  type="button"
                  aria-label={`Page ${pageNum}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => !isActive && onPageChange(pageNum)}
                  className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] px-2.5 rounded-full font-label text-label-md tabular-nums transition-[background-color,color,transform] duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                    isActive
                      ? 'bg-light-primary text-light-on-primary shadow-[0_6px_14px_-4px_rgba(23,82,209,0.45)]'
                      : 'text-light-on-surface hover:bg-mint-glass/80 active:scale-[0.96]'
                  }`}
                >
                  {pageNum}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!canNext}
            aria-label="Next page"
            onClick={() => canNext && onPageChange(currentPage + 1)}
            className={`inline-flex items-center justify-center gap-0.5 min-h-[44px] px-3 rounded-full font-label text-label-sm transition-colors duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
              canNext
                ? 'text-light-on-surface hover:bg-mint-glass/80 active:scale-[0.96]'
                : 'text-light-on-surface-variant/45 cursor-not-allowed'
            }`}
          >
            <span>Next</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              chevron_right
            </span>
          </button>
        </div>

        <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
          Page {currentPage.toLocaleString('en-US')} of {totalPages.toLocaleString('en-US')}
        </span>
      </div>
    </nav>
  );
};
