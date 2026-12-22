interface ForgeLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  pulse?: boolean;
}

export function ForgeLogo({ size = 'sm', showWordmark = true, pulse = false }: ForgeLogoProps) {
  const boxSize =
    size === 'lg' ? 'h-16 w-16 rounded-2xl' : size === 'md' ? 'h-11 w-11 rounded-xl' : 'h-8 w-8 rounded-lg';
  const iconSize = size === 'lg' ? 'h-9 w-9' : size === 'md' ? 'h-6 w-6' : 'h-4 w-4';
  const textSize = size === 'lg' ? 'text-4xl' : size === 'md' ? 'text-2xl' : 'text-lg';

  return (
    <div className={`inline-flex items-center gap-3 ${pulse ? 'animate-pulse' : ''}`}>
      <div
        className={`flex shrink-0 items-center justify-center bg-amber-500 text-zinc-950 shadow-[0_0_24px_rgba(245,158,11,0.28)] ${boxSize}`}
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={iconSize}
        >
          {/* Geometric Anvil silhouette */}
          <path
            d="M4 11H24L28 14.5H23.5V18.5H21.5L23.5 25H8.5L10.5 18.5H7.5L4 14.5V11Z"
            fill="currentColor"
          />
          {/* Integrated negative-space Lightning Bolt */}
          <path
            d="M17.2 5L12.5 14H16.2L14.5 21L20.5 12H16.6L17.2 5Z"
            fill="#f59e0b"
            stroke="#09090b"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {showWordmark && (
        <span
          className={`font-display font-extrabold tracking-tight text-zinc-100 whitespace-nowrap ${textSize}`}
        >
          EDIL<span className="text-amber-500">IX</span>
        </span>
      )}
    </div>
  );
}
