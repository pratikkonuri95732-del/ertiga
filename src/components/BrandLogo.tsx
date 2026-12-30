import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
  logoDataUrl?: string;
  businessName?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  compact = false,
  logoDataUrl,
  businessName = 'ERTIGA',
}) => {
  const displayTitle = businessName.toUpperCase().includes('ERTIGA') ? 'ERTIGA' : businessName.split(' ')[0] || 'ERTIGA';

  return (
    <div className="flex items-center gap-3 min-w-0">
      {logoDataUrl ? (
        <img
          src={logoDataUrl}
          alt={businessName}
          className="h-10 w-10 rounded-lg object-cover border border-[#F5B700]/40 shrink-0 bg-[#070B14]"
        />
      ) : (
        <div className="h-10 w-10 rounded-lg bg-[#070B14] border border-[#F5B700]/40 flex items-center justify-center shrink-0">
          <svg
            viewBox="0 0 64 64"
            className="h-8 w-8"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Location pin */}
            <path
              d="M32 6C26.5 6 22 10.2 22 15.4C22 21.6 32 30 32 30C32 30 42 21.6 42 15.4C42 10.2 37.5 6 32 6Z"
              fill="#F5B700"
            />
            <circle cx="32" cy="15.2" r="3.4" fill="#070B14" />
            {/* Modern MPV silhouette */}
            <path
              d="M10 42L13 33C14.3 29.3 17.5 27 21.5 26.2L31 24.6C36 23.8 41.5 24.4 46 26.4L52 29.4C54.6 30.7 56.2 33.1 56.8 36L57.5 42C57.8 44 56.3 45.6 54.3 45.6H12.8C10.8 45.6 9.4 43.9 10 42Z"
              fill="#0B1120"
              stroke="#F5B700"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            {/* Windows */}
            <path d="M18.5 32.5L21 28.8L30 27.6V34.5H17.5L18.5 32.5Z" fill="#F5B700" fillOpacity="0.9" />
            <path d="M33 27.5H42.5L49 31L51 34.5H33V27.5Z" fill="#F5B700" fillOpacity="0.9" />
            {/* Wheels */}
            <circle cx="20.5" cy="45.6" r="5.2" fill="#070B14" stroke="#F5B700" strokeWidth="2.2" />
            <circle cx="20.5" cy="45.6" r="1.7" fill="#F5B700" />
            <circle cx="44.5" cy="45.6" r="5.2" fill="#070B14" stroke="#F5B700" strokeWidth="2.2" />
            <circle cx="44.5" cy="45.6" r="1.7" fill="#F5B700" />
            {/* Road line */}
            <path d="M10 55.5H54" stroke="#F5B700" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.55" />
            <path d="M27 55.5H37" stroke="#F8FAFC" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
      )}
      {!compact && (
        <div className="min-w-0 leading-none">
          <div className="font-display text-lg font-extrabold tracking-[0.12em] text-slate-900 dark:text-white truncate">
            {displayTitle}
          </div>
          <div className="mt-1 text-[10px] font-semibold tracking-[0.26em] text-amber-700 dark:text-[#F5B700] truncate">
            TAXI RENTAL
          </div>
        </div>
      )}
    </div>
  );
};
