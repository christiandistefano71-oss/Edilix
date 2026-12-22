import { ArrowRight, Check } from 'lucide-react';

export type WorkflowStepNumber = 1 | 2 | 3;

interface WorkflowProgressBarProps {
  currentStep: WorkflowStepNumber;
  hasActiveQuote?: boolean;
  onSelectStep?: (step: WorkflowStepNumber) => void;
}

const STEPS: Array<{
  num: WorkflowStepNumber;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  { num: 1, label: '1. Setup', shortLabel: '1. Setup', hint: 'Mestiere, fornitore e margini' },
  { num: 2, label: '2. Rilievo', shortLabel: '2. Rilievo', hint: 'Foto nitide, voce o chiamata live' },
  { num: 3, label: '3. Preventivo & Firma', shortLabel: '3. Preventivo', hint: 'Link reali, firma e PDF A4' },
];

export function WorkflowProgressBar({
  currentStep,
  hasActiveQuote = false,
  onSelectStep,
}: WorkflowProgressBarProps) {
  return (
    <nav
      aria-label="Avanzamento guidato preventivo"
      data-testid="workflow-progress-bar"
      className="rounded-2xl border border-white/10 bg-zinc-900/70 px-2.5 py-2 backdrop-blur-xl sm:px-3.5 sm:py-2.5"
    >
      <ol className="flex items-center justify-between gap-1.5 sm:gap-2.5">
        {STEPS.map((step, idx) => {
          const isActive = currentStep === step.num;
          const isDone = currentStep > step.num;
          const isClickable = Boolean(onSelectStep) && (step.num === 1 || step.num === 2 || hasActiveQuote);

          return (
            <li key={step.num} className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                disabled={!isClickable}
                onClick={() => isClickable && onSelectStep?.(step.num)}
                aria-current={isActive ? 'step' : undefined}
                className={`flex w-full min-w-0 items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-all duration-150 ${
                  isActive
                    ? 'bg-amber-500/12 text-amber-300 ring-1 ring-amber-500/40'
                    : isDone
                      ? 'bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/25'
                      : 'text-zinc-400'
                } ${
                  isClickable
                    ? 'cursor-pointer hover:bg-white/5 active:scale-[0.98]'
                    : 'cursor-default opacity-65'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums ${
                    isActive
                      ? 'bg-amber-500 text-zinc-950'
                      : isDone
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-white/10 text-zinc-400'
                  }`}
                >
                  {isDone ? <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" /> : step.num}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold whitespace-nowrap">
                    <span className="sm:hidden">{step.shortLabel}</span>
                    <span className="hidden sm:inline">{step.label}</span>
                  </span>
                  <span className="hidden truncate text-[11px] text-zinc-500 md:block">
                    {step.hint}
                  </span>
                </span>
              </button>

              {idx < STEPS.length - 1 && (
                <ArrowRight
                  className="hidden h-3.5 w-3.5 shrink-0 text-zinc-600 sm:block"
                  aria-hidden="true"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
