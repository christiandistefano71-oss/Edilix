import type {
  FloorPlan2D,
  FloorPlanOpening,
  FloorPlanWall,
  MaterialItem,
  ScanInterventionId,
  TradeCategory,
} from '../types.ts';

export interface ScanGuideStep {
  step: number;
  shortLabel: string;
  instruction: string;
  coveragePct: number;
}

export interface ScanInterventionPreset {
  id: ScanInterventionId;
  label: string;
  shortLabel: string;
  categoria: TradeCategory;
  steps: ScanGuideStep[];
}

export const SCAN_INTERVENTION_PRESETS: ScanInterventionPreset[] = [
  {
    id: 'tinteggiatura',
    label: 'Tinteggiatura / Rasatura Stanza',
    shortLabel: 'Tinteggiatura',
    categoria: 'Muratura',
    steps: [
      { step: 1, shortLabel: 'Parete A', instruction: 'Inquadra la Parete Principale', coveragePct: 25 },
      { step: 2, shortLabel: 'Parete B', instruction: 'Ruota a destra verso la finestra', coveragePct: 50 },
      { step: 3, shortLabel: 'Parete C', instruction: 'Inquadra la parete opposta', coveragePct: 75 },
      { step: 4, shortLabel: 'Soffitto', instruction: 'Inquadra il soffitto e l’angolo finale', coveragePct: 100 },
    ],
  },
  {
    id: 'bagno',
    label: 'Ristrutturazione Bagno',
    shortLabel: 'Bagno',
    categoria: 'Idraulica',
    steps: [
      { step: 1, shortLabel: 'Sanitari', instruction: 'Inquadra sanitari e parete scarichi', coveragePct: 25 },
      { step: 2, shortLabel: 'Lavabo', instruction: 'Inquadra lavabo, miscelatore e sifone', coveragePct: 50 },
      { step: 3, shortLabel: 'Doccia/Vasca', instruction: 'Ruota verso doccia o vasca e rivestimenti', coveragePct: 75 },
      { step: 4, shortLabel: 'Pavimento', instruction: 'Inquadra porta, pavimento e soffitto', coveragePct: 100 },
    ],
  },
  {
    id: 'elettrico',
    label: 'Impianto Elettrico',
    shortLabel: 'Elettrico',
    categoria: 'Elettricità',
    steps: [
      { step: 1, shortLabel: 'Quadro', instruction: 'Inquadra il quadro elettrico generale', coveragePct: 25 },
      { step: 2, shortLabel: 'Parete Prese', instruction: 'Inquadra la parete con prese e interruttori', coveragePct: 50 },
      { step: 3, shortLabel: 'Parete Opposta', instruction: 'Ruota sulla parete opposta e punti luce', coveragePct: 75 },
      { step: 4, shortLabel: 'Soffitto', instruction: 'Inquadra scatole di derivazione e soffitto', coveragePct: 100 },
    ],
  },
  {
    id: 'pavimenti',
    label: 'Pavimenti / Piastrelle',
    shortLabel: 'Pavimenti',
    categoria: 'Muratura',
    steps: [
      { step: 1, shortLabel: 'Lato Ingresso', instruction: 'Inquadra la soglia d’ingresso e il pavimento', coveragePct: 25 },
      { step: 2, shortLabel: 'Lato Destro', instruction: 'Ruota a destra lungo battiscopa e parete', coveragePct: 50 },
      { step: 3, shortLabel: 'Lato Fondo', instruction: 'Inquadra la parete di fondo e la finestra', coveragePct: 75 },
      { step: 4, shortLabel: 'Angolo Finale', instruction: 'Chiudi il giro sull’ultimo lato della stanza', coveragePct: 100 },
    ],
  },
  {
    id: 'altro_vocale',
    label: 'Altro Lavoro + Vocale',
    shortLabel: 'Altro + Vocale',
    categoria: 'Manutenzione',
    steps: [
      { step: 1, shortLabel: 'Vista Generale', instruction: 'Inquadra frontalmente la zona del lavoro', coveragePct: 25 },
      { step: 2, shortLabel: 'Lato Destro', instruction: 'Ruota sul fianco destro e descrivi a voce', coveragePct: 50 },
      { step: 3, shortLabel: 'Dettaglio', instruction: 'Avvicinati al punto critico da stimare', coveragePct: 75 },
      { step: 4, shortLabel: 'Vista Ampia', instruction: 'Inquadra l’intero ambiente per la pianta', coveragePct: 100 },
    ],
  },
];

export function getInterventionPreset(id?: ScanInterventionId): ScanInterventionPreset {
  return SCAN_INTERVENTION_PRESETS.find((p) => p.id === id) ?? SCAN_INTERVENTION_PRESETS[0];
}

export function round2(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function sanitizeXmlText(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computeOpeningAreaMq(opening: FloorPlanOpening, wallHeight: number): number {
  const defaultH = opening.type === 'door' ? Math.min(wallHeight, 2.1) : Math.min(wallHeight, 1.3);
  return Math.max(0, opening.widthMeters) * Math.max(0, defaultH);
}

/**
 * Deterministically recomputes room area (m²), perimeter (ml), and net wall surface (m²)
 * subtracting doors and windows from the 4 orthogonal walls A-B-C-D.
 */
export function computeFloorPlanMetrics(plan: FloorPlan2D): FloorPlan2D {
  const findLen = (id: 'A' | 'B' | 'C' | 'D', fallback: number) => {
    const w = plan.walls.find((x) => x.id === id);
    return w && w.lengthMeters > 0 ? round2(w.lengthMeters) : fallback;
  };
  const ceilingHeight = round2(clamp(Number(plan.ceilingHeightMeters) || 2.7, 1.8, 6.0));
  const lenA = findLen('A', 4.0);
  const lenB = findLen('B', 3.5);
  const lenC = findLen('C', lenA);
  const lenD = findLen('D', lenB);

  const avgWidth = (lenA + lenC) / 2;
  const avgDepth = (lenB + lenD) / 2;
  const areaMq = round2(avgWidth * avgDepth);
  const perimeterMl = round2(lenA + lenB + lenC + lenD);

  let grossWallMq = 0;
  let openingsMq = 0;

  const walls: FloorPlanWall[] = (['A', 'B', 'C', 'D'] as const).map((id) => {
    const raw = plan.walls.find((w) => w.id === id);
    const lengthMeters = id === 'A' ? lenA : id === 'B' ? lenB : id === 'C' ? lenC : lenD;
    const heightMeters = round2(clamp(Number(raw?.heightMeters) || ceilingHeight, 1.8, 6.0));
    grossWallMq += lengthMeters * heightMeters;

    const openings: FloorPlanOpening[] = (raw?.openings ?? [])
      .filter((o) => o && (o.type === 'door' || o.type === 'window'))
      .map((o) => ({
        type: o.type,
        positionPct: Math.round(clamp(Number(o.positionPct) || 50, 15, 85)),
        widthMeters: round2(clamp(Number(o.widthMeters) || (o.type === 'door' ? 0.85 : 1.2), 0.4, Math.max(0.5, lengthMeters - 0.2))),
      }));

    for (const op of openings) {
      openingsMq += computeOpeningAreaMq(op, heightMeters);
    }

    return {
      id,
      label: raw?.label?.trim() || `Parete ${id}`,
      lengthMeters,
      heightMeters,
      openings,
    };
  });

  const wallSurfaceMq = round2(Math.max(0, grossWallMq - openingsMq));

  return {
    roomName: (plan.roomName || 'Ambiente Rilevato').trim(),
    walls,
    areaMq,
    perimeterMl,
    wallSurfaceMq,
    ceilingHeightMeters: ceilingHeight,
    notes: plan.notes?.trim() || undefined,
  };
}

/**
 * Validates and normalizes a raw floor plan object returned by Gemini JSON output.
 * Returns undefined if no usable wall data is present (never fabricates fake plans on error).
 */
export function normalizeFloorPlan(raw: unknown): FloorPlan2D | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const rawWalls = Array.isArray(obj.walls) ? obj.walls : [];
  if (rawWalls.length === 0) return undefined;

  const ids: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  const ceilingHeight = clamp(Number(obj.ceilingHeightMeters) || 2.7, 1.8, 6.0);

  const parsedWalls: FloorPlanWall[] = ids.map((id, idx) => {
    const match =
      rawWalls.find((w) => w && typeof w === 'object' && String((w as { id?: unknown }).id || '').toUpperCase() === id) ??
      rawWalls[idx];
    const rec = (match && typeof match === 'object' ? match : {}) as Record<string, unknown>;
    const len = Number(rec.lengthMeters);
    const height = Number(rec.heightMeters);
    const openingsRaw = Array.isArray(rec.openings) ? rec.openings : [];
    const openings: FloorPlanOpening[] = openingsRaw
      .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
      .map((o) => ({
        type: String(o.type || '').toLowerCase() === 'window' ? 'window' : 'door',
        positionPct: clamp(Number(o.positionPct) || 50, 15, 85),
        widthMeters: clamp(Number(o.widthMeters) || (String(o.type).toLowerCase() === 'window' ? 1.2 : 0.85), 0.4, 4.0),
      }));

    return {
      id,
      label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : `Parete ${id}`,
      lengthMeters: Number.isFinite(len) && len > 0.3 ? round2(clamp(len, 0.5, 30)) : 3.5,
      heightMeters: Number.isFinite(height) && height > 1 ? round2(clamp(height, 1.8, 6.0)) : round2(ceilingHeight),
      openings,
    };
  });

  const hasValidLength = rawWalls.some((w) => {
    const l = Number((w as { lengthMeters?: unknown })?.lengthMeters);
    return Number.isFinite(l) && l > 0.3;
  });
  if (!hasValidLength) return undefined;

  return computeFloorPlanMetrics({
    roomName: typeof obj.roomName === 'string' && obj.roomName.trim() ? obj.roomName.trim() : 'Ambiente Rilevato',
    walls: parsedWalls,
    areaMq: Number(obj.areaMq) || 0,
    perimeterMl: Number(obj.perimeterMl) || 0,
    wallSurfaceMq: Number(obj.wallSurfaceMq) || 0,
    ceilingHeightMeters: ceilingHeight,
    notes: typeof obj.notes === 'string' ? obj.notes.trim() : undefined,
  });
}

/**
 * Updates a single wall length (and mirrors opposite wall when requested to preserve rectangle)
 * returning a freshly recalculated FloorPlan2D.
 */
export function updateFloorPlanWallLength(
  plan: FloorPlan2D,
  wallId: 'A' | 'B' | 'C' | 'D',
  nextLengthMeters: number,
  syncOpposite = true,
): FloorPlan2D {
  const safeLen = round2(clamp(Number(nextLengthMeters) || 0.5, 0.5, 30));
  const oppositeMap: Record<'A' | 'B' | 'C' | 'D', 'A' | 'B' | 'C' | 'D'> = {
    A: 'C',
    C: 'A',
    B: 'D',
    D: 'B',
  };
  const updatedWalls = plan.walls.map((w) => {
    if (w.id === wallId || (syncOpposite && w.id === oppositeMap[wallId])) {
      return { ...w, lengthMeters: safeLen };
    }
    return w;
  });
  return computeFloorPlanMetrics({ ...plan, walls: updatedWalls });
}

/**
 * Rescales surface-based materials (mq, ml, m, L) proportionally when the artisan
 * tweaks the 2D floor plan dimensions.
 */
export function rescaleMaterialsToFloorPlan(
  materiali: MaterialItem[],
  previousAreaMq: number,
  nextAreaMq: number,
): MaterialItem[] {
  if (!(previousAreaMq > 0) || !(nextAreaMq > 0)) return materiali;
  const ratio = nextAreaMq / previousAreaMq;
  if (Math.abs(ratio - 1) < 0.005) return materiali;

  return materiali.map((item) => {
    const unit = (item.unita || '').toLowerCase();
    if (unit === 'mq' || unit === 'm' || unit === 'ml' || unit === 'l') {
      const scaled = Math.max(0.5, Math.round(item.quantita * ratio * 10) / 10);
      return { ...item, quantita: scaled };
    }
    return item;
  });
}

/**
 * Generates a crisp, CAD-grade 2D technical SVG floor plan string usable inline
 * in React AND rasterizable onto an HTML5 Canvas for high-DPI A4 PDF embedding.
 */
export function renderFloorPlanSvgString(
  rawPlan: FloorPlan2D,
  theme: 'dark' | 'print' = 'dark',
): string {
  const plan = computeFloorPlanMetrics(rawPlan);
  const wA = plan.walls.find((w) => w.id === 'A')!;
  const wB = plan.walls.find((w) => w.id === 'B')!;
  const wC = plan.walls.find((w) => w.id === 'C')!;
  const wD = plan.walls.find((w) => w.id === 'D')!;

  const avgW = (wA.lengthMeters + wC.lengthMeters) / 2;
  const avgH = (wB.lengthMeters + wD.lengthMeters) / 2;

  const vbW = 560;
  const vbH = 380;
  const maxDrawW = 330;
  const maxDrawH = 210;
  const scale = Math.min(maxDrawW / Math.max(0.5, avgW), maxDrawH / Math.max(0.5, avgH));
  const rectW = Math.max(120, Math.round(avgW * scale));
  const rectH = Math.max(96, Math.round(avgH * scale));
  const x0 = Math.round((vbW - rectW) / 2);
  const y0 = Math.round((vbH - rectH) / 2);
  const x1 = x0 + rectW;
  const y1 = y0 + rectH;

  const isPrint = theme === 'print';
  const bg = isPrint ? '#ffffff' : '#0b0c10';
  const grid = isPrint ? '#e4e4e7' : '#1f232b';
  const wallStroke = isPrint ? '#18181b' : '#f59e0b';
  const roomFill = isPrint ? '#f4f4f5' : '#14171f';
  const dimLine = isPrint ? '#71717a' : '#6b7280';
  const textMain = isPrint ? '#18181b' : '#f4f4f5';
  const textSub = isPrint ? '#52525b' : '#a1a1aa';
  const accent = isPrint ? '#b45309' : '#f59e0b';
  const windowColor = isPrint ? '#0284c7' : '#38bdf8';
  const doorColor = isPrint ? '#059669' : '#34d399';
  const badgeBg = isPrint ? '#fef3c7' : '#272013';

  const drawWallOpenings = (wall: FloorPlanWall): string => {
    return wall.openings
      .map((op) => {
        const ratio = clamp(op.positionPct, 18, 82) / 100;
        const lenPx = clamp(op.widthMeters * scale, 22, (wall.id === 'A' || wall.id === 'C' ? rectW : rectH) * 0.45);
        const half = lenPx / 2;

        if (wall.id === 'A' || wall.id === 'C') {
          const wy = wall.id === 'A' ? y0 : y1;
          const cx = x0 + rectW * ratio;
          const sx = cx - half;
          if (op.type === 'window') {
            return `<rect x="${sx}" y="${wy - 4}" width="${lenPx}" height="8" fill="${bg}" stroke="${windowColor}" stroke-width="2" />
                    <line x1="${sx + 2}" y1="${wy}" x2="${sx + lenPx - 2}" y2="${wy}" stroke="${windowColor}" stroke-width="1.5" />`;
          }
          const swingDir = wall.id === 'A' ? 1 : -1;
          const r = Math.min(lenPx, 28);
          return `<rect x="${sx}" y="${wy - 4}" width="${lenPx}" height="8" fill="${bg}" />
                  <line x1="${sx}" y1="${wy}" x2="${sx}" y2="${wy + swingDir * r}" stroke="${doorColor}" stroke-width="2" />
                  <path d="M ${sx} ${wy + swingDir * r} A ${r} ${r} 0 0 ${swingDir > 0 ? 0 : 1} ${sx + r} ${wy}" fill="none" stroke="${doorColor}" stroke-width="1.2" stroke-dasharray="3 2" />`;
        }

        const wx = wall.id === 'D' ? x0 : x1;
        const cy = y0 + rectH * ratio;
        const sy = cy - half;
        if (op.type === 'window') {
          return `<rect x="${wx - 4}" y="${sy}" width="8" height="${lenPx}" fill="${bg}" stroke="${windowColor}" stroke-width="2" />
                  <line x1="${wx}" y1="${sy + 2}" x2="${wx}" y2="${sy + lenPx - 2}" stroke="${windowColor}" stroke-width="1.5" />`;
        }
        const swingDir = wall.id === 'D' ? 1 : -1;
        const r = Math.min(lenPx, 28);
        return `<rect x="${wx - 4}" y="${sy}" width="8" height="${lenPx}" fill="${bg}" />
                <line x1="${wx}" y1="${sy}" x2="${wx + swingDir * r}" y2="${sy}" stroke="${doorColor}" stroke-width="2" />
                <path d="M ${wx + swingDir * r} ${sy} A ${r} ${r} 0 0 ${swingDir > 0 ? 1 : 0} ${wx} ${sy + r}" fill="none" stroke="${doorColor}" stroke-width="1.2" stroke-dasharray="3 2" />`;
      })
      .join('\n');
  };

  const titleSafe = sanitizeXmlText(plan.roomName);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="${vbW}" height="${vbH}" role="img" aria-label="Planimetria 2D quotata ${titleSafe}">
  <defs>
    <pattern id="edilix-grid-${theme}" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${grid}" stroke-width="0.8" />
    </pattern>
  </defs>
  <rect width="${vbW}" height="${vbH}" rx="12" fill="${bg}" />
  <rect width="${vbW}" height="${vbH}" rx="12" fill="url(#edilix-grid-${theme})" />

  <!-- Top Header Strip -->
  <text x="20" y="26" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="700" fill="${accent}" letter-spacing="0.08em">PLANIMETRIA 2D · EDILIX CAD</text>
  <text x="${vbW - 20}" y="26" text-anchor="end" font-family="ui-monospace, monospace" font-size="11" fill="${textSub}">H soffitto ${plan.ceilingHeightMeters.toFixed(2)} m · Perimetro ${plan.perimeterMl.toFixed(2)} ml</text>

  <!-- Dimension Extension Lines -->
  <line x1="${x0}" y1="${y0 - 28}" x2="${x1}" y2="${y0 - 28}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x0}" y1="${y0 - 34}" x2="${x0}" y2="${y0 - 8}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x1}" y1="${y0 - 34}" x2="${x1}" y2="${y0 - 8}" stroke="${dimLine}" stroke-width="1" />

  <line x1="${x0}" y1="${y1 + 28}" x2="${x1}" y2="${y1 + 28}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x0}" y1="${y1 + 8}" x2="${x0}" y2="${y1 + 34}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x1}" y1="${y1 + 8}" x2="${x1}" y2="${y1 + 34}" stroke="${dimLine}" stroke-width="1" />

  <line x1="${x1 + 28}" y1="${y0}" x2="${x1 + 28}" y2="${y1}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x1 + 8}" y1="${y0}" x2="${x1 + 34}" y2="${y0}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x1 + 8}" y1="${y1}" x2="${x1 + 34}" y2="${y1}" stroke="${dimLine}" stroke-width="1" />

  <line x1="${x0 - 28}" y1="${y0}" x2="${x0 - 28}" y2="${y1}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x0 - 34}" y1="${y0}" x2="${x0 - 8}" y2="${y0}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x0 - 34}" y1="${y1}" x2="${x0 - 8}" y2="${y1}" stroke="${dimLine}" stroke-width="1" />

  <!-- Room Polygon Fill & Outer Wall Stroke -->
  <rect x="${x0}" y="${y0}" width="${rectW}" height="${rectH}" fill="${roomFill}" stroke="${wallStroke}" stroke-width="4" />

  <!-- Detected Doors & Windows -->
  ${drawWallOpenings(wA)}
  ${drawWallOpenings(wB)}
  ${drawWallOpenings(wC)}
  ${drawWallOpenings(wD)}

  <!-- Center Area Readout -->
  <text x="${vbW / 2}" y="${vbH / 2 - 12}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="600" fill="${textSub}">${titleSafe}</text>
  <text x="${vbW / 2}" y="${vbH / 2 + 12}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" font-weight="800" fill="${textMain}">${plan.areaMq.toFixed(2)} m²</text>
  <text x="${vbW / 2}" y="${vbH / 2 + 31}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10.5" fill="${accent}">Pareti nette: ${plan.wallSurfaceMq.toFixed(1)} m²</text>

  <!-- Wall A..D Dimension Labels -->
  <rect x="${vbW / 2 - 42}" y="${y0 - 40}" width="84" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1" />
  <text x="${vbW / 2}" y="${y0 - 26}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">A · ${wA.lengthMeters.toFixed(2)}m</text>

  <rect x="${vbW / 2 - 42}" y="${y1 + 20}" width="84" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1" />
  <text x="${vbW / 2}" y="${y1 + 34}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">C · ${wC.lengthMeters.toFixed(2)}m</text>

  <rect x="${x1 + 14}" y="${vbH / 2 - 10}" width="82" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1" />
  <text x="${x1 + 55}" y="${vbH / 2 + 4}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">B · ${wB.lengthMeters.toFixed(2)}m</text>

  <rect x="${x0 - 96}" y="${vbH / 2 - 10}" width="82" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1" />
  <text x="${x0 - 55}" y="${vbH / 2 + 4}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">D · ${wD.lengthMeters.toFixed(2)}m</text>

  <!-- Legend -->
  <g transform="translate(20, ${vbH - 22})">
    <line x1="0" y1="0" x2="18" y2="0" stroke="${doorColor}" stroke-width="3" />
    <text x="24" y="4" font-family="system-ui, sans-serif" font-size="10.5" fill="${textSub}">Porta</text>
    <line x1="72" y1="0" x2="90" y2="0" stroke="${windowColor}" stroke-width="3" />
    <text x="96" y="4" font-family="system-ui, sans-serif" font-size="10.5" fill="${textSub}">Finestra</text>
    <text x="${vbW - 40}" y="4" text-anchor="end" font-family="system-ui, sans-serif" font-size="10" fill="${textSub}">Quote stimate modificabili</text>
  </g>
</svg>`;
}
