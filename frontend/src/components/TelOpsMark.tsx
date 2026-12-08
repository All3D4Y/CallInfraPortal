import React from 'react';

interface Props {
  className?: string;
  size?: number | string;
}

export const TelOpsMark: React.FC<Props> = ({ className, size = '100%' }) => (
  <svg
    viewBox="0 0 36 36"
    fill="none"
    width={size}
    height={size}
    className={className}
    aria-hidden="true"
  >
    <rect x="8.5" y="10" width="14" height="4.4" rx="2.2" fill="#FFFFFF" />
    <rect x="13.3" y="12.5" width="4.4" height="14" rx="2.2" fill="#FFFFFF" opacity="0.92" />
    <circle cx="26" cy="12.2" r="2.6" fill="#5EEAD4" />
    <path
      d="M22.5 22.8A4.8 4.8 0 0 0 26.8 18.5"
      stroke="#FFFFFF"
      strokeWidth="2.2"
      strokeLinecap="round"
      opacity="0.82"
    />
  </svg>
);
