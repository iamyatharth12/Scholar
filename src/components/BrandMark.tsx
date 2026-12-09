import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md';
  textClassName?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'sm',
  textClassName = 'text-title-lg',
}) => {
  const width = size === 'md' ? 28 : 22;
  const height = size === 'md' ? 24 : 19;

  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap shrink-0">
      <svg
        width={width}
        height={height}
        viewBox="0 0 28 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M13.2 4.4C10.5 2.7 6.8 2.2 2.5 2.8C1.9 2.9 1.5 3.4 1.5 4V19.6C1.5 20.2 2 20.7 2.6 20.6C6.7 20 10.3 20.5 13.2 22.2V4.4Z"
          fill="#1C5CE5"
        />
        <path
          d="M14.8 4.4C17.5 2.7 21.2 2.2 25.5 2.8C26.1 2.9 26.5 3.4 26.5 4V19.6C26.5 20.2 26 20.7 25.4 20.6C21.3 20 17.7 20.5 14.8 22.2V4.4Z"
          fill="#103A94"
        />
      </svg>
      <span className={`font-headline text-light-on-surface tracking-tight ${textClassName}`}>
        Scholar
      </span>
    </span>
  );
};
