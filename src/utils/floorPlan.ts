import type {
  FloorPlan2D,
  FloorPlanAmbiguity,
  FloorPlanMepPoint,
  FloorPlanOpening,
  FloorPlanRoomSummary,
  FloorPlanWall,
  MaterialItem,
  MepMarkerType,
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
    ambiguitaSettore: plan.ambiguitaSettore,
    mepPoints: plan.mepPoints,
    rooms: plan.rooms,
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

  const rawAmb = obj.ambiguitaSettore;
  let ambiguitaSettore: FloorPlanAmbiguity | undefined;
  if (rawAmb && typeof rawAmb === 'object') {
    const a = rawAmb as Record<string, unknown>;
    const rawWall = String(a.wallId || 'B').toUpperCase();
    const wallId: 'A' | 'B' | 'C' | 'D' =
      rawWall === 'A' || rawWall === 'B' || rawWall === 'C' || rawWall === 'D' ? rawWall : 'B';
    const question = typeof a.question === 'string' ? a.question.trim() : '';
    const options = Array.isArray(a.options)
      ? a.options.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    if (question && options.length >= 2) {
      ambiguitaSettore = {
        wallId,
        sectorLabel: typeof a.sectorLabel === 'string' && a.sectorLabel.trim() ? a.sectorLabel.trim() : `Parete ${wallId}`,
        question,
        options,
        resolved: Boolean(a.resolved),
      };
    }
  }

  const VALID_MEP_TYPES: MepMarkerType[] = [
    'scatoletta',
    'punto_acqua',
    'pilastro',
    'termosifone',
    'quadro_elettrico',
  ];
  const rawMep = Array.isArray(obj.mepPoints) ? obj.mepPoints : [];
  const mepPoints: FloorPlanMepPoint[] = rawMep
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m, idx) => {
      const rawType = String(m.type || '').toLowerCase() as MepMarkerType;
      const type: MepMarkerType = VALID_MEP_TYPES.includes(rawType) ? rawType : 'scatoletta';
      const rawWall = String(m.wallId || '').toUpperCase();
      const wallId: 'A' | 'B' | 'C' | 'D' | undefined =
        rawWall === 'A' || rawWall === 'B' || rawWall === 'C' || rawWall === 'D' ? rawWall : undefined;
      return {
        id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : `mep-${idx + 1}`,
        type,
        label: typeof m.label === 'string' && m.label.trim() ? m.label.trim() : type.replace('_', ' '),
        wallId,
        positionPct:
          Number.isFinite(Number(m.positionPct))
            ? clamp(Number(m.positionPct), 10, 90)
            : 50,
      };
    })
    .slice(0, 24);

  const rawRooms = Array.isArray(obj.rooms) ? obj.rooms : [];
  const rooms: FloorPlanRoomSummary[] = rawRooms
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r) => ({
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'Ambiente',
      areaMq: round2(clamp(Number(r.areaMq) || 0, 0.5, 400)),
      perimeterMl: Number.isFinite(Number(r.perimeterMl)) ? round2(Number(r.perimeterMl)) : undefined,
      ceilingHeightMeters: Number.isFinite(Number(r.ceilingHeightMeters))
        ? round2(clamp(Number(r.ceilingHeightMeters), 1.8, 6.0))
        : undefined,
      notes: typeof r.notes === 'string' && r.notes.trim() ? r.notes.trim() : undefined,
    }))
    .slice(0, 12);

  return computeFloorPlanMetrics({
    roomName: typeof obj.roomName === 'string' && obj.roomName.trim() ? obj.roomName.trim() : 'Ambiente Rilevato',
    walls: parsedWalls,
    areaMq: Number(obj.areaMq) || 0,
    perimeterMl: Number(obj.perimeterMl) || 0,
    wallSurfaceMq: Number(obj.wallSurfaceMq) || 0,
    ceilingHeightMeters: ceilingHeight,
    notes: typeof obj.notes === 'string' ? obj.notes.trim() : undefined,
    ambiguitaSettore,
    mepPoints: mepPoints.length > 0 ? mepPoints : undefined,
    rooms: rooms.length > 0 ? rooms : undefined,
  });
}

/**
 * Applies a one-tap artisan answer to a blurry/ambiguous sector question,
 * updating the wall's openings deterministically and marking the check resolved.
 */
export function applySectorClarification(
  plan: FloorPlan2D,
  wallId: 'A' | 'B' | 'C' | 'D',
  chosenOption: string,
): FloorPlan2D {
  const lower = chosenOption.toLowerCase();
  const isBlind = lower.includes('ciec') || lower.includes('nessun') || lower.includes('pien');
  const isWindow = lower.includes('finestr') || lower.includes('balcon') || lower.includes('luce');
  const isDoor = lower.includes('port');

  const updatedWalls = plan.walls.map((w) => {
    if (w.id !== wallId) return w;
    if (isBlind) {
      return { ...w, openings: [] };
    }
    if (isWindow) {
      const hasWindow = w.openings.some((o) => o.type === 'window');
      if (hasWindow) return w;
      return {
        ...w,
        openings: [...w.openings, { type: 'window' as const, positionPct: 50, widthMeters: 1.2 }],
      };
    }
    if (isDoor) {
      const hasDoor = w.openings.some((o) => o.type === 'door');
      if (hasDoor) return w;
      return {
        ...w,
        openings: [...w.openings, { type: 'door' as const, positionPct: 45, widthMeters: 0.85 }],
      };
    }
    return w;
  });

  return computeFloorPlanMetrics({
    ...plan,
    walls: updatedWalls,
    ambiguitaSettore: plan.ambiguitaSettore
      ? { ...plan.ambiguitaSettore, resolved: true }
      : undefined,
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

export interface FloorPlanSvgOptions {
  watermark?: boolean;
}

/**
 * Generates an architectural CAD-grade 2D SVG floor plan with thick structural walls,
 * real door swing arcs, double-glazed window symbols, dimension extension lines with
 * diagonal CAD ticks, North compass rose, and optional Free-tier preview watermark.
 */
export function renderFloorPlanSvgString(
  rawPlan: FloorPlan2D,
  theme: 'dark' | 'print' = 'dark',
  options: FloorPlanSvgOptions = {},
): string {
  const plan = computeFloorPlanMetrics(rawPlan);
  const wA = plan.walls.find((w) => w.id === 'A')!;
  const wB = plan.walls.find((w) => w.id === 'B')!;
  const wC = plan.walls.find((w) => w.id === 'C')!;
  const wD = plan.walls.find((w) => w.id === 'D')!;

  const avgW = (wA.lengthMeters + wC.lengthMeters) / 2;
  const avgH = (wB.lengthMeters + wD.lengthMeters) / 2;

  const vbW = 580;
  const vbH = 400;
  const maxDrawW = 328;
  const maxDrawH = 208;
  const scale = Math.min(maxDrawW / Math.max(0.5, avgW), maxDrawH / Math.max(0.5, avgH));
  const rectW = Math.max(126, Math.round(avgW * scale));
  const rectH = Math.max(100, Math.round(avgH * scale));
  const x0 = Math.round((vbW - rectW) / 2);
  const y0 = Math.round((vbH - rectH) / 2) + 4;
  const x1 = x0 + rectW;
  const y1 = y0 + rectH;
  const wallT = 10; // Architectural structural wall thickness in SVG units

  const isPrint = theme === 'print';
  const bg = isPrint ? '#ffffff' : '#0a0c10';
  const gridMinor = isPrint ? '#f1f5f9' : '#151922';
  const gridMajor = isPrint ? '#e2e8f0' : '#202633';
  const wallFill = isPrint ? '#27272a' : '#2a2f3d';
  const wallStroke = isPrint ? '#09090b' : '#f59e0b';
  const roomFill = isPrint ? '#fafafa' : '#11151d';
  const dimLine = isPrint ? '#52525b' : '#71717a';
  const textMain = isPrint ? '#09090b' : '#f4f4f5';
  const textSub = isPrint ? '#52525b' : '#a1a1aa';
  const accent = isPrint ? '#b45309' : '#f59e0b';
  const windowColor = isPrint ? '#0369a1' : '#38bdf8';
  const doorColor = isPrint ? '#047857' : '#34d399';
  const badgeBg = isPrint ? '#fffbeb' : '#1f190e';

  const drawWallOpenings = (wall: FloorPlanWall): string => {
    return wall.openings
      .map((op) => {
        const ratio = clamp(op.positionPct, 20, 80) / 100;
        const lenPx = clamp(
          op.widthMeters * scale,
          26,
          (wall.id === 'A' || wall.id === 'C' ? rectW : rectH) * 0.42,
        );
        const half = lenPx / 2;

        if (wall.id === 'A' || wall.id === 'C') {
          const wy = wall.id === 'A' ? y0 - wallT / 2 : y1 + wallT / 2;
          const innerEdge = wall.id === 'A' ? y0 : y1;
          const cx = x0 + rectW * ratio;
          const sx = cx - half;
          if (op.type === 'window') {
            return `<rect x="${sx}" y="${wy - wallT / 2 - 0.5}" width="${lenPx}" height="${wallT + 1}" fill="${bg}" />
                    <line x1="${sx}" y1="${wy - wallT / 2}" x2="${sx}" y2="${wy + wallT / 2}" stroke="${wallStroke}" stroke-width="1.5" />
                    <line x1="${sx + lenPx}" y1="${wy - wallT / 2}" x2="${sx + lenPx}" y2="${wy + wallT / 2}" stroke="${wallStroke}" stroke-width="1.5" />
                    <rect x="${sx + 1}" y="${wy - 2.5}" width="${lenPx - 2}" height="5" fill="${windowColor}" fill-opacity="0.16" stroke="${windowColor}" stroke-width="1.5" />
                    <line x1="${sx + 1}" y1="${wy}" x2="${sx + lenPx - 1}" y2="${wy}" stroke="${windowColor}" stroke-width="1.2" />`;
          }
          const swingDir = wall.id === 'A' ? 1 : -1;
          const r = Math.min(lenPx, 34);
          return `<rect x="${sx}" y="${wy - wallT / 2 - 0.5}" width="${lenPx}" height="${wallT + 1}" fill="${roomFill}" />
                  <line x1="${sx}" y1="${wy - wallT / 2}" x2="${sx}" y2="${wy + wallT / 2}" stroke="${wallStroke}" stroke-width="2" />
                  <line x1="${sx + lenPx}" y1="${wy - wallT / 2}" x2="${sx + lenPx}" y2="${wy + wallT / 2}" stroke="${wallStroke}" stroke-width="2" />
                  <line x1="${sx}" y1="${innerEdge}" x2="${sx}" y2="${innerEdge + swingDir * r}" stroke="${doorColor}" stroke-width="2.4" stroke-linecap="round" />
                  <path d="M ${sx} ${innerEdge + swingDir * r} A ${r} ${r} 0 0 ${swingDir > 0 ? 0 : 1} ${sx + r} ${innerEdge}" fill="${doorColor}" fill-opacity="0.08" stroke="${doorColor}" stroke-width="1.3" stroke-dasharray="3.5 2" />`;
        }

        const wx = wall.id === 'D' ? x0 - wallT / 2 : x1 + wallT / 2;
        const innerEdge = wall.id === 'D' ? x0 : x1;
        const cy = y0 + rectH * ratio;
        const sy = cy - half;
        if (op.type === 'window') {
          return `<rect x="${wx - wallT / 2 - 0.5}" y="${sy}" width="${wallT + 1}" height="${lenPx}" fill="${bg}" />
                  <line x1="${wx - wallT / 2}" y1="${sy}" x2="${wx + wallT / 2}" y2="${sy}" stroke="${wallStroke}" stroke-width="1.5" />
                  <line x1="${wx - wallT / 2}" y1="${sy + lenPx}" x2="${wx + wallT / 2}" y2="${sy + lenPx}" stroke="${wallStroke}" stroke-width="1.5" />
                  <rect x="${wx - 2.5}" y="${sy + 1}" width="5" height="${lenPx - 2}" fill="${windowColor}" fill-opacity="0.16" stroke="${windowColor}" stroke-width="1.5" />
                  <line x1="${wx}" y1="${sy + 1}" x2="${wx}" y2="${sy + lenPx - 1}" stroke="${windowColor}" stroke-width="1.2" />`;
        }
        const swingDir = wall.id === 'D' ? 1 : -1;
        const r = Math.min(lenPx, 34);
        return `<rect x="${wx - wallT / 2 - 0.5}" y="${sy}" width="${wallT + 1}" height="${lenPx}" fill="${roomFill}" />
                <line x1="${wx - wallT / 2}" y1="${sy}" x2="${wx + wallT / 2}" y2="${sy}" stroke="${wallStroke}" stroke-width="2" />
                <line x1="${wx - wallT / 2}" y1="${sy + lenPx}" x2="${wx + wallT / 2}" y2="${sy + lenPx}" stroke="${wallStroke}" stroke-width="2" />
                <line x1="${innerEdge}" y1="${sy}" x2="${innerEdge + swingDir * r}" y2="${sy}" stroke="${doorColor}" stroke-width="2.4" stroke-linecap="round" />
                <path d="M ${innerEdge + swingDir * r} ${sy} A ${r} ${r} 0 0 ${swingDir > 0 ? 1 : 0} ${innerEdge} ${sy + r}" fill="${doorColor}" fill-opacity="0.08" stroke="${doorColor}" stroke-width="1.3" stroke-dasharray="3.5 2" />`;
      })
      .join('\n');
  };

  const titleSafe = sanitizeXmlText(plan.roomName);
  const cadTick = (x: number, y: number) =>
    `<line x1="${x - 3.5}" y1="${y + 3.5}" x2="${x + 3.5}" y2="${y - 3.5}" stroke="${accent}" stroke-width="1.4" />`;

  const mepSvgLayer = (plan.mepPoints ?? [])
    .map((pt) => {
      const ratio = clamp(pt.positionPct ?? 50, 14, 86) / 100;
      let mx = x0 + rectW * ratio;
      let my = y0 + 12;
      if (pt.wallId === 'C') {
        mx = x0 + rectW * ratio;
        my = y1 - 12;
      } else if (pt.wallId === 'B') {
        mx = x1 - 12;
        my = y0 + rectH * ratio;
      } else if (pt.wallId === 'D') {
        mx = x0 + 12;
        my = y0 + rectH * ratio;
      }
      const color =
        pt.type === 'punto_acqua'
          ? '#0ea5e9'
          : pt.type === 'pilastro'
            ? '#71717a'
            : pt.type === 'termosifone'
              ? '#ef4444'
              : '#f59e0b';
      const code =
        pt.type === 'punto_acqua'
          ? 'H2O'
          : pt.type === 'pilastro'
            ? 'PIL'
            : pt.type === 'termosifone'
              ? 'RAD'
              : pt.type === 'quadro_elettrico'
                ? 'QE'
                : 'E';
      if (pt.type === 'pilastro') {
        return `<rect x="${mx - 6}" y="${my - 6}" width="12" height="12" fill="${color}" stroke="${textMain}" stroke-width="1" />`;
      }
      return `<g>
        <circle cx="${mx}" cy="${my}" r="7.5" fill="${bg}" stroke="${color}" stroke-width="1.4" />
        <text x="${mx}" y="${my + 2.5}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="5.5" font-weight="800" fill="${color}">${code}</text>
      </g>`;
    })
    .join('\n');

  const watermarkLayer = options.watermark
    ? `<g opacity="0.16" transform="rotate(-24 ${vbW / 2} ${vbH / 2})">
        <text x="${vbW / 2}" y="${vbH / 2 - 42}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="28" font-weight="800" fill="#18181b" letter-spacing="0.14em">ANTEPRIMA GRATUITA</text>
        <text x="${vbW / 2}" y="${vbH / 2 + 62}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="20" font-weight="700" fill="#b45309" letter-spacing="0.12em">SBLOCCA PDF HD CON EDILIX PRO</text>
      </g>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="${vbW}" height="${vbH}" role="img" aria-label="Planimetria 2D architettonica quotata ${titleSafe}">
  <defs>
    <pattern id="edilix-grid-minor-${theme}" width="16" height="16" patternUnits="userSpaceOnUse">
      <path d="M 16 0 L 0 0 0 16" fill="none" stroke="${gridMinor}" stroke-width="0.6" />
    </pattern>
    <pattern id="edilix-grid-major-${theme}" width="64" height="64" patternUnits="userSpaceOnUse">
      <rect width="64" height="64" fill="url(#edilix-grid-minor-${theme})" />
      <path d="M 64 0 L 0 0 0 64" fill="none" stroke="${gridMajor}" stroke-width="0.9" />
    </pattern>
    <pattern id="edilix-wall-hatch-${theme}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill="${wallFill}" />
      <line x1="0" y1="0" x2="0" y2="6" stroke="${isPrint ? '#52525b' : '#4b5563'}" stroke-width="1" opacity="0.45" />
    </pattern>
  </defs>

  <rect width="${vbW}" height="${vbH}" rx="12" fill="${bg}" />
  <rect width="${vbW}" height="${vbH}" rx="12" fill="url(#edilix-grid-major-${theme})" />

  <!-- Header Technical Title Block -->
  <text x="20" y="25" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="800" fill="${accent}" letter-spacing="0.09em">PLANIMETRIA ARCHITETTONICA 2D · EDILIX CAD</text>
  <text x="${vbW - 60}" y="25" text-anchor="end" font-family="ui-monospace, monospace" font-size="10.5" fill="${textSub}">H ${plan.ceilingHeightMeters.toFixed(2)} m · Perim. ${plan.perimeterMl.toFixed(2)} ml</text>

  <!-- North Compass Rose -->
  <g transform="translate(${vbW - 34}, 24)">
    <circle cx="0" cy="0" r="14" fill="${badgeBg}" stroke="${accent}" stroke-width="1" />
    <polygon points="0,-10 3.2,2 0,0 -3.2,2" fill="${accent}" />
    <polygon points="0,10 2.6,0 0,2 -2.6,0" fill="${dimLine}" opacity="0.55" />
    <text x="0" y="-11.5" text-anchor="middle" font-family="ui-monospace, monospace" font-size="5.5" font-weight="800" fill="${textMain}">N</text>
  </g>

  <!-- Outer Architectural Dimension Lines + Diagonal CAD Ticks -->
  <line x1="${x0 - wallT}" y1="${y0 - 38}" x2="${x1 + wallT}" y2="${y0 - 38}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x0 - wallT}" y1="${y0 - 44}" x2="${x0 - wallT}" y2="${y0 - 16}" stroke="${dimLine}" stroke-width="0.9" />
  <line x1="${x1 + wallT}" y1="${y0 - 44}" x2="${x1 + wallT}" y2="${y0 - 16}" stroke="${dimLine}" stroke-width="0.9" />
  ${cadTick(x0 - wallT, y0 - 38)}${cadTick(x1 + wallT, y0 - 38)}

  <line x1="${x0 - wallT}" y1="${y1 + 38}" x2="${x1 + wallT}" y2="${y1 + 38}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x0 - wallT}" y1="${y1 + 16}" x2="${x0 - wallT}" y2="${y1 + 44}" stroke="${dimLine}" stroke-width="0.9" />
  <line x1="${x1 + wallT}" y1="${y1 + 16}" x2="${x1 + wallT}" y2="${y1 + 44}" stroke="${dimLine}" stroke-width="0.9" />
  ${cadTick(x0 - wallT, y1 + 38)}${cadTick(x1 + wallT, y1 + 38)}

  <line x1="${x1 + 38}" y1="${y0 - wallT}" x2="${x1 + 38}" y2="${y1 + wallT}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x1 + 16}" y1="${y0 - wallT}" x2="${x1 + 44}" y2="${y0 - wallT}" stroke="${dimLine}" stroke-width="0.9" />
  <line x1="${x1 + 16}" y1="${y1 + wallT}" x2="${x1 + 44}" y2="${y1 + wallT}" stroke="${dimLine}" stroke-width="0.9" />
  ${cadTick(x1 + 38, y0 - wallT)}${cadTick(x1 + 38, y1 + wallT)}

  <line x1="${x0 - 38}" y1="${y0 - wallT}" x2="${x0 - 38}" y2="${y1 + wallT}" stroke="${dimLine}" stroke-width="1" />
  <line x1="${x0 - 44}" y1="${y0 - wallT}" x2="${x0 - 16}" y2="${y0 - wallT}" stroke="${dimLine}" stroke-width="0.9" />
  <line x1="${x0 - 44}" y1="${y1 + wallT}" x2="${x0 - 16}" y2="${y1 + wallT}" stroke="${dimLine}" stroke-width="0.9" />
  ${cadTick(x0 - 38, y0 - wallT)}${cadTick(x0 - 38, y1 + wallT)}

  <!-- Thick Structural Outer Walls (Double-Line Architectural Envelope) -->
  <rect x="${x0 - wallT}" y="${y0 - wallT}" width="${rectW + wallT * 2}" height="${rectH + wallT * 2}" fill="url(#edilix-wall-hatch-${theme})" stroke="${wallStroke}" stroke-width="1.8" />
  <!-- Interior Usable Floor Surface -->
  <rect x="${x0}" y="${y0}" width="${rectW}" height="${rectH}" fill="${roomFill}" stroke="${wallStroke}" stroke-width="1.4" />

  <!-- Subtle corner anchor pins -->
  <circle cx="${x0}" cy="${y0}" r="2.2" fill="${accent}" />
  <circle cx="${x1}" cy="${y0}" r="2.2" fill="${accent}" />
  <circle cx="${x1}" cy="${y1}" r="2.2" fill="${accent}" />
  <circle cx="${x0}" cy="${y1}" r="2.2" fill="${accent}" />

  <!-- Architectural Doors (with swing arcs) & Double-Glazed Windows -->
  ${drawWallOpenings(wA)}
  ${drawWallOpenings(wB)}
  ${drawWallOpenings(wC)}
  ${drawWallOpenings(wD)}

  <!-- MEP / Structural Markers (Electrical boxes, Water points, Pillars, Radiators) -->
  ${mepSvgLayer}

  <!-- Center Area Readout -->
  <text x="${vbW / 2}" y="${vbH / 2 - 12}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="12.5" font-weight="600" fill="${textSub}">${titleSafe}</text>
  <text x="${vbW / 2}" y="${vbH / 2 + 14}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="25" font-weight="800" fill="${textMain}">${plan.areaMq.toFixed(2)} m²</text>
  <text x="${vbW / 2}" y="${vbH / 2 + 32}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10.5" fill="${accent}">Calpestabili · Pareti nette ${plan.wallSurfaceMq.toFixed(1)} m²</text>

  <!-- Wall A..D Dimension Badges -->
  <rect x="${vbW / 2 - 44}" y="${y0 - 48}" width="88" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1.1" />
  <text x="${vbW / 2}" y="${y0 - 34}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">A · ${wA.lengthMeters.toFixed(2)}m</text>

  <rect x="${vbW / 2 - 44}" y="${y1 + 28}" width="88" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1.1" />
  <text x="${vbW / 2}" y="${y1 + 42}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">C · ${wC.lengthMeters.toFixed(2)}m</text>

  <rect x="${x1 + 22}" y="${y0 + rectH / 2 - 10}" width="84" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1.1" />
  <text x="${x1 + 64}" y="${y0 + rectH / 2 + 4}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">B · ${wB.lengthMeters.toFixed(2)}m</text>

  <rect x="${x0 - 106}" y="${y0 + rectH / 2 - 10}" width="84" height="20" rx="4" fill="${badgeBg}" stroke="${accent}" stroke-width="1.1" />
  <text x="${x0 - 64}" y="${y0 + rectH / 2 + 4}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="${textMain}">D · ${wD.lengthMeters.toFixed(2)}m</text>

  <!-- Architectural Legend Footer -->
  <g transform="translate(20, ${vbH - 18})">
    <rect x="0" y="-6" width="16" height="8" fill="url(#edilix-wall-hatch-${theme})" stroke="${wallStroke}" stroke-width="1" />
    <text x="21" y="2" font-family="system-ui, sans-serif" font-size="10" fill="${textSub}">Muro</text>
    <line x1="60" y1="-2" x2="76" y2="-2" stroke="${doorColor}" stroke-width="2.5" />
    <text x="81" y="2" font-family="system-ui, sans-serif" font-size="10" fill="${textSub}">Porta (arco)</text>
    <rect x="152" y="-5" width="16" height="6" fill="${windowColor}" fill-opacity="0.2" stroke="${windowColor}" stroke-width="1.4" />
    <text x="173" y="2" font-family="system-ui, sans-serif" font-size="10" fill="${textSub}">Finestra</text>
    <text x="${vbW - 40}" y="2" text-anchor="end" font-family="system-ui, sans-serif" font-size="9.5" fill="${textSub}">Rilievo 360° anti-duplicazione · Quote editabili</text>
  </g>
  ${watermarkLayer}
</svg>`;
}
