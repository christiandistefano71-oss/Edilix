import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Crown, Layers, Link2, Minus, Plus, RefreshCw, Ruler, Sparkles } from 'lucide-react';
import type { FloorPlan2D } from '../types';
import {
  applySectorClarification,
  computeFloorPlanMetrics,
  renderFloorPlanSvgString,
  updateFloorPlanWallLength,
} from '../utils/floorPlan';
import { TECHNICAL_ESTIMATE_PDF_DISCLAIMER } from '../utils/quoteMath';

interface FloorPlanCardProps {
  plan: FloorPlan2D;
  isPro?: boolean;
  onChangePlan: (next: FloorPlan2D) => void;
  onRescaleMaterials?: (previousAreaMq: number, nextAreaMq: number) => void;
  onRequestUpgrade?: () => void;
}

export function FloorPlanCard({
  plan,
  isPro = false,
  onChangePlan,
  onRescaleMaterials,
  onRequestUpgrade,
}: FloorPlanCardProps) {
  const [syncOpposite, setSyncOpposite] = useState(true);
  const [baselineAreaMq, setBaselineAreaMq] = useState<number>(plan.areaMq);
  const [rescaledFeedback, setRescaledFeedback] = useState(false);

  const normalized = useMemo(() => computeFloorPlanMetrics(plan), [plan]);

  const svgDataUri = useMemo(() => {
    const svg = renderFloorPlanSvgString(normalized, 'dark');
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [normalized]);

  const activeAmbiguity =
    normalized.ambiguitaSettore && !normalized.ambiguitaSettore.resolved
      ? normalized.ambiguitaSettore
      : null;

  const handleResolveAmbiguity = (option: string) => {
    if (!activeAmbiguity) return;
    onChangePlan(applySectorClarification(normalized, activeAmbiguity.wallId, option));
  };

  const areaChanged =
    baselineAreaMq > 0 && Math.abs(normalized.areaMq - baselineAreaMq) >= 0.05;

  const handleWallStep = (wallId: 'A' | 'B' | 'C' | 'D', delta: number) => {
    const target = normalized.walls.find((w) => w.id === wallId);
    if (!target) return;
    const next = updateFloorPlanWallLength(
      normalized,
      wallId,
      Math.round((target.lengthMeters + delta) * 100) / 100,
      syncOpposite,
    );
    onChangePlan(next);
  };

  const handleWallInput = (wallId: 'A' | 'B' | 'C' | 'D', rawVal: string) => {
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const next = updateFloorPlanWallLength(normalized, wallId, parsed, syncOpposite);
    onChangePlan(next);
  };

  const handleCeilingHeight = (rawVal: string) => {
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed < 1.8 || parsed > 6.0) return;
    const next = computeFloorPlanMetrics({
      ...normalized,
      ceilingHeightMeters: parsed,
      walls: normalized.walls.map((w) => ({ ...w, heightMeters: parsed })),
    });
    onChangePlan(next);
  };

  const handleRescale = () => {
    if (!onRescaleMaterials) return;
    onRescaleMaterials(baselineAreaMq, normalized.areaMq);
    setBaselineAreaMq(normalized.areaMq);
    setRescaledFeedback(true);
    setTimeout(() => setRescaledFeedback(false), 2200);
  };

  return (
    <section
      data-testid="floor-plan-card"
      className="space-y-4 rounded-2xl border border-amber-500/30 bg-zinc-900/75 p-5 backdrop-blur-xl md:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <Layers className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-50">
              Planimetria 2D Quotata — {normalized.roomName}
            </h2>
            <p className="text-xs text-zinc-400">
              Modifica i metri delle pareti con un tocco: area, perimetro e superficie pareti si aggiornano all&apos;istante.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSyncOpposite((prev) => !prev)}
          aria-pressed={syncOpposite}
          className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-transform duration-75 active:scale-95 ${
            syncOpposite
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
              : 'border-zinc-700 bg-[#09090b] text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
          {syncOpposite ? 'Pareti opposte collegate' : 'Pareti indipendenti'}
        </button>
      </div>

      {/* High-Value Time Saved Banner */}
      <div
        data-testid="floorplan-value-banner"
        className="flex flex-col gap-3 rounded-xl border border-emerald-500/35 bg-emerald-950/25 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-emerald-100">
            <strong className="font-semibold text-emerald-300">
              Hai appena risparmiato 45 minuti di rilievo manuale
            </strong>{' '}
            e creato una planimetria da studio tecnico.
          </p>
        </div>
        {!isPro && onRequestUpgrade && (
          <button
            type="button"
            data-testid="unlock-pdf-hd-btn"
            onClick={onRequestUpgrade}
            className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 whitespace-nowrap transition-transform duration-75 hover:bg-amber-400 active:scale-95"
          >
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>PDF HD senza filigrana</span>
          </button>
        )}
      </div>

      {/* One-Tap Sector Ambiguity Check (Anti-Hallucination & Zero Duplication) */}
      {activeAmbiguity && (
        <div
          data-testid="sector-ambiguity-card"
          className="space-y-2.5 rounded-xl border border-amber-500/50 bg-amber-950/25 p-4"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                Verifica rapida · {activeAmbiguity.sectorLabel}
              </p>
              <p className="mt-0.5 text-xs font-medium text-zinc-100">
                {activeAmbiguity.question}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {activeAmbiguity.options.map((opt) => (
              <button
                key={opt}
                type="button"
                data-testid={`ambiguity-option-${opt.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onClick={() => handleResolveAmbiguity(opt)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-400/50 bg-zinc-950/80 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-transform duration-75 hover:border-amber-400 hover:bg-amber-500 hover:text-zinc-950 active:scale-95"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        {/* Crisp CAD SVG Preview */}
        <div className="overflow-hidden rounded-xl border border-zinc-800 bg-[#0b0c10] lg:col-span-7">
          <img
            src={svgDataUri}
            alt={`Planimetria 2D quotata ${normalized.roomName}`}
            className="block h-auto w-full select-none"
          />
        </div>

        {/* Metrics + One-Tap Wall Editors */}
        <div className="space-y-4 lg:col-span-5">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-zinc-800 bg-[#09090b] px-2.5 py-2.5">
              <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Superficie
              </span>
              <span
                data-testid="floor-plan-area"
                className="mt-1 block whitespace-nowrap font-mono text-sm font-bold text-amber-400 tabular-nums sm:text-base"
              >
                {normalized.areaMq.toFixed(2)} m²
              </span>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#09090b] px-2.5 py-2.5">
              <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Perimetro
              </span>
              <span className="mt-1 block whitespace-nowrap font-mono text-sm font-bold text-zinc-100 tabular-nums sm:text-base">
                {normalized.perimeterMl.toFixed(2)} ml
              </span>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#09090b] px-2.5 py-2.5">
              <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Pareti nette
              </span>
              <span className="mt-1 block whitespace-nowrap font-mono text-sm font-bold text-emerald-400 tabular-nums sm:text-base">
                {normalized.wallSurfaceMq.toFixed(1)} m²
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {normalized.walls.map((wall) => (
              <div
                key={wall.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2"
              >
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-amber-500/20 font-mono text-[11px] font-bold text-amber-300">
                      {wall.id}
                    </span>
                    <span className="truncate">{wall.label}</span>
                  </span>
                  {wall.openings.length > 0 && (
                    <span className="mt-0.5 block pl-6 text-[10px] text-zinc-500">
                      {wall.openings
                        .map((o) =>
                          o.type === 'door'
                            ? `Porta ${o.widthMeters.toFixed(2)}m`
                            : `Finestra ${o.widthMeters.toFixed(2)}m`,
                        )
                        .join(' · ')}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    data-testid={`wall-minus-${wall.id}`}
                    aria-label={`Riduci parete ${wall.id} di 0.1 metri`}
                    onClick={() => handleWallStep(wall.id, -0.1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-200 transition-transform duration-75 hover:border-amber-500/60 active:scale-95"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <input
                    type="number"
                    min={0.5}
                    max={30}
                    step={0.1}
                    data-testid={`wall-input-${wall.id}`}
                    aria-label={`Lunghezza parete ${wall.id} in metri`}
                    value={wall.lengthMeters}
                    onChange={(e) => handleWallInput(wall.id, e.target.value)}
                    className="h-8 w-16 rounded-lg border border-zinc-700 bg-zinc-950 px-1.5 text-center font-mono text-xs font-semibold text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid={`wall-plus-${wall.id}`}
                    aria-label={`Aumenta parete ${wall.id} di 0.1 metri`}
                    onClick={() => handleWallStep(wall.id, 0.1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-200 transition-transform duration-75 hover:border-amber-500/60 active:scale-95"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}

            <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2">
              <label
                htmlFor="floorplan-ceiling-height"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300"
              >
                <Ruler className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                Altezza soffitto (m)
              </label>
              <input
                id="floorplan-ceiling-height"
                type="number"
                min={1.8}
                max={6.0}
                step={0.05}
                value={normalized.ceilingHeightMeters}
                onChange={(e) => handleCeilingHeight(e.target.value)}
                className="h-8 w-20 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-center font-mono text-xs font-semibold text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {onRescaleMaterials && (
            <button
              type="button"
              data-testid="rescale-materials-btn"
              onClick={handleRescale}
              disabled={!areaChanged && !rescaledFeedback}
              className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-transform duration-75 active:scale-95 ${
                rescaledFeedback
                  ? 'border border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
                  : areaChanged
                    ? 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                    : 'border border-zinc-800 bg-zinc-950 text-zinc-500 cursor-not-allowed'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {rescaledFeedback
                ? 'Materiali aggiornati ai nuovi m²'
                : areaChanged
                  ? `Aggiorna materiali sui m² (${normalized.areaMq.toFixed(2)} m²)`
                  : 'Modifica una parete per ricalcolare i materiali'}
            </button>
          )}

          {normalized.rooms && normalized.rooms.length > 0 && (
            <div
              data-testid="floor-plan-rooms-strip"
              className="space-y-1.5 rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2.5"
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Stanze rilevate ({normalized.rooms.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {normalized.rooms.map((room, idx) => (
                  <span
                    key={`${room.name}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200"
                  >
                    <span className="font-semibold text-amber-300">{room.name}</span>
                    {typeof room.areaMq === 'number' && room.areaMq > 0 && (
                      <span className="font-mono text-[10px] text-zinc-400">
                        {room.areaMq.toFixed(1)} m²
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {normalized.mepPoints && normalized.mepPoints.length > 0 && (
            <div
              data-testid="floor-plan-mep-legend"
              className="space-y-1.5 rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2.5"
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Mappa Impianti &amp; Elementi ({normalized.mepPoints.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {normalized.mepPoints.map((pt) => (
                  <span
                    key={pt.id}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2 py-1 text-[10.5px] text-zinc-200"
                  >
                    <span className="rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9.5px] font-bold text-amber-300">
                      {pt.type === 'punto_acqua'
                        ? 'H2O'
                        : pt.type === 'pilastro'
                          ? 'PIL'
                          : pt.type === 'termosifone'
                            ? 'RAD'
                            : pt.type === 'quadro_elettrico'
                              ? 'QE'
                              : 'E'}
                    </span>
                    <span>{pt.label}</span>
                    {pt.wallId && <span className="font-mono text-[10px] text-zinc-500">P.{pt.wallId}</span>}
                  </span>
                ))}
              </div>
            </div>
          )}

          {normalized.notes && (
            <p className="text-[11px] leading-relaxed text-zinc-400">
              {normalized.notes}
            </p>
          )}

          <p
            data-testid="floor-plan-disclaimer"
            className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 text-[10.5px] italic leading-snug text-zinc-500"
          >
            {TECHNICAL_ESTIMATE_PDF_DISCLAIMER}
          </p>
        </div>
      </div>
    </section>
  );
}
