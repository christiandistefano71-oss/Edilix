import { Camera, Check, ScanLine } from 'lucide-react';
import type { ScanGuideStep } from '../utils/floorPlan';

interface LaserScanOverlayProps {
  active: boolean;
  interventionLabel: string;
  steps: ScanGuideStep[];
  capturedCount: number;
  coveragePct: number;
  isCapturing: boolean;
  onCaptureStep: () => void;
}

const ANCHOR_NODES = [
  { top: '24%', left: '18%', delay: '0ms', color: 'bg-amber-400' },
  { top: '31%', left: '72%', delay: '450ms', color: 'bg-emerald-400' },
  { top: '48%', left: '34%', delay: '900ms', color: 'bg-emerald-400' },
  { top: '53%', left: '79%', delay: '1300ms', color: 'bg-amber-400' },
  { top: '39%', left: '54%', delay: '650ms', color: 'bg-amber-300' },
];

export function LaserScanOverlay({
  active,
  interventionLabel,
  steps,
  capturedCount,
  coveragePct,
  isCapturing,
  onCaptureStep,
}: LaserScanOverlayProps) {
  if (!active) return null;

  const totalSteps = steps.length;
  const clampedCount = Math.min(totalSteps, capturedCount);
  const currentStepIdx = Math.min(totalSteps - 1, clampedCount);
  const currentStep = steps[currentStepIdx];
  const isComplete = clampedCount >= totalSteps;

  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(100, Math.max(0, coveragePct)) / 100);

  return (
    <>
      {/* 60fps Perspective Grid + Sweeping Amber/Emerald Laser Beams (pointer-events-none so 0ms tap passes straight through) */}
      <div
        aria-hidden="true"
        data-testid="lidar-laser-overlay"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {/* Subtle perspective floor/wall CAD grid */}
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(245,158,11,0.32) 1px, transparent 1px), linear-gradient(to bottom, rgba(52,211,153,0.26) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage:
              'radial-gradient(ellipse 85% 65% at 50% 44%, rgba(0,0,0,0.95) 20%, transparent 90%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 85% 65% at 50% 44%, rgba(0,0,0,0.95) 20%, transparent 90%)',
          }}
        />

        {/* Horizontal sweeping amber-emerald laser line */}
        <div className="animate-laser-sweep-y absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-400 to-transparent shadow-[0_0_16px_2px_rgba(245,158,11,0.7)]" />

        {/* Vertical sweeping emerald scanner beam */}
        <div className="animate-laser-sweep-x absolute inset-y-0 left-0 w-[1.5px] bg-gradient-to-b from-transparent via-emerald-400/90 to-transparent shadow-[0_0_14px_2px_rgba(52,211,153,0.55)]" />

        {/* Surface anchor telemetry dots */}
        {ANCHOR_NODES.map((node, idx) => (
          <span
            key={idx}
            className="animate-lidar-node absolute flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
            style={{ top: node.top, left: node.left, animationDelay: node.delay }}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${node.color} shadow-[0_0_8px_currentColor]`} />
            <span className="absolute inset-0 rounded-full border border-emerald-400/45" />
          </span>
        ))}
      </div>

      {/* Top Guided Radar & Circular Coverage Gauge */}
      <div
        data-hud-overlay="true"
        data-testid="guided-scan-radar"
        className="absolute inset-x-0 top-[max(3.6rem,calc(env(safe-area-inset-top)+3.3rem))] z-20 mx-auto max-w-xl px-3"
      >
        <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-amber-500/30 bg-zinc-950/78 px-3 py-2 backdrop-blur-xl">
          {/* Circular Coverage Progress Ring */}
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
            <svg className="h-10 w-10 -rotate-90" viewBox="0 0 42 42" aria-hidden="true">
              <circle
                cx="21"
                cy="21"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="3.5"
              />
              <circle
                cx="21"
                cy="21"
                r={radius}
                fill="none"
                stroke={isComplete ? '#34d399' : '#f59e0b'}
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset,stroke] duration-300"
              />
            </svg>
            <span
              data-testid="room-coverage-pct"
              className={`font-mono text-[9.5px] font-bold tabular-nums ${
                isComplete ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {coveragePct}%
            </span>
          </div>

          {/* Step Instruction Copy */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-400">
              <ScanLine className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {isComplete
                  ? `Copertura Stanza 100% · ${interventionLabel}`
                  : `Step ${currentStep.step}/${totalSteps} · ${interventionLabel}`}
              </span>
            </div>
            <p data-testid="guided-step-instruction" className="text-[11.5px] font-medium leading-tight text-zinc-100 line-clamp-2">
              {isComplete
                ? 'Tutti i lati acquisiti! Premi Preventivo per la planimetria 2D.'
                : currentStep.instruction}
            </p>
          </div>

          {/* One-Tap Keyframe Capture Trigger */}
          <button
            type="button"
            data-testid="capture-wall-step-btn"
            disabled={isCapturing}
            onClick={onCaptureStep}
            className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold whitespace-nowrap transition-transform duration-75 active:scale-95 disabled:opacity-50 ${
              isComplete
                ? 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
            }`}
          >
            {isComplete ? (
              <>
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>+Foto</span>
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {clampedCount + 1}/{totalSteps}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </>
  );
}
