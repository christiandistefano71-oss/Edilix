import type { MaterialItem } from '../types';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const LIVE_FRAME_MAX_WIDTH = 1280;
export const LIVE_FRAME_JPEG_QUALITY = 0.88;
export const CAMERA_TO_MIC_DELAY_MS = 300;
export const SPEECH_RESUME_DELAY_MS = 200;
export const PRO_SCAN_GREETING_IT =
  'Connesso. Inquadra pure il lavoro e dimmi cosa dobbiamo fare.';

export interface CleanedImageData {
  base64: string;
  mimeType: string;
}

/**
 * Computes resized dimensions preserving aspect ratio so the width/longest side
 * never exceeds maxWidth (default 800px) for fast (<1.5s) Gemini responses.
 */
export function computeCompressedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxWidth = LIVE_FRAME_MAX_WIDTH,
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(naturalWidth || 1));
  const safeH = Math.max(1, Math.round(naturalHeight || 1));
  const safeMax = Math.max(64, Math.round(maxWidth));
  if (safeW <= safeMax && safeH <= safeMax) {
    return { width: safeW, height: safeH };
  }
  const scale = safeMax / Math.max(safeW, safeH);
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Picks the most natural Italian SpeechSynthesis voice available on the device,
 * strongly preferring Apple iOS Enhanced / Premium / Alice / Luca / Federica voices
 * (and natural/Google voices) over robotic base/compact voices.
 */
export function pickBestItalianVoice<T extends { lang: string; name: string }>(
  voices: readonly T[],
): T | null {
  if (!voices || voices.length === 0) return null;
  const italianVoices = voices.filter((v) =>
    (v.lang || '').toLowerCase().replace('_', '-').startsWith('it'),
  );
  if (italianVoices.length === 0) return null;

  const scoreVoice = (voice: T): number => {
    const n = (voice.name || '').toLowerCase();
    const l = (voice.lang || '').toLowerCase().replace('_', '-');
    let score = 0;
    if (l === 'it-it') score += 20;
    if (n.includes('premium')) score += 36;
    if (
      n.includes('enhanced') ||
      n.includes('migliorat') ||
      n.includes('natural') ||
      n.includes('neural') ||
      n.includes('siri')
    ) {
      score += 28;
    }
    if (
      n.includes('alice') ||
      n.includes('luca') ||
      n.includes('federica') ||
      n.includes('paola') ||
      n.includes('emma') ||
      n.includes('elsa')
    ) {
      score += 18;
    }
    if (n.includes('google')) score += 15;
    if (
      n.includes('compact') ||
      n.includes('novelty') ||
      n.includes('eloquence') ||
      n.includes('espeak') ||
      n.includes('robot')
    ) {
      score -= 25;
    }
    return score;
  };

  return [...italianVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] ?? null;
}

/**
 * Strips any `data:image/...;base64,` prefix and whitespace so Gemini receives
 * strictly clean base64 image data paired with an accurate IANA MIME type.
 */
export function stripDataUrlPrefix(raw: string, fallbackMime = 'image/jpeg'): CleanedImageData {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { base64: '', mimeType: fallbackMime };
  }
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(trimmed);
  if (match) {
    return {
      mimeType: match[1].toLowerCase(),
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  const cleanMime = fallbackMime.startsWith('image/') ? fallbackMime : 'image/jpeg';
  return {
    mimeType: cleanMime,
    base64: trimmed.replace(/\s+/g, ''),
  };
}

/**
 * Resolves the Gemini API key on server environments (AI Studio, Node/Express,
 * and Vercel Serverless Functions), checking GEMINI_API_KEY and VITE_GEMINI_API_KEY.
 * Rejects empty strings and template placeholders.
 */
export function resolveServerGeminiApiKey(env: Record<string, string | undefined>): string {
  const candidates = [env.GEMINI_API_KEY, env.VITE_GEMINI_API_KEY];
  for (const candidate of candidates) {
    const trimmed = (candidate || '').trim();
    if (!trimmed) continue;
    if (trimmed === 'MY_GEMINI_API_KEY' || trimmed === 'your_api_key_here') continue;
    return trimmed;
  }
  return '';
}

/**
 * Builds a transparent, actionable Italian error message that always preserves
 * the HTTP status and real upstream cause without masking failures.
 */
export function formatGeminiApiError(status: number, rawMessage: string): string {
  const detail = (rawMessage || '').trim() || 'Errore sconosciuto dal server API Gemini.';
  const upper = detail.toUpperCase();
  if (status === 401 || status === 403 || upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID')) {
    return `Errore API Gemini (${status || 403}): chiave API non valida o priva di permessi. Verifica la chiave API configurata. Dettaglio: ${detail}`;
  }
  if (status === 429 || upper.includes('RESOURCE_EXHAUSTED')) {
    return `Errore API Gemini (429): quota richieste esaurita. Riprova tra poco o verifica la fatturazione della chiave API. Dettaglio: ${detail}`;
  }
  if (status === 404 || upper.includes('NOT_FOUND')) {
    return `Errore API Gemini (404): modello "${GEMINI_MODEL}" non disponibile per questa chiave/endpoint. Dettaglio: ${detail}`;
  }
  if (status >= 500) {
    return `Errore Server API Gemini (${status}): ${detail}`;
  }
  return `Errore richiesta Gemini (${status || 'Rete'}): ${detail}`;
}

/**
 * Merges real material items returned by Gemini without introducing duplicate rows
 * for the same normalized item name.
 */
export function mergeUniqueMaterialItems(
  existing: MaterialItem[],
  incoming: Array<{
    nome: string;
    quantita: number;
    unita: string;
    prezzoUnitario: number;
  }>,
  idPrefix = 'ps',
): { items: MaterialItem[]; addedCount: number } {
  const seen = new Set(existing.map((i) => i.nome.trim().toLowerCase()));
  const appended: MaterialItem[] = [];
  const stamp = Date.now();

  incoming.forEach((raw, idx) => {
    const cleanName = (raw.nome || '').trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    appended.push({
      id: `${idPrefix}-${stamp}-${idx}`,
      nome: cleanName,
      quantita: Number(raw.quantita) > 0 ? Number(raw.quantita) : 1,
      unita: (raw.unita || '').trim() || 'pz',
      prezzoUnitario: Number.isFinite(Number(raw.prezzoUnitario)) ? Number(raw.prezzoUnitario) : 0,
    });
  });

  return {
    items: appended.length > 0 ? [...existing, ...appended] : existing,
    addedCount: appended.length,
  };
}
