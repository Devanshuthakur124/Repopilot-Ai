import React from 'react';

interface RepoPilotLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'h-7 w-7', text: 'text-sm', tag: 'text-[10px]' },
  md: { box: 'h-8 w-8', text: 'text-[15px]', tag: 'text-[10px]' },
  lg: { box: 'h-11 w-11', text: 'text-xl', tag: 'text-xs' },
};

export const RepoPilotLogo: React.FC<RepoPilotLogoProps> = ({
  size = 'sm',
  showWordmark = false,
  className = '',
}) => {
  const s = SIZE_MAP[size];
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        fill="none"
        className={`${s.box} shrink-0`}
        aria-label="RepoPilot AI"
      >
        <rect width="64" height="64" rx="14" fill="#171717" />
        <path
          d="M21 44V26C21 22.686 23.686 20 27 20H37"
          stroke="#FFFFFF"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21 43L41 23"
          stroke="#FFFFFF"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
        <path
          d="M34 20H44V30"
          stroke="#FFFFFF"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="21" cy="44" r="4.5" fill="#171717" stroke="#FFFFFF" strokeWidth="3.2" />
        <circle cx="44" cy="20" r="4.8" fill="#C8F169" />
      </svg>

      {showWordmark && (
        <span className="inline-flex items-baseline gap-1.5 leading-none">
          <span className={`${s.text} font-semibold tracking-tight text-[#171717]`}>
            RepoPilot
          </span>
          <span className={`${s.tag} font-mono uppercase tracking-[0.12em] text-[#787872]`}>
            AI
          </span>
        </span>
      )}
    </span>
  );
};
