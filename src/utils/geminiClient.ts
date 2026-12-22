import type {
  AnalyzeRequestPayload,
  AnalyzeResponsePayload,
  ProScanStepRequest,
  ProScanStepResponse,
} from '../types';
import {
  GEMINI_MODEL,
  formatGeminiApiError,
  stripDataUrlPrefix,
} from './geminiPayload';

const ANALYZE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    titolo: { type: 'STRING' },
    categoria: { type: 'STRING' },
    materiali: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nome: { type: 'STRING' },
          quantita: { type: 'NUMBER' },
          unita: { type: 'STRING' },
          prezzoUnitario: { type: 'NUMBER' },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario'],
      },
    },
    oreManodopera: { type: 'NUMBER' },
    tariffaOrariaSuggerita: { type: 'NUMBER' },
    noteTecniche: { type: 'STRING' },
    diagnosi: {
      type: 'OBJECT',
      properties: {
        causaProbabile: { type: 'STRING' },
        livelloUrgenza: { type: 'STRING' },
        sicurezza: { type: 'STRING' },
        verificheConsigliate: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
      },
      required: ['causaProbabile', 'livelloUrgenza', 'sicurezza', 'verificheConsigliate'],
    },
  },
  required: ['titolo', 'categoria', 'materiali', 'oreManodopera', 'tariffaOrariaSuggerita', 'noteTecniche'],
};

const PRO_SCAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    visibilityStatus: { type: 'STRING' },
    detectedElement: { type: 'STRING' },
    spokenReply: { type: 'STRING' },
    arBox: {
      type: 'OBJECT',
      properties: {
        label: { type: 'STRING' },
        xPct: { type: 'NUMBER' },
        yPct: { type: 'NUMBER' },
        widthPct: { type: 'NUMBER' },
        heightPct: { type: 'NUMBER' },
      },
      required: ['label', 'xPct', 'yPct', 'widthPct', 'heightPct'],
    },
    followUpQuestions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          question: { type: 'STRING' },
          options: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['question', 'options'],
      },
    },
    readyToQuote: { type: 'BOOLEAN' },
    addedItems: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nome: { type: 'STRING' },
          quantita: { type: 'NUMBER' },
          unita: { type: 'STRING' },
          prezzoUnitario: { type: 'NUMBER' },
          oreManodopera: { type: 'NUMBER' },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario', 'oreManodopera'],
      },
    },
  },
  required: ['visibilityStatus', 'detectedElement', 'spokenReply', 'followUpQuestions', 'readyToQuote', 'addedItems'],
};

function getClientViteApiKey(): string {
  const raw = (import.meta.env?.VITE_GEMINI_API_KEY as string | undefined) || '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_GEMINI_API_KEY' || trimmed === 'your_api_key_here') {
    return '';
  }
  return trimmed;
}

function getClientViteModel(): string {
  const raw = (import.meta.env?.VITE_GEMINI_MODEL as string | undefined) || '';
  return raw.trim() || GEMINI_MODEL;
}

function buildTechnicalDirectorSystemPrompt(
  fornitorePreferito: string,
  mode: 'pro_scan' | 'preventivo' | 'diagnostica',
): string {
  if (mode === 'pro_scan') {
    return `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX: un maestro di cantiere italiano con 30 anni di esperienza (normative UNI 9182, UNI EN 12056, CEI 64-8, diametri scarichi 32/40/50/110 mm, sezioni cavi 1.5/2.5/4/6 mm², ceramiche, sanitari, rubinetteria, prese, intonaci, cartongesso).
Stai facendo una CHIAMATA VOCALE IN DIRETTA a mani libere con l'artigiano sul cantiere.

REGOLE FERREE:
1. ZERO INVENZIONI: osserva con attenzione SOLO ciò che è realmente inquadrato nel fotogramma del bagno/stanza (es. sanitari, WC a terra/sospeso, piastrelle, rubinetteria, sifone, prese, quadro elettrico, tubi, crepe).
2. SE IL FOTOGRAMMA È BUIO, MOSSO, COPERTO O NON SI DISTINGUE NULLA:
   - visibilityStatus: "dark" | "blurry" | "covered" | "unclear"
   - detectedElement: ""
   - spokenReply: "Non vedo bene l'inquadratura, avvicina la fotocamera o fai luce."
   - addedItems: []
   - followUpQuestions: []
   - readyToQuote: false
   - ometti arBox.
3. STILE DA CHIAMATA VOCALE (MASSIMO 2-3 FRASI BREVI):
   - Parla in modo diretto, pratico e naturale in italiano, come un collega esperto al telefono.
   - Esempio: "Vedo un WC a terra e piastrelle in ceramica blu: vuoi sostituire solo i sanitari o rifare anche gli scarichi sottotraccia?"
   - Niente elenchi puntati, niente asterischi, niente convenevoli inutili.
4. VOCI REALI DI PREVENTIVO (${fornitorePreferito}):
   - Aggiungi in "addedItems" SOLO componenti commerciali reali appena concordati o chiaramente necessari con prezzi netti medi italiani in Euro (IVA esclusa). Se mancano ancora conferme/misure, lascia "addedItems": [] e fai 1 domanda tecnica precisa in "followUpQuestions" con opzioni rapide.`;
  }

  if (mode === 'diagnostica') {
    return `Sei il "Dottore dei Guasti", Direttore Tecnico Edile e Impiantistico italiano con 30 anni di esperienza (normative UNI/CEI 64-8).
Descrivi solo ciò che è realmente visibile nelle foto o scritto dall'artigiano, segnala misure/dettagli mancanti nelle verifiche consigliate e indica in "materiali" solo prodotti reali cercabili su ${fornitorePreferito} con prezzi netti medi italiani in Euro (IVA esclusa). Rispondi in italiano rispettando lo schema JSON.`;
  }

  return `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX con 30 anni di esperienza (normative UNI/CEI 64-8).
Basati esclusivamente su ciò che è visibile nelle foto e nelle misure fornite, elenca eventuali dettagli tecnici da confermare in "noteTecniche" e inserisci in "materiali" solo prodotti commerciali reali cercabili su ${fornitorePreferito} con prezzi netti medi italiani in Euro (IVA esclusa). Rispondi in italiano rispettando lo schema JSON.`;
}

async function callDirectGeminiRest(
  apiKey: string,
  systemInstruction: string,
  parts: Array<Record<string, unknown>>,
  responseSchema: Record<string, unknown>,
): Promise<unknown> {
  const preferredModel = getClientViteModel();
  const attempt = async (modelName: string) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
    });
  };

  let res = await attempt(preferredModel);
  if (res.status === 404 && preferredModel !== GEMINI_MODEL) {
    res = await attempt(GEMINI_MODEL);
  }

  const contentType = res.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const rawMsg =
      typeof body === 'object' && body && 'error' in body
        ? String((body as { error?: { message?: string } }).error?.message || JSON.stringify(body))
        : String(body || res.statusText);
    throw new Error(formatGeminiApiError(res.status, rawMsg));
  }

  const text = (body as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
    ?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) {
    throw new Error('Risposta vuota ricevuta dall’endpoint ufficiale Google Gemini.');
  }
  return JSON.parse(text);
}

class ServerRouteError extends Error {
  status: number;
  rawText: string;
  isHtmlFallback: boolean;

  constructor(status: number, message: string, rawText = '', isHtmlFallback = false) {
    super(message);
    this.name = 'ServerRouteError';
    this.status = status;
    this.rawText = rawText;
    this.isHtmlFallback = isHtmlFallback;
  }
}

function isServerlessRouteUnavailable(err: unknown): boolean {
  if (!(err instanceof ServerRouteError)) return false;
  if (err.status === 404 || err.status === 405 || err.isHtmlFallback) return true;
  if (err.rawText.includes('FUNCTION_INVOCATION_FAILED')) return true;
  if (err.rawText.includes('ERR_MODULE_NOT_FOUND')) return true;
  return false;
}

async function callServerRoute<T>(endpoint: string, payload: unknown): Promise<T> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const rawBody = isJson ? await res.json() : await res.text();
  const rawText = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
  const looksLikeHtml =
    !isJson && (contentType.includes('text/html') || /^\s*<!doctype html/i.test(rawText) || /^\s*<html/i.test(rawText));

  if (!res.ok) {
    const rawMsg =
      typeof rawBody === 'object' && rawBody && 'error' in rawBody
        ? String((rawBody as { error?: unknown }).error)
        : String(rawBody || res.statusText);
    throw new ServerRouteError(res.status, formatGeminiApiError(res.status, rawMsg), rawText, looksLikeHtml);
  }

  if (looksLikeHtml || !isJson || typeof rawBody !== 'object' || rawBody === null) {
    throw new ServerRouteError(
      res.status,
      `Endpoint ${endpoint} non disponibile (risposta non JSON).`,
      rawText,
      looksLikeHtml,
    );
  }

  return rawBody as T;
}

export async function analyzeWithGemini(payload: AnalyzeRequestPayload): Promise<AnalyzeResponsePayload> {
  const fornitore = payload.fornitorePreferito || 'Leroy Merlin';

  try {
    return await callServerRoute<AnalyzeResponsePayload>('/api/analyze', payload);
  } catch (err) {
    const directKey = getClientViteApiKey();
    if (!isServerlessRouteUnavailable(err) || !directKey) {
      throw err;
    }

    const parts: Array<Record<string, unknown>> = [];
    for (const img of payload.images.slice(0, 3)) {
      const cleaned = stripDataUrlPrefix(img.dataBase64, img.mimeType);
      if (cleaned.base64) {
        parts.push({
          inlineData: {
            mimeType: cleaned.mimeType,
            data: cleaned.base64,
          },
        });
      }
    }
    const promptText = [
      `Modalità: ${payload.mode === 'diagnostica' ? 'Dottore dei Guasti' : 'Preventivo Sopralluogo'}.`,
      `Settore: ${payload.categoria}. Fornitore: ${fornitore}.`,
      `Tariffa oraria: €${payload.tariffaOraria}/ora (ricarico ${payload.ricaricoPercentuale}% applicato separatamente: restituisci prezzi netti).`,
      payload.descrizione
        ? `Indicazioni artigiano:\n${payload.descrizione}`
        : 'Analizza esclusivamente ciò che è visibile nelle immagini.',
    ].join('\n\n');
    parts.push({ text: promptText });

    return (await callDirectGeminiRest(
      directKey,
      buildTechnicalDirectorSystemPrompt(fornitore, payload.mode),
      parts,
      ANALYZE_SCHEMA,
    )) as AnalyzeResponsePayload;
  }
}

export async function runProScanStep(payload: ProScanStepRequest): Promise<ProScanStepResponse> {
  const fornitore = payload.fornitorePreferito || 'Leroy Merlin';

  try {
    return await callServerRoute<ProScanStepResponse>('/api/pro-scan-step', payload);
  } catch (err) {
    const directKey = getClientViteApiKey();
    if (!isServerlessRouteUnavailable(err) || !directKey) {
      throw err;
    }

    const parts: Array<Record<string, unknown>> = [];
    if (payload.imageBase64) {
      const cleaned = stripDataUrlPrefix(payload.imageBase64, payload.imageMimeType || 'image/jpeg');
      if (cleaned.base64) {
        parts.push({
          inlineData: {
            mimeType: cleaned.mimeType,
            data: cleaned.base64,
          },
        });
      }
    }
    const promptText = [
      `Modalità: ${payload.mode === 'inspect_tap' ? 'ISPEZIONE AL TOCCO' : 'CHIAMATA VOCALE CONTINUA'}.`,
      payload.tapPoint
        ? `Punto toccato: X=${Math.round(payload.tapPoint.xPct)}%, Y=${Math.round(payload.tapPoint.yPct)}%.`
        : '',
      `Settore: ${payload.categoria}. Fornitore: ${fornitore}. Tariffa: €${payload.tariffaOraria}/h.`,
      payload.existingItemNames && payload.existingItemNames.length > 0
        ? `Voci già in preventivo (non duplicare): ${payload.existingItemNames.join(', ')}`
        : 'Preventivo live vuoto.',
      payload.conversationHistory && payload.conversationHistory.length > 0
        ? `Storico recente:\n- ${payload.conversationHistory.slice(-6).join('\n- ')}`
        : '',
      payload.transcript
        ? `Artigiano ha detto: "${payload.transcript}"`
        : 'Osserva il fotogramma e avvia il dialogo tecnico con 1 domanda mirata (max 2-3 frasi brevi).',
    ]
      .filter(Boolean)
      .join('\n');
    parts.push({ text: promptText });

    const parsed = (await callDirectGeminiRest(
      directKey,
      buildTechnicalDirectorSystemPrompt(fornitore, 'pro_scan'),
      parts,
      PRO_SCAN_SCHEMA,
    )) as ProScanStepResponse;

    if (parsed.visibilityStatus && parsed.visibilityStatus !== 'clear') {
      return {
        visibilityStatus: parsed.visibilityStatus,
        detectedElement: '',
        spokenReply: "Non vedo bene l'inquadratura, avvicina la fotocamera o fai luce.",
        followUpQuestions: [],
        readyToQuote: false,
        addedItems: [],
      };
    }
    return parsed;
  }
}
