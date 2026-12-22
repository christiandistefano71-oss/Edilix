interface ForgeLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export function ForgeLogo({ size = 'sm', showWordmark = true }: ForgeLogoProps) {
  const boxSize =
    size === 'lg' ? 'h-14 w-14 rounded-2xl' : size === 'md' ? 'h-10 w-10 rounded-xl' : 'h-8 w-8 rounded-lg';
  const iconSize = size === 'lg' ? 'h-7 w-7' : size === 'md' ? 'h-5 w-5' : 'h-4 w-4';
  const textSize = size === 'lg' ? 'text-3xl tracking-[-0.03em]' : size === 'md' ? 'text-xl tracking-[-0.025em]' : 'text-[17px] tracking-[-0.02em]';

  return (
    <div className="inline-flex items-center gap-2.5">
      <div
        className={`flex shrink-0 items-center justify-center bg-amber-500 text-zinc-950 ring-1 ring-white/20 ring-inset ${boxSize}`}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={iconSize}>
          <path
            d="M4 5.5H20V9H8.2V10.8H16.8V14.1H8.2V15.5H20V19H4V5.5Z"
            fill="currentColor"
          />
          <path d="M16.8 10.8H20V14.1H16.8V10.8Z" fill="#09090b" fillOpacity="0.22" />
        </svg>
      </div>
      {showWordmark && (
        <span className={`font-display font-bold text-zinc-50 whitespace-nowrap ${textSize}`}>
          EDIL<span className="text-amber-500">IX</span>
        </span>
      )}
    </div>
  );
}
