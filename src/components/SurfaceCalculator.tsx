import { useMemo, useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, PlusCircle } from 'lucide-react';
import type { SurfaceCalcType } from '../types';
import { calculateSurfaceWithWaste } from '../utils/quoteMath';

interface SurfaceCalculatorProps {
  onInsertSnippet: (snippet: string) => void;
  embedded?: boolean;
}

const CALC_MODES: Array<{ id: SurfaceCalcType; label: string }> = [
  { id: 'pittura_rasatura', label: 'Vernice / Rasatura' },
  { id: 'piastrelle', label: 'Piastrelle' },
  { id: 'cavi_tubi', label: 'Cavi / Tubi (ml)' },
];

export function SurfaceCalculator({ onInsertSnippet, embedded = false }: SurfaceCalculatorProps) {
  const [isOpen, setIsOpen] = useState(!embedded);
  const [calcType, setCalcType] = useState<SurfaceCalcType>('pittura_rasatura');
  const [lengthM, setLengthM] = useState<number>(4);
  const [widthOrHeightM, setWidthOrHeightM] = useState<number>(2.7);
  const [count, setCount] = useState<number>(1);
  const [insertedFeedback, setInsertedFeedback] = useState(false);

  const result = useMemo(
    () =>
      calculateSurfaceWithWaste({
        type: calcType,
        lengthM,
        widthOrHeightM,
        count,
        wastePct: 10,
      }),
    [calcType, lengthM, widthOrHeightM, count],
  );

  const applyPreset = (type: SurfaceCalcType, len: number, sec: number, qty: number) => {
    setCalcType(type);
    setLengthM(len);
    setWidthOrHeightM(sec);
    setCount(qty);
  };

  const handleInsert = () => {
    onInsertSnippet(result.aiDescriptionSnippet);
    setInsertedFeedback(true);
    setTimeout(() => setInsertedFeedback(false), 2000);
  };

  return (
    <section
      data-testid="surface-calculator"
      className={
        embedded
          ? 'rounded-lg border border-zinc-800 bg-[#09090b] p-4'
          : 'rounded-xl border border-zinc-800 bg-[#18181b] p-5'
      }
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Calculator className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
          <div>
            <h3 className="font-display text-sm font-semibold text-zinc-100">
              Calcolatore Misure &amp; Superfici (+10% Sfrido)
            </h3>
            <p className="text-[11px] text-zinc-400">
              Calcola mq di pittura, piastrelle o metri lineari e inserisci subito nella descrizione.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          className="rounded-lg border border-zinc-800 bg-[#09090b] p-1.5 text-zinc-400 hover:text-zinc-100"
        >
          {isOpen ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {isOpen && (
        <div className="mt-4 space-y-4 border-t border-zinc-800 pt-4">
          {/* Type Switch + Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-zinc-800 bg-[#09090b] p-1">
              {CALC_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setCalcType(m.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    calcType === m.id
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-300 hover:text-zinc-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset('pittura_rasatura', 4, 2.7, 1)}
                className="rounded border border-zinc-800 bg-[#09090b] px-2 py-1 text-[11px] text-zinc-400 hover:border-amber-500/60 hover:text-amber-400"
              >
                Parete 4×2,7m
              </button>
              <button
                type="button"
                onClick={() => applyPreset('piastrelle', 3, 2.5, 1)}
                className="rounded border border-zinc-800 bg-[#09090b] px-2 py-1 text-[11px] text-zinc-400 hover:border-amber-500/60 hover:text-amber-400"
              >
                Bagno 3×2,5m
              </button>
              <button
                type="button"
                onClick={() => applyPreset('cavi_tubi', 15, 1, 2)}
                className="rounded border border-zinc-800 bg-[#09090b] px-2 py-1 text-[11px] text-zinc-400 hover:border-amber-500/60 hover:text-amber-400"
              >
                2×15m Cavo/Tubo
              </button>
            </div>
          </div>

          {/* Numeric Inputs */}
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="calc-len" className="block text-[11px] text-zinc-400 mb-1">
                Lunghezza (m)
              </label>
              <input
                id="calc-len"
                type="number"
                min={0}
                step="0.1"
                value={lengthM}
                onChange={(e) => setLengthM(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>

            {calcType !== 'cavi_tubi' ? (
              <div>
                <label htmlFor="calc-height" className="block text-[11px] text-zinc-400 mb-1">
                  {calcType === 'piastrelle' ? 'Larghezza (m)' : 'Altezza (m)'}
                </label>
                <input
                  id="calc-height"
                  type="number"
                  min={0}
                  step="0.1"
                  value={widthOrHeightM}
                  onChange={(e) => setWidthOrHeightM(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="calc-routes" className="block text-[11px] text-zinc-400 mb-1">
                  Tratte / Linee
                </label>
                <input
                  id="calc-routes"
                  type="number"
                  min={1}
                  step={1}
                  value={count}
                  onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}

            {calcType !== 'cavi_tubi' ? (
              <div>
                <label htmlFor="calc-count" className="block text-[11px] text-zinc-400 mb-1">
                  N. Pareti / Locali
                </label>
                <input
                  id="calc-count"
                  type="number"
                  min={1}
                  step={1}
                  value={count}
                  onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>
            ) : (
              <div className="flex flex-col justify-end">
                <div className="rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-2 text-center">
                  <span className="block text-[10px] text-zinc-500">Sfrido</span>
                  <span className="font-mono text-xs font-bold text-amber-400">+10%</span>
                </div>
              </div>
            )}
          </div>

          {/* Result & Insert CTA */}
          <div className="flex flex-col gap-3 rounded-lg border border-amber-500/30 bg-[#09090b] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-xs text-zinc-400">Netto {result.netAmount} {result.unit} →</span>
                <span
                  data-testid="surface-calc-total"
                  className="font-mono text-base font-bold text-amber-400 tabular-nums"
                >
                  {result.totalWithWaste} {result.unit} (+10% sfrido)
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">{result.estimatedContainersLabel}</p>
            </div>

            <button
              type="button"
              onClick={handleInsert}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              {insertedFeedback ? 'Inserito!' : 'Inserisci in Descrizione'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
