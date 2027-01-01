import type { MaterialItem, SpatialAnchorType } from '../types';

export const GEMINI_LIVE_MODEL = 'gemini-live-1';
export const LIVE_WS_PATH = '/api/live';
export const LIVE_VIDEO_SIZE = 768;
export const LIVE_VIDEO_JPEG_QUALITY = 0.80;
export const LIVE_VIDEO_MIN_INTERVAL_MS = 1000;
export const LIVE_VIDEO_PROBE_INTERVAL_MS = 250;
export const LIVE_INPUT_SAMPLE_RATE = 16000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24000;
export const SHARPNESS_MIN_LAPLACIAN_VAR = 22;
export const SHARPNESS_MIN_CONTRAST_STD = 8;
export const SHARPNESS_MIN_LUMINANCE = 10;

export type SharpnessIssue = 'ok' | 'too_dark' | 'flat_or_covered' | 'motion_blur';

export interface SharpnessGateReport {
  isSharp: boolean;
  reason: SharpnessIssue;
  laplacianVariance: number;
  contrastStdDev: number;
  avgLuminance: number;
}

export interface LiveToolQuoteItem {
  elemento: string;
  categoria: string;
  quantita: number;
  unita: string;
  prezzoStimato: number;
  mepType: SpatialAnchorType;
}

export interface LiveClientSetupPayload {
  type: 'setup';
  categoria: string;
  fornitorePreferito: string;
  tariffaOraria: number;
  ricaricoPercentuale: number;
  currentRoomName: string;
  userType?: 'privato' | 'professionista';
  tipoIntervento?: string;
  existingItemNames?: string[];
  knownObjectsSummary?: string;
}

export type LiveServerEvent =
  | { type: 'ready'; model: string }
  | { type: 'audio'; data: string; mimeType: string }
  | { type: 'interrupted' }
  | { type: 'turnComplete' }
  | { type: 'inputTranscript'; text: string }
  | { type: 'outputTranscript'; text: string }
  | {
      type: 'toolCall';
      id: string;
      name: string;
      args: Record<string, unknown>;
      item?: LiveToolQuoteItem;
    }
  | { type: 'error'; message: string; code?: string }
  | { type: 'closed'; code?: number; reason?: string };

/**
 * Evaluates raw RGBA bytes using the variance of a discrete 3x3 Laplacian operator
 * (fast motion-blur / focus detector) plus luminance and contrast checks.
 * Designed to run on a downsampled frame (e.g. 160x160 or 192x192) in < 1ms.
 */
export function evaluateFrameSharpness(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  minLaplacianVar = SHARPNESS_MIN_LAPLACIAN_VAR,
): SharpnessGateReport {
  const safeW = Math.max(0, Math.floor(width));
  const safeH = Math.max(0, Math.floor(height));
  const pixelCount = safeW * safeH;

  if (!rgba || safeW < 4 || safeH < 4 || rgba.length < pixelCount * 4) {
    return {
      isSharp: false,
      reason: 'flat_or_covered',
      laplacianVariance: 0,
      contrastStdDev: 0,
      avgLuminance: 0,
    };
  }

  // Downsample large frames to <= 160px on the longest edge so evaluation stays < 1ms
  const stride = Math.max(1, Math.floor(Math.max(safeW, safeH) / 160));
  const sW = Math.floor(safeW / stride);
  const sH = Math.floor(safeH / stride);
  if (sW < 4 || sH < 4) {
    return {
      isSharp: false,
      reason: 'flat_or_covered',
      laplacianVariance: 0,
      contrastStdDev: 0,
      avgLuminance: 0,
    };
  }

  const total = sW * sH;
  const lum = new Float32Array(total);
  let sumLum = 0;

  for (let sy = 0; sy < sH; sy++) {
    const y = sy * stride;
    for (let sx = 0; sx < sW; sx++) {
      const x = sx * stride;
      const idx = (y * safeW + x) * 4;
      const l =
        0.2126 * (rgba[idx] ?? 0) +
        0.7152 * (rgba[idx + 1] ?? 0) +
        0.0722 * (rgba[idx + 2] ?? 0);
      lum[sy * sW + sx] = l;
      sumLum += l;
    }
  }

  const avgLuminance = sumLum / total;

  let varSum = 0;
  for (let i = 0; i < total; i++) {
    const d = lum[i] - avgLuminance;
    varSum += d * d;
  }
  const contrastStdDev = Math.sqrt(varSum / total);

  // Discrete Laplacian: 4*center - top - bottom - left - right
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < sH - 1; y++) {
    const row = y * sW;
    for (let x = 1; x < sW - 1; x++) {
      const i = row + x;
      const lap = 4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - sW] - lum[i + sW];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount += 1;
    }
  }

  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const laplacianVariance =
    lapCount > 0 ? Math.max(0, lapSqSum / lapCount - lapMean * lapMean) : 0;

  const roundedLum = Math.round(avgLuminance * 10) / 10;
  const roundedContrast = Math.round(contrastStdDev * 10) / 10;
  const roundedLap = Math.round(laplacianVariance * 10) / 10;

  if (avgLuminance < SHARPNESS_MIN_LUMINANCE) {
    return {
      isSharp: false,
      reason: 'too_dark',
      laplacianVariance: roundedLap,
      contrastStdDev: roundedContrast,
      avgLuminance: roundedLum,
    };
  }

  if (contrastStdDev < SHARPNESS_MIN_CONTRAST_STD) {
    return {
      isSharp: false,
      reason: 'flat_or_covered',
      laplacianVariance: roundedLap,
      contrastStdDev: roundedContrast,
      avgLuminance: roundedLum,
    };
  }

  if (laplacianVariance < minLaplacianVar) {
    return {
      isSharp: false,
      reason: 'motion_blur',
      laplacianVariance: roundedLap,
      contrastStdDev: roundedContrast,
      avgLuminance: roundedLum,
    };
  }

  return {
    isSharp: true,
    reason: 'ok',
    laplacianVariance: roundedLap,
    contrastStdDev: roundedContrast,
    avgLuminance: roundedLum,
  };
}

/**
 * Coordinates 1 FPS frame rate limiting with Sharpness Gate hysteresis:
 * - Drops blurry/moving frames silently.
 * - Immediately emits the first sharp frame as soon as the hand stops moving
 *   (provided at least minIntervalMs passed since the last emitted frame).
 */
export class LiveFrameGate {
  private lastSentAt = 0;
  private waitingForSteadySharp = false;
  private readonly minIntervalMs: number;

  constructor(minIntervalMs = LIVE_VIDEO_MIN_INTERVAL_MS) {
    this.minIntervalMs = Math.max(200, minIntervalMs);
  }

  reset(): void {
    this.lastSentAt = 0;
    this.waitingForSteadySharp = false;
  }

  evaluate(
    report: SharpnessGateReport,
    nowMs: number,
  ): { send: boolean; recoveredFromBlur: boolean } {
    if (!report.isSharp) {
      this.waitingForSteadySharp = true;
      return { send: false, recoveredFromBlur: false };
    }

    const elapsed = this.lastSentAt === 0 ? Infinity : nowMs - this.lastSentAt;
    if (elapsed < this.minIntervalMs) {
      return { send: false, recoveredFromBlur: false };
    }

    const recovered = this.waitingForSteadySharp;
    this.waitingForSteadySharp = false;
    this.lastSentAt = nowMs;
    return { send: true, recoveredFromBlur: recovered };
  }
}

/**
 * Computes source crop coordinates for center-fitting a landscape or portrait video
 * into a native square 768x768 frame without distortion or stretching.
 */
export function computeCenterSquareCrop(
  videoWidth: number,
  videoHeight: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const safeW = Math.max(1, Math.round(videoWidth || 1));
  const safeH = Math.max(1, Math.round(videoHeight || 1));
  const side = Math.min(safeW, safeH);
  return {
    sx: Math.round((safeW - side) / 2),
    sy: Math.round((safeH - side) / 2),
    sw: side,
    sh: side,
  };
}

/**
 * Resamples Float32 mono audio samples from native device rate (e.g. 48kHz on iPhone Safari)
 * down to 16kHz mono expected by Gemini Multimodal Live API.
 */
export function downsampleFloat32(
  samples: Float32Array,
  fromSampleRate: number,
  toSampleRate = LIVE_INPUT_SAMPLE_RATE,
): Float32Array {
  if (!samples || samples.length === 0) return new Float32Array(0);
  if (!fromSampleRate || fromSampleRate <= toSampleRate || Math.abs(fromSampleRate - toSampleRate) < 1) {
    return samples;
  }

  const ratio = fromSampleRate / toSampleRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      result[i] = samples[Math.min(samples.length - 1, start)];
    } else {
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += samples[j];
      }
      result[i] = sum / (end - start);
    }
  }

  return result;
}

/**
 * Computes root-mean-square amplitude of a PCM float frame (for local barge-in detection).
 */
export function computeAudioRms(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }
  // Node.js fallback without relying on globals typing
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    out += BASE64_CHARS[(triplet >> 18) & 63];
    out += BASE64_CHARS[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triplet >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[triplet & 63] : '=';
  }
  return out;
}

function base64ToBytes(base64: string): Uint8Array {
  const clean = (base64 || '').replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const len = Math.floor((clean.length * 3) / 4) - pad;
  const bytes = new Uint8Array(Math.max(0, len));
  let ptr = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n1 = BASE64_CHARS.indexOf(clean[i]);
    const n2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const n3 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const n4 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);
    const triplet = (n1 << 18) | (n2 << 12) | (n3 << 6) | n4;
    if (ptr < bytes.length) bytes[ptr++] = (triplet >> 16) & 255;
    if (ptr < bytes.length) bytes[ptr++] = (triplet >> 8) & 255;
    if (ptr < bytes.length) bytes[ptr++] = triplet & 255;
  }
  return bytes;
}

/**
 * Encodes Float32 PCM samples (-1..+1) into little-endian 16-bit signed PCM base64.
 */
export function float32ToPcm16Base64(samples: Float32Array): string {
  const pcm16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    pcm16[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  return bytesToBase64(bytes);
}

/**
 * Decodes little-endian 16-bit signed PCM base64 (from Gemini Live 24kHz stream)
 * into Float32 samples (-1..+1) ready for Web Audio API AudioBuffer playback.
 */
export function pcm16Base64ToFloat32(base64: string): Float32Array {
  const bytes = base64ToBytes(base64);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount === 0) return new Float32Array(0);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

/**
 * Maps tool-call item names and category strings to 2D floor plan MEP anchor types.
 */
export function mapToolCategoryToMepType(
  elemento: string,
  categoria: string,
): SpatialAnchorType {
  const e = (elemento || '').toLowerCase();
  const c = (categoria || '').toLowerCase();

  if (e.includes('quadro') || e.includes('magnetotermic') || e.includes('differenzial')) {
    return 'quadro_elettrico';
  }
  if (
    e.includes('scatoletta') ||
    e.includes('503') ||
    e.includes('presa') ||
    e.includes('interruttore') ||
    e.includes('punto luce') ||
    e.includes('derivazione') ||
    c.includes('elettr')
  ) {
    return 'scatoletta';
  }
  if (
    e.includes('termosifon') ||
    e.includes('radiator') ||
    e.includes('scaldasalviet') ||
    e.includes('caldaia')
  ) {
    return 'termosifone';
  }
  if (
    e.includes('lavabo') ||
    e.includes('miscelator') ||
    e.includes('sifone') ||
    e.includes('wc') ||
    e.includes('bidet') ||
    e.includes('doccia') ||
    e.includes('vasca') ||
    e.includes('tubo') ||
    e.includes('valvola') ||
    c.includes('idraul') ||
    c.includes('sanitar')
  ) {
    return 'punto_acqua';
  }
  if (e.includes('pilastro') || e.includes('trave')) return 'pilastro';
  if (/\bporta\b/.test(e)) return 'porta';
  if (e.includes('finestra') || e.includes('infisso')) return 'finestra';
  return 'altro';
}

/**
 * Validates and normalizes arguments returned by Gemini Live function call:
 * `aggiungi_voce_preventivo(elemento, categoria, quantita, unita, prezzo_stimato)`
 */
export function normalizeQuoteToolArgs(
  rawArgs: Record<string, unknown> | undefined | null,
  fallbackCategory = 'Manutenzione',
): LiveToolQuoteItem | null {
  if (!rawArgs || typeof rawArgs !== 'object') return null;

  const elemento = typeof rawArgs.elemento === 'string' ? rawArgs.elemento.trim() : '';
  if (!elemento) return null;

  const categoria =
    typeof rawArgs.categoria === 'string' && rawArgs.categoria.trim()
      ? rawArgs.categoria.trim()
      : fallbackCategory;

  const parsedQty = Number(rawArgs.quantita);
  const quantita = Number.isFinite(parsedQty) && parsedQty > 0 ? Math.round(parsedQty * 100) / 100 : 1;

  const unita =
    typeof rawArgs.unita === 'string' && rawArgs.unita.trim()
      ? rawArgs.unita.trim().slice(0, 12)
      : 'pz';

  const parsedPrice = Number(rawArgs.prezzo_stimato);
  const prezzoStimato =
    Number.isFinite(parsedPrice) && parsedPrice >= 0 ? Math.round(parsedPrice * 100) / 100 : 0;

  return {
    elemento: elemento.slice(0, 120),
    categoria: categoria.slice(0, 40),
    quantita,
    unita,
    prezzoStimato,
    mepType: mapToolCategoryToMepType(elemento, categoria),
  };
}

/**
 * Converts a normalized LiveToolQuoteItem into a MaterialItem row for the live receipt.
 */
export function toolItemToMaterialItem(item: LiveToolQuoteItem, idSuffix?: string): MaterialItem {
  return {
    id: `live-${Date.now()}-${idSuffix || Math.random().toString(36).slice(2, 6)}`,
    nome: item.elemento,
    quantita: item.quantita,
    unita: item.unita,
    prezzoUnitario: item.prezzoStimato,
  };
}

/**
 * Builds the same-origin WebSocket URL targeting the server-side Gemini Live bridge.
 */
export function buildLiveWsUrl(
  loc: Pick<Location, 'protocol' | 'host'> | { protocol: string; host: string },
  path = LIVE_WS_PATH,
): string {
  const wsProto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${wsProto}//${loc.host}${normalizedPath}`;
}
