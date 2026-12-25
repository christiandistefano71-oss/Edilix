export interface CompassSector {
  index: number;
  angleDeg: number;
  shortLabel: string;
  compassLabel: string;
}

export const SCAN_360_SECTOR_COUNT = 8;
export const SCAN_360_SECTOR_STEP_DEG = 45;
export const SCAN_360_MAX_ANGULAR_VELOCITY_DEG_S = 55;
export const SCAN_360_SPEED_WARNING_TEXT =
  '⚠️ Stai girando troppo veloce: rallenta e torna leggermente indietro sull’angolo precedente per non perdere i dettagli';
export const SCAN_360_SPEED_SPOKEN_WARNING =
  'Stai girando troppo veloce: rallenta e torna leggermente indietro sull’angolo precedente per non perdere i dettagli.';

export const SCAN_360_SECTORS: CompassSector[] = [
  { index: 0, angleDeg: 0, shortLabel: 'N', compassLabel: '0° Nord' },
  { index: 1, angleDeg: 45, shortLabel: 'NE', compassLabel: '45° Nord-Est' },
  { index: 2, angleDeg: 90, shortLabel: 'E', compassLabel: '90° Est' },
  { index: 3, angleDeg: 135, shortLabel: 'SE', compassLabel: '135° Sud-Est' },
  { index: 4, angleDeg: 180, shortLabel: 'S', compassLabel: '180° Sud' },
  { index: 5, angleDeg: 225, shortLabel: 'SO', compassLabel: '225° Sud-Ovest' },
  { index: 6, angleDeg: 270, shortLabel: 'O', compassLabel: '270° Ovest' },
  { index: 7, angleDeg: 315, shortLabel: 'NO', compassLabel: '315° Nord-Ovest' },
];

export function normalizeDegrees(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

/**
 * Shortest signed angular difference from `fromDeg` to `toDeg` in [-180, 180].
 * Properly handles the 359° -> 0° wrap-around.
 */
export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  const diff = normalizeDegrees(toDeg) - normalizeDegrees(fromDeg);
  if (diff > 180) return diff - 360;
  if (diff < -180) return diff + 360;
  return diff;
}

/**
 * Maps any relative heading (0..360°) to its closest 45° sector index (0..7).
 */
export function getSectorIndexForAngle(relativeAngleDeg: number): number {
  const norm = normalizeDegrees(relativeAngleDeg);
  const idx = Math.floor((norm + SCAN_360_SECTOR_STEP_DEG / 2) / SCAN_360_SECTOR_STEP_DEG);
  return idx % SCAN_360_SECTOR_COUNT;
}

export function getCompassLabelForAngle(angleDeg: number): string {
  const idx = getSectorIndexForAngle(angleDeg);
  return SCAN_360_SECTORS[idx]?.compassLabel ?? `${Math.round(normalizeDegrees(angleDeg))}°`;
}

/**
 * Computes angular rotation speed in degrees/second and flags overly fast panning.
 */
export function evaluateRotationSpeed(
  prevAngleDeg: number,
  nextAngleDeg: number,
  elapsedMs: number,
  thresholdDegPerSec = SCAN_360_MAX_ANGULAR_VELOCITY_DEG_S,
): { angularVelocityDegPerSec: number; isTooFast: boolean } {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return { angularVelocityDegPerSec: 0, isTooFast: false };
  }
  const absDelta = Math.abs(shortestAngleDelta(prevAngleDeg, nextAngleDeg));
  // Ignore tiny sensor jitter under 1.5°
  if (absDelta < 1.5) {
    return { angularVelocityDegPerSec: 0, isTooFast: false };
  }
  const velocity = (absDelta / elapsedMs) * 1000;
  return {
    angularVelocityDegPerSec: Math.round(velocity * 10) / 10,
    isTooFast: velocity > thresholdDegPerSec,
  };
}

export function getRemainingWallsCount(capturedSectorsCount: number): number {
  const remainingSectors = Math.max(0, SCAN_360_SECTOR_COUNT - capturedSectorsCount);
  if (remainingSectors === 0) return 0;
  return Math.max(1, Math.ceil(remainingSectors / 2));
}

export function getScan360GuidanceText(capturedSectorsCount: number, isTooFast: boolean): string {
  if (isTooFast) return SCAN_360_SPEED_WARNING_TEXT;
  if (capturedSectorsCount >= SCAN_360_SECTOR_COUNT) {
    return 'Giro 360° completato! Planimetria architettonica pronta per l’elaborazione.';
  }
  const remainingWalls = getRemainingWallsCount(capturedSectorsCount);
  if (remainingWalls === 1) {
    return 'Gira lentamente in senso orario... Manca 1 parete';
  }
  return `Gira lentamente in senso orario... Mancano ${remainingWalls} pareti`;
}

export function getScan360CoveragePct(capturedSectorsCount: number): number {
  return Math.min(100, Math.round((Math.max(0, capturedSectorsCount) / SCAN_360_SECTOR_COUNT) * 100));
}

export const ROOM_PRESET_NAMES = [
  'Soggiorno',
  'Cucina',
  'Bagno',
  'Camera',
  'Corridoio',
  'Ingresso',
  'Studio',
  'Ripostiglio',
];

export function getNextSuggestedRoomName(existingRoomNames: string[]): string {
  const used = new Set(existingRoomNames.map((n) => n.trim().toLowerCase()));
  const next = ROOM_PRESET_NAMES.find((name) => !used.has(name.toLowerCase()));
  if (next) return next;
  return `Stanza ${existingRoomNames.length + 1}`;
}

export function getSpatialScanGuidanceText(
  roomName: string,
  capturedCount: number,
  totalRooms: number,
  isTooFast: boolean,
): string {
  if (isTooFast) return SCAN_360_SPEED_WARNING_TEXT;
  if (capturedCount === 0) {
    return `Inquadra con calma ${roomName} e ruota lungo le pareti. Premi "Aggiungi Stanza" per cambiare ambiente.`;
  }
  return `${roomName}: ${capturedCount} ${capturedCount === 1 ? 'fotogramma' : 'fotogrammi'} in memoria (${totalRooms} ${totalRooms === 1 ? 'stanza' : 'stanze'}). Anti-specchio e unione passaggi attivi.`;
}

export interface SpatialFeatureObservation {
  type: string;
  label?: string;
  wallId?: string;
  angleDeg?: number;
  isMirrorReflection?: boolean;
}

/**
 * Deterministic spatial pass-through & anti-mirror deduplication helper.
 * Drops mirror reflections and merges repeated detections of the same wall/opening/MEP
 * element within a 28° angular window so revisiting an area never duplicates it.
 */
export function deduplicateSpatialFeatures<T extends SpatialFeatureObservation>(
  observations: T[],
  mergeWindowDeg = 28,
): T[] {
  const kept: T[] = [];
  for (const obs of observations) {
    if (obs.isMirrorReflection) continue;
    const normType = (obs.type || '').trim().toLowerCase();
    const normLabel = (obs.label || '').trim().toLowerCase();
    const isDuplicate = kept.some((existing) => {
      if ((existing.type || '').trim().toLowerCase() !== normType) return false;
      if (obs.wallId && existing.wallId && obs.wallId !== existing.wallId) return false;
      if (normLabel && existing.label && existing.label.trim().toLowerCase() !== normLabel) {
        return false;
      }
      if (typeof obs.angleDeg === 'number' && typeof existing.angleDeg === 'number') {
        return Math.abs(shortestAngleDelta(existing.angleDeg, obs.angleDeg)) <= mergeWindowDeg;
      }
      return Boolean(obs.wallId && existing.wallId && obs.wallId === existing.wallId);
    });
    if (!isDuplicate) {
      kept.push(obs);
    }
  }
  return kept;
}

export function getEstimatedWallPreviewLabel(wallNumber: number, capturedSectorsCount: number): string {
  const defaults = ['~3.80m', '~3.40m', '~3.80m', '~3.40m'];
  const idx = Math.max(0, Math.min(defaults.length - 1, wallNumber - 1));
  if (capturedSectorsCount >= wallNumber * 2) {
    return `Parete ${wallNumber}: ${defaults[idx]}`;
  }
  return `Parete ${wallNumber}: acquisizione...`;
}

/**
 * Requests iOS Safari DeviceOrientationEvent permission cleanly inside a direct user tap.
 * Returns 'granted' | 'denied' | 'unsupported'.
 */
export async function requestDeviceOrientationPermission(): Promise<
  'granted' | 'denied' | 'unsupported'
> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return 'unsupported';
  }
  const DOE = window.DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (typeof DOE.requestPermission === 'function') {
    try {
      const result = await DOE.requestPermission();
      return result === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  return 'granted';
}
