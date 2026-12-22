import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ForgeLogo } from './ForgeLogo';

interface SplashScreenProps {
  onFinish: () => void;
}

const SPARK_COUNT = 50;
const SPARK_COLORS = ['#fef9c3', '#fde047', '#fbbf24', '#f59e0b', '#fb923c'];

export function SplashScreen({ onFinish }: SplashScreenProps) {
  const [phase, setPhase] = useState<'forge' | 'dissolve'>('forge');

  const sparks = useMemo(() => {
    return Array.from({ length: SPARK_COUNT }, (_, idx) => {
      // Deterministic golden radial spread toward edges (no SSR/render jitter)
      const goldenAngle = idx * 2.399963229728653;
      const dist = 160 + ((idx * 37) % 340);
      const sx = Math.round(Math.cos(goldenAngle) * dist);
      const sy = Math.round(Math.sin(goldenAngle) * dist * 0.85 - 24);
      const rotDeg = Math.round((goldenAngle * 180) / Math.PI);
      const delayMs = idx % 2 === 0 ? (idx % 5) * 18 : 260 + (idx % 4) * 20;
      const lengthPx = 12 + (idx % 5) * 4;
      const color = SPARK_COLORS[idx % SPARK_COLORS.length];
      return {
        id: idx,
        lengthPx,
        color,
        style: {
          '--sx': `${sx}px`,
          '--sy': `${sy}px`,
          '--srot': `${rotDeg}deg`,
          '--sdelay': `${delayMs}ms`,
          width: `${lengthPx}px`,
          backgroundColor: color,
        } as CSSProperties,
      };
    });
  }, []);

  useEffect(() => {
    const dissolveTimer = setTimeout(() => {
      setPhase('dissolve');
    }, 1080);

    const finishTimer = setTimeout(() => {
      onFinish();
    }, 1500);

    return () => {
      clearTimeout(dissolveTimer);
      clearTimeout(finishTimer);
    };
  }, [onFinish]);

  return (
    <div
      data-testid="splash-screen"
      data-phase={phase}
      aria-label="Caricamento EDILIX"
      style={{
        transform: phase === 'dissolve' ? 'translate3d(0,0,0) scale(1.04)' : 'translate3d(0,0,0) scale(1)',
        opacity: phase === 'dissolve' ? 0 : 1,
        willChange: 'transform, opacity',
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[#050507] transition-[transform,opacity] duration-[420ms] ease-out"
    >
      {/* Radial Warm Forge Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(245,158,11,0.2),transparent_58%)]"
      />

      {/* Center Forge Stage: 50 GPU-Accelerated Sparks + Hammer + Anvil + Impact Shockwave */}
      <div className="relative z-10 flex flex-col items-center px-6">
        <div className="relative flex h-44 w-64 items-center justify-center">
          {/* Shockwave impact ring */}
          <div
            aria-hidden="true"
            className="animate-forge-shockwave pointer-events-none absolute top-[46%] h-16 w-16 rounded-full border-2 border-amber-400/90"
          />

          {/* 50 GPU Sparks bursting outward */}
          <div
            data-testid="splash-sparks-layer"
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-[48%] h-0 w-0"
          >
            {sparks.map((spark) => (
              <span
                key={spark.id}
                data-spark="true"
                style={spark.style}
                className="animate-forge-spark absolute left-0 top-0 block h-[2.5px] origin-left rounded-full opacity-0"
              />
            ))}
          </div>

          <svg
            viewBox="0 0 240 165"
            className="h-40 w-60 overflow-visible drop-shadow-[0_0_24px_rgba(245,158,11,0.28)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="forgeGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fde68a" />
                <stop offset="50%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#b45309" />
              </linearGradient>
              <linearGradient id="anvilDarkGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#52525b" />
                <stop offset="55%" stopColor="#27272a" />
                <stop offset="100%" stopColor="#18181b" />
              </linearGradient>
            </defs>

            {/* Anvil */}
            <g className="animate-forge-anvil">
              <path
                d="M42 94 H186 C198 94 206 99 208 106 C190 112 174 114 158 114 H146 L154 134 H170 V146 H70 V134 H86 L94 114 H66 C52 114 36 105 26 96 C32 94 37 94 42 94 Z"
                fill="url(#anvilDarkGrad)"
                stroke="#f59e0b"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path
                d="M46 95.5 H182"
                stroke="#fde047"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </g>

            {/* Stylized Golden Hammer */}
            <g className="animate-forge-hammer">
              <rect
                x="118"
                y="34"
                width="92"
                height="11"
                rx="5"
                fill="#71717a"
                stroke="#fbbf24"
                strokeWidth="1.6"
              />
              <path
                d="M78 16 H134 V56 H86 L74 44 V24 Z"
                fill="url(#forgeGoldGrad)"
                stroke="#fef3c7"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <rect x="86" y="54" width="44" height="5" rx="2" fill="#fef08a" />
            </g>
          </svg>
        </div>

        <ForgeLogo size="lg" pulse />
        <p className="mt-3 font-mono text-xs uppercase tracking-[0.26em] text-zinc-400">
          Ingegneria Rapida di Cantiere
        </p>
      </div>
    </div>
  );
}
