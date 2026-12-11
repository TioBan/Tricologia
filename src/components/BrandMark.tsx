import React from 'react';

interface BrandMarkProps {
  className?: string;
  label?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'h-8 w-8', label }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 512 512"
    fill="none"
    className={className}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
  >
    <rect width="512" height="512" rx="112" fill="#0F4C5C" />
    <circle cx="256" cy="256" r="154" stroke="#E2F1F0" strokeWidth="18" strokeOpacity="0.92" />
    <circle cx="256" cy="256" r="108" stroke="#5EEAD4" strokeWidth="8" strokeDasharray="14 10" />
    <path d="M256 362C256 290 256 226 256 146" stroke="#FFFFFF" strokeWidth="20" strokeLinecap="round" />
    <path d="M256 322C220 294 202 252 204 188" stroke="#99F6E4" strokeWidth="16" strokeLinecap="round" />
    <path d="M256 300C292 274 308 236 308 178" stroke="#99F6E4" strokeWidth="16" strokeLinecap="round" />
    <circle cx="256" cy="362" r="16" fill="#5EEAD4" />
  </svg>
);
