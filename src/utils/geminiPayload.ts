import type { MaterialItem } from '../types';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface CleanedImageData {
  base64: string;
  mimeType: string;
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
    return `Errore API Gemini (${status || 403}): chiave API non valida o priva di permessi. Verifica GEMINI_API_KEY su Settings > Secrets (o nelle Environment Variables di Vercel). Dettaglio: ${detail}`;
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
