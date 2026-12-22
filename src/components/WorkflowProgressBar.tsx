import { ArrowRight, CheckCircle2 } from 'lucide-react';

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
  { num: 1, label: 'Sezione 1: Setup & Fornitore', shortLabel: '1. Setup', hint: 'Mestiere, cliente, listino' },
  { num: 2, label: 'Sezione 2: Acquisizione & PRO SCAN', shortLabel: '2. Acquisisci', hint: 'Foto, voce e video AR' },
  { num: 3, label: 'Sezione 3: Preventivo & PDF', shortLabel: '3. Firma & PDF', hint: 'Link reali e invio' },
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
      className="rounded-xl border border-zinc-800 bg-[#18181b] px-3 py-2.5 sm:px-4 sm:py-3"
    >
      <ol className="flex items-center justify-between gap-1.5 sm:gap-3">
        {STEPS.map((step, idx) => {
          const isActive = currentStep === step.num;
          const isDone = currentStep > step.num;
          const isClickable = Boolean(onSelectStep) && (step.num === 1 || hasActiveQuote);

          return (
            <li key={step.num} className="flex flex-1 items-center gap-1.5 sm:gap-3 min-w-0">
              <button
                type="button"
                disabled={!isClickable}
                onClick={() => isClickable && onSelectStep?.(step.num)}
                aria-current={isActive ? 'step' : undefined}
                className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors min-w-0 ${
                  isActive
                    ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                    : isDone
                      ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-300'
                      : 'border-zinc-800/80 bg-[#09090b] text-zinc-400'
                } ${isClickable ? 'cursor-pointer hover:border-amber-500/60' : 'cursor-default opacity-80'}`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                    isActive
                      ? 'bg-amber-500 text-zinc-950'
                      : isDone
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {isDone ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : step.num}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-bold sm:text-xs">
                    <span className="sm:hidden">{step.shortLabel}</span>
                    <span className="hidden sm:inline">{step.label}</span>
                  </span>
                  <span className="hidden md:block truncate text-[10px] text-zinc-400">
                    {step.hint}
                  </span>
                </span>
              </button>

              {idx < STEPS.length - 1 && (
                <ArrowRight
                  className="hidden sm:block h-4 w-4 shrink-0 text-zinc-600"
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
