import React from 'react';

export function BrandMark({ size = 38 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" className="brand-mark">
      <defs>
        <linearGradient id="bm-grad" x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop stopColor="#123B5E" />
          <stop offset="0.55" stopColor="#0F4FA8" />
          <stop offset="1" stopColor="#1463FF" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="13.5" fill="url(#bm-grad)" />
      <path d="M8.5 32.5c4.6-1.7 7.6-8.8 11.6-11.8 2.7-2 4.7 1.4 6.8 4.6 1.9 2.9 4.3 4 12 2.2" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 38.4c5-1 8.6-3.6 12.6-3.6 4.3 0 6.9 2.6 10.3 2.6 2.8 0 5-1.2 7.6-2.6" stroke="#6EE7C8" strokeWidth="2.1" strokeLinecap="round" opacity=".92" />
      <circle cx="34.2" cy="14.2" r="3.3" fill="#FFD166" />
    </svg>
  );
}

export default function Brand() {
  return (
    <div className="brand-block">
      <BrandMark />
      <div className="brand-text">
        <div className="brand-name">山河智图</div>
        <div className="brand-sub">SHANHE GEO · WEBGIS</div>
      </div>
    </div>
  );
}
