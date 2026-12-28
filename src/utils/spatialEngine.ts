import type {
  SpatialAnchor,
  SpatialAnchorType,
  SpatialDetectedObject,
} from '../types.ts';
import { normalizeDegrees, shortestAngleDelta } from './scan360.ts';

export interface EdgePoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  strength: number; // normalized 0..1
  orientation: 'v' | 'h' | 'd';
}

export interface EdgeSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strength: number;
  orientation: 'v' | 'h';
}

export interface ExtractedEdgeCloud {
  points: EdgePoint[];
  segments: EdgeSegment[];
}

const VALID_ANCHOR_TYPES: SpatialAnchorType[] = [
  'scatoletta',
  'punto_acqua',
  'porta',
  'finestra',
  'pilastro',
  'termosifone',
  'quadro_elettrico',
  'altro',
];

export function normalizeSpatialAnchorType(raw: string): SpatialAnchorType {
  const lower = (raw || '').trim().toLowerCase();
  if (VALID_ANCHOR_TYPES.includes(lower as SpatialAnchorType)) {
    return lower as SpatialAnchorType;
  }
  if (lower.includes('scatola') || lower.includes('503') || lower.includes('presa') || lower.includes('interruttor')) {
    return 'scatoletta';
  }
  if (lower.includes('quadro') || lower.includes('magnetoterm') || lower.includes('differenzial')) {
    return 'quadro_elettrico';
  }
  if (lower.includes('termosif') || lower.includes('radiator') || lower.includes('calorifer')) return 'termosifone';
  if (lower.includes('pilastr') || lower.includes('colonn') || lower.includes('trave')) return 'pilastro';
  if (lower.includes('porta') || lower.includes('ingresso')) return 'porta';
  if (lower.includes('finestr') || lower.includes('balcon') || lower.includes('infiss')) return 'finestra';
  if (lower.includes('acqua') || lower.includes('scaric') || lower.includes('rubinet') || lower.includes('miscelat') || lower.includes('sifon') || lower.includes('lavab')) {
    return 'punto_acqua';
  }
  return 'altro';
}

/**
 * Lightweight real-time Sobel edge extractor for 60fps mobile LiDAR canvas overlays.
 * Operates on a small downsampled RGBA frame (e.g. 96x128) and produces normalized
 * micro-points plus crisp horizontal/vertical edge segments along walls, doors, and objects.
 */
export function extractSobelEdgeCloud(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  threshold = 46,
  maxPoints = 180,
): ExtractedEdgeCloud {
  if (width < 4 || height < 4 || rgba.length < width * height * 4) {
    return { points: [], segments: [] };
  }

  // Convert to luma buffer
  const luma = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    luma[i] = rgba[idx] * 0.299 + rgba[idx + 1] * 0.587 + rgba[idx + 2] * 0.114;
  }

  const candidates: EdgePoint[] = [];
  const step = width > 100 ? 2 : 1;

  for (let y = 2; y < height - 2; y += step) {
    for (let x = 2; x < width - 2; x += step) {
      const i = y * width + x;
      const gx =
        -luma[i - width - 1] + luma[i - width + 1] +
        -2 * luma[i - 1] + 2 * luma[i + 1] +
        -luma[i + width - 1] + luma[i + width + 1];
      const gy =
        -luma[i - width - 1] - 2 * luma[i - width] - luma[i - width + 1] +
        luma[i + width - 1] + 2 * luma[i + width] + luma[i + width + 1];

      const mag = Math.sqrt(gx * gx + gy * gy);
      if (mag < threshold) continue;

      const absGx = Math.abs(gx);
      const absGy = Math.abs(gy);
      const orientation: 'v' | 'h' | 'd' =
        absGx > absGy * 1.45 ? 'v' : absGy > absGx * 1.45 ? 'h' : 'd';

      candidates.push({
        x: x / width,
        y: y / height,
        strength: Math.min(1, mag / 260),
        orientation,
      });
    }
  }

  // Bucket edge points across a 12x16 spatial grid so LiDAR points trace ALL contours
  // (doors, windows, wall corners, outlets) evenly instead of crowding one bright edge.
  candidates.sort((a, b) => b.strength - a.strength);
  const gridCols = 12;
  const gridRows = 16;
  const maxPerCell = 2;
  const cellCounts = new Uint8Array(gridCols * gridRows);
  const points: EdgePoint[] = [];

  for (let i = 0; i < candidates.length && points.length < maxPoints; i++) {
    const pt = candidates[i];
    const col = Math.min(gridCols - 1, Math.max(0, Math.floor(pt.x * gridCols)));
    const row = Math.min(gridRows - 1, Math.max(0, Math.floor(pt.y * gridRows)));
    const idx = row * gridCols + col;
    if (cellCounts[idx] >= maxPerCell) continue;
    cellCounts[idx]++;
    points.push(pt);
  }

  // Build crisp laser segments from aligned vertical/horizontal edge clusters
  const segments: EdgeSegment[] = [];
  const vBins = new Map<number, EdgePoint[]>();
  const hBins = new Map<number, EdgePoint[]>();

  for (const pt of points) {
    if (pt.orientation === 'v') {
      const col = Math.round(pt.x * 22);
      const arr = vBins.get(col) ?? [];
      arr.push(pt);
      vBins.set(col, arr);
    } else if (pt.orientation === 'h') {
      const row = Math.round(pt.y * 28);
      const arr = hBins.get(row) ?? [];
      arr.push(pt);
      hBins.set(row, arr);
    }
  }

  const pushClusterSegments = (
    bins: Map<number, EdgePoint[]>,
    orientation: 'v' | 'h',
    maxGap: number,
    minLength: number,
  ) => {
    for (const group of bins.values()) {
      if (group.length < 3) continue;
      group.sort((a, b) => (orientation === 'v' ? a.y - b.y : a.x - b.x));
      let runStart = group[0];
      let runEnd = group[0];
      let strengthSum = group[0].strength;
      let count = 1;

      const flush = () => {
        const len =
          orientation === 'v'
            ? Math.abs(runEnd.y - runStart.y)
            : Math.abs(runEnd.x - runStart.x);
        if (count >= 3 && len >= minLength) {
          segments.push({
            x1: runStart.x,
            y1: runStart.y,
            x2: runEnd.x,
            y2: runEnd.y,
            strength: Math.min(1, strengthSum / count),
            orientation,
          });
        }
      };

      for (let k = 1; k < group.length; k++) {
        const cur = group[k];
        const gap =
          orientation === 'v'
            ? Math.abs(cur.y - runEnd.y)
            : Math.abs(cur.x - runEnd.x);
        if (gap <= maxGap) {
          runEnd = cur;
          strengthSum += cur.strength;
          count++;
        } else {
          flush();
          runStart = cur;
          runEnd = cur;
          strengthSum = cur.strength;
          count = 1;
        }
      }
      flush();
    }
  };

  pushClusterSegments(vBins, 'v', 0.11, 0.08);
  pushClusterSegments(hBins, 'h', 0.12, 0.09);

  segments.sort((a, b) => b.strength - a.strength);
  return { points, segments: segments.slice(0, 42) };
}

/**
 * Converts a detected screen position (xPct, yPct) at the current camera heading/pitch
 * into world-locked spherical coordinates (headingDeg, pitchDeg).
 */
export function screenPointToWorldAngles(
  xPct: number,
  yPct: number,
  currentHeadingDeg: number,
  currentPitchDeg: number,
  hfovDeg = 60,
  vfovDeg = 78,
): { headingDeg: number; pitchDeg: number } {
  const dx = (xPct - 50) / 100; // -0.5 .. +0.5
  const dy = (yPct - 50) / 100; // -0.5 .. +0.5
  return {
    headingDeg: normalizeDegrees(currentHeadingDeg + dx * hfovDeg),
    pitchDeg: Math.max(-70, Math.min(70, currentPitchDeg - dy * vfovDeg)),
  };
}

export interface ProjectedAnchor {
  anchor: SpatialAnchor;
  xPct: number;
  yPct: number;
  visible: boolean;
  edgeWeight: number; // 1.0 center, fading gently near FOV border
}

/**
 * Projects a world-locked 3D SpatialAnchor back into viewport screen percentages
 * as the user walks, rotates, or tilts the phone.
 */
export function projectSpatialAnchorToScreen(
  anchor: SpatialAnchor,
  currentHeadingDeg: number,
  currentPitchDeg: number,
  hfovDeg = 60,
  vfovDeg = 78,
): ProjectedAnchor {
  const dYaw = shortestAngleDelta(currentHeadingDeg, anchor.headingDeg);
  const dPitch = anchor.pitchDeg - currentPitchDeg;

  const xPct = 50 + (dYaw / hfovDeg) * 100;
  const yPct = 50 - (dPitch / vfovDeg) * 100;

  const visible = xPct >= 4 && xPct <= 96 && yPct >= 10 && yPct <= 82;
  const distFromCenter = Math.max(Math.abs(dYaw / (hfovDeg / 2)), Math.abs(dPitch / (vfovDeg / 2)));
  const edgeWeight = Math.max(0, Math.min(1, 1 - Math.max(0, distFromCenter - 0.65) / 0.45));

  return {
    anchor,
    xPct: Math.round(xPct * 10) / 10,
    yPct: Math.round(yPct * 10) / 10,
    visible,
    edgeWeight,
  };
}

/**
 * Merges a newly detected AI spatial object into spatial memory:
 * - Rejects mirror/glass reflections (Filtro Anti-Specchio)
 * - Deduplicates repeated sightings within `mergeWindowDeg` angular distance in the same room
 */
export function mergeDetectedSpatialAnchor(
  existing: SpatialAnchor[],
  detection: SpatialDetectedObject,
  roomName: string,
  currentHeadingDeg: number,
  currentPitchDeg: number,
  nowMs = Date.now(),
  mergeWindowDeg = 24,
): SpatialAnchor[] {
  if (!detection || detection.isMirrorReflection) {
    return existing;
  }
  const type = normalizeSpatialAnchorType(detection.type || detection.label);
  const label = (detection.label || '').trim();
  if (!label) return existing;

  const safeX = Number.isFinite(detection.xPct) ? Math.max(5, Math.min(95, detection.xPct)) : 50;
  const safeY = Number.isFinite(detection.yPct) ? Math.max(12, Math.min(82, detection.yPct)) : 50;
  const world = screenPointToWorldAngles(safeX, safeY, currentHeadingDeg, currentPitchDeg);

  const matchIdx = existing.findIndex((item) => {
    if (item.roomName.toLowerCase() !== roomName.toLowerCase()) return false;
    if (item.type !== type) return false;
    const yawDiff = Math.abs(shortestAngleDelta(item.headingDeg, world.headingDeg));
    const pitchDiff = Math.abs(item.pitchDeg - world.pitchDeg);
    return yawDiff <= mergeWindowDeg && pitchDiff <= 22;
  });

  if (matchIdx >= 0) {
    const prev = existing[matchIdx];
    const next = [...existing];
    next[matchIdx] = {
      ...prev,
      // Exponential smoothing keeps floating badge anchored steadily without jitter
      headingDeg: normalizeDegrees(prev.headingDeg + shortestAngleDelta(prev.headingDeg, world.headingDeg) * 0.25),
      pitchDeg: prev.pitchDeg + (world.pitchDeg - prev.pitchDeg) * 0.25,
      lastSeenAt: nowMs,
      hits: prev.hits + 1,
    };
    return next;
  }

  const created: SpatialAnchor = {
    id: `anc-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    label,
    roomName,
    headingDeg: world.headingDeg,
    pitchDeg: world.pitchDeg,
    firstSeenAt: nowMs,
    lastSeenAt: nowMs,
    hits: 1,
  };
  return [...existing, created];
}

export interface SpatialMemoryCounts {
  scatolette: number;
  puntiAcqua: number;
  porte: number;
  finestre: number;
  pilastri: number;
  termosifoni: number;
  quadri: number;
  total: number;
}

export function countSpatialMemory(anchors: SpatialAnchor[]): SpatialMemoryCounts {
  const counts: SpatialMemoryCounts = {
    scatolette: 0,
    puntiAcqua: 0,
    porte: 0,
    finestre: 0,
    pilastri: 0,
    termosifoni: 0,
    quadri: 0,
    total: anchors.length,
  };
  for (const a of anchors) {
    switch (a.type) {
      case 'scatoletta':
        counts.scatolette++;
        break;
      case 'punto_acqua':
        counts.puntiAcqua++;
        break;
      case 'porta':
        counts.porte++;
        break;
      case 'finestra':
        counts.finestre++;
        break;
      case 'pilastro':
        counts.pilastri++;
        break;
      case 'termosifone':
        counts.termosifoni++;
        break;
      case 'quadro_elettrico':
        counts.quadri++;
        break;
      default:
        break;
    }
  }
  return counts;
}

export function getSpatialAnchorGlyph(type: SpatialAnchorType): string {
  switch (type) {
    case 'scatoletta':
      return '⚡';
    case 'quadro_elettrico':
      return '🔌';
    case 'punto_acqua':
      return '💧';
    case 'porta':
      return '🚪';
    case 'finestra':
      return '🪟';
    case 'pilastro':
      return '🧱';
    case 'termosifone':
      return '🔥';
    default:
      return '📍';
  }
}

export function formatSpatialMemoryPillText(anchors: SpatialAnchor[]): string {
  const c = countSpatialMemory(anchors);
  const parts: string[] = [];
  if (c.scatolette > 0) parts.push(`⚡ ${c.scatolette} ${c.scatolette === 1 ? 'Scat.' : 'Scat.'}`);
  if (c.quadri > 0) parts.push(`🔌 ${c.quadri} ${c.quadri === 1 ? 'Quadro' : 'Quadri'}`);
  if (c.puntiAcqua > 0) parts.push(`💧 ${c.puntiAcqua} ${c.puntiAcqua === 1 ? 'Acqua' : 'Acqua'}`);
  if (c.porte > 0) parts.push(`🚪 ${c.porte} ${c.porte === 1 ? 'Porta' : 'Porte'}`);
  if (c.finestre > 0) parts.push(`🪟 ${c.finestre} ${c.finestre === 1 ? 'Fin.' : 'Fin.'}`);
  if (c.pilastri > 0) parts.push(`🧱 ${c.pilastri} ${c.pilastri === 1 ? 'Pil.' : 'Pil.'}`);
  if (c.termosifoni > 0) parts.push(`🔥 ${c.termosifoni} ${c.termosifoni === 1 ? 'Termo' : 'Termo'}`);
  return parts.join(' • ');
}

export function formatSpatialMemorySummaryForAI(anchors: SpatialAnchor[]): string {
  if (anchors.length === 0) return '';
  return anchors
    .map(
      (a) =>
        `[${a.roomName}] ${a.type}: "${a.label}" (~${Math.round(a.headingDeg)}°, visto ${a.hits}x)`,
    )
    .join('; ');
}
