import { useEffect, useState } from 'react';
import { ForgeLogo } from './ForgeLogo';

interface SplashScreenProps {
  onFinish: () => void;
}

export function SplashScreen({ onFinish }: SplashScreenProps) {
  const [phase, setPhase] = useState<'enter' | 'exit'>('enter');

  useEffect(() => {
    const exitTimer = setTimeout(() => {
      setPhase('exit');
    }, 900);

    const finishTimer = setTimeout(() => {
      onFinish();
    }, 1220);

    return () => {
      clearTimeout(exitTimer);
      clearTimeout(finishTimer);
    };
  }, [onFinish]);

  return (
    <div
      data-testid="splash-screen"
      data-phase={phase}
      aria-label="Caricamento EDILIX"
      style={{
        opacity: phase === 'exit' ? 0 : 1,
        transform: phase === 'exit' ? 'scale(1.015)' : 'scale(1)',
        willChange: 'transform, opacity',
      }}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#09090b] transition-[opacity,transform] duration-300 ease-out"
    >
      <div className="flex flex-col items-center gap-6 px-6">
        <ForgeLogo size="lg" />
        <div className="w-44 space-y-2.5 text-center">
          <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/10">
            <div className="animate-pro-splash-sweep h-full w-full rounded-full bg-amber-500" />
          </div>
          <p className="text-xs font-medium tracking-wide text-zinc-500">
            Preventivazione e rilievo di cantiere
          </p>
        </div>
      </div>
    </div>
  );
}
