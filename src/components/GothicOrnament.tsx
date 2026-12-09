import React from 'react';

interface CornerOrnamentsProps {
  variant?: 'silver' | 'crimson' | 'gold' | 'violet';
  className?: string;
}

/**
 * Editorial minimalism: corner brackets intentionally omitted to keep cards clean and spacious.
 * Export preserved for backward compatibility across views.
 */
export const GothicCornerOrnaments: React.FC<CornerOrnamentsProps> = () => null;

interface DividerProps {
  variant?: 'crimson' | 'silver' | 'gold' | 'violet';
  className?: string;
}

/**
 * Ultra-clean editorial hairline divider with subtle tonal center accent.
 */
export const GothicSectionDivider: React.FC<DividerProps> = ({
  variant = 'silver',
  className = '',
}) => {
  const dotColor =
    variant === 'crimson'
      ? 'bg-[#8B1E24]'
      : variant === 'gold'
        ? 'bg-[#C4A05A]'
        : variant === 'violet'
          ? 'bg-[#8E62C4]'
          : 'bg-[#7E8591]/50';

  return (
    <div aria-hidden="true" className={`flex items-center justify-center gap-3 w-full ${className}`}>
      <div className="h-px flex-1 bg-[rgba(200,205,213,0.08)]" />
      <span className={`w-1.5 h-1.5 rotate-45 shrink-0 ${dotColor}`} />
      <div className="h-px flex-1 bg-[rgba(200,205,213,0.08)]" />
    </div>
  );
};
