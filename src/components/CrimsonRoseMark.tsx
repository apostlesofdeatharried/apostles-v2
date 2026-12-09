import React, { useState } from 'react';

const OFFICIAL_LOGO_SRC = '/assets/aistudio/photo_2026-09-21_19-54-37_8c854c0f.jpg';

interface CrimsonRoseMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero';
  withGlow?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<CrimsonRoseMarkProps['size']>, string> = {
  xs: 'w-6 h-6',
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-14 h-14',
  hero: 'w-24 h-24 sm:w-28 sm:h-28',
};

/**
 * Official dark-crimson velvet rose emblem for APOSTLES OF DEATHMARRIED.
 * Uses the user's uploaded brand logo with a delicate dark-wine glow and matte archival framing.
 */
export const CrimsonRoseMark: React.FC<CrimsonRoseMarkProps> = React.memo(
  ({ size = 'sm', withGlow = true, className = '' }) => {
    const [failed, setFailed] = useState(false);

    return (
      <span
        className={`relative inline-flex items-center justify-center shrink-0 select-none ${SIZE_MAP[size]} ${className}`}
      >
        {withGlow && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-3 rounded-full bg-[radial-gradient(circle_at_50%_50%,rgba(122,20,26,0.34)_0%,rgba(122,20,26,0.1)_46%,transparent_72%)] blur-md"
          />
        )}

        <span className="relative z-10 w-full h-full rounded-full overflow-hidden bg-[#060608] border border-[rgba(228,231,236,0.09)] shadow-[0_8px_28px_rgba(0,0,0,0.75)] flex items-center justify-center">
          {!failed ? (
            <img
              src={OFFICIAL_LOGO_SRC}
              alt="APOSTLES OF DEATHMARRIED"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="w-full h-full object-cover object-center scale-[2.25] contrast-[1.04] saturate-[1.02]"
            />
          ) : (
            <svg
              viewBox="0 0 64 64"
              fill="none"
              className="w-[74%] h-[74%]"
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="aodRoseFallback" cx="50%" cy="45%" r="55%">
                  <stop offset="0%" stopColor="#8B1E24" />
                  <stop offset="55%" stopColor="#5C1015" />
                  <stop offset="100%" stopColor="#120608" />
                </radialGradient>
              </defs>
              <path
                d="M32 10C22 10 14 18 14 28C14 39 22 48 32 52C42 48 50 39 50 28C50 18 42 10 32 10Z"
                fill="url(#aodRoseFallback)"
                stroke="#8B1E24"
                strokeOpacity="0.4"
                strokeWidth="1"
              />
            </svg>
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_50%,transparent_54%,rgba(6,6,8,0.76)_100%)]"
          />
        </span>
      </span>
    );
  }
);

CrimsonRoseMark.displayName = 'CrimsonRoseMark';
