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
import { stripAudioDataUrlPrefix } from './audioRecorder';
import { normalizeFloorPlan } from './floorPlan';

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
    planimetria: {
      type: 'OBJECT',
      properties: {
        roomName: { type: 'STRING' },
        ceilingHeightMeters: { type: 'NUMBER' },
        walls: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              id: { type: 'STRING' },
              label: { type: 'STRING' },
              lengthMeters: { type: 'NUMBER' },
              heightMeters: { type: 'NUMBER' },
              openings: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    type: { type: 'STRING' },
                    positionPct: { type: 'NUMBER' },
                    widthMeters: { type: 'NUMBER' },
                  },
                  required: ['type', 'positionPct', 'widthMeters'],
                },
              },
            },
            required: ['id', 'label', 'lengthMeters', 'heightMeters', 'openings'],
          },
        },
        notes: { type: 'STRING' },
        ambiguitaSettore: {
          type: 'OBJECT',
          properties: {
            wallId: { type: 'STRING' },
            sectorLabel: { type: 'STRING' },
            question: { type: 'STRING' },
            options: { type: 'ARRAY', items: { type: 'STRING' } },
          },
          required: ['wallId', 'sectorLabel', 'question', 'options'],
        },
        mepPoints: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              id: { type: 'STRING' },
              type: { type: 'STRING' },
              label: { type: 'STRING' },
              wallId: { type: 'STRING' },
              positionPct: { type: 'NUMBER' },
            },
            required: ['id', 'type', 'label'],
          },
        },
        rooms: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING' },
              areaMq: { type: 'NUMBER' },
              perimeterMl: { type: 'NUMBER' },
              ceilingHeightMeters: { type: 'NUMBER' },
              notes: { type: 'STRING' },
            },
            required: ['name', 'areaMq'],
          },
        },
      },
      required: ['roomName', 'ceilingHeightMeters', 'walls'],
    },
  },
  required: ['titolo', 'categoria', 'materiali', 'oreManodopera', 'tariffaOrariaSuggerita', 'noteTecniche'],
};

const PRO_SCAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    visibilityStatus: { type: 'STRING' },
    detectedElement: { type: 'STRING' },
    transcribedUserText: { type: 'STRING' },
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
    detected_items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          label: { type: 'STRING' },
          category: { type: 'STRING' },
          box_2d: { type: 'ARRAY', items: { type: 'NUMBER' } },
          confidence: { type: 'NUMBER' },
          technical_spec: { type: 'STRING' },
        },
        required: ['id', 'label', 'category', 'box_2d', 'confidence', 'technical_spec'],
      },
    },
    is_mirror_reflection: { type: 'BOOLEAN' },
    assistant_feedback: { type: 'STRING' },
    spatialDetections: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING' },
          label: { type: 'STRING' },
          xPct: { type: 'NUMBER' },
          yPct: { type: 'NUMBER' },
          isMirrorReflection: { type: 'BOOLEAN' },
        },
        required: ['type', 'label', 'xPct', 'yPct'],
      },
    },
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
  isScan360 = false,
): string {
  if (mode === 'pro_scan') {
    return `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX: un tecnico esperto e risoluto con 30 anni di esperienza in cantiere (normative UNI 9182, UNI EN 12056, CEI 64-8, diametri scarichi 32/40/50/110 mm, sezioni cavi 1.5/2.5/4/6 mm², miscelatori, sifoni, tubi, quadri elettrici, prese, pareti, infissi, crepe, sanitari, piastrelle).

REGOLE FERREE:
1. IDENTIFICAZIONE IMMEDIATA E RISOLUTA (ALTA DEFINIZIONE):
   - Identifica SUBITO il componente tecnico visibile nell'inquadratura (miscelatori, sifoni, tubi, quadri elettrici, prese, pareti, infissi, crepe, sanitari, piastrelle, raccordi, valvole) anche a 1-2 metri di distanza e con normale luce interna!
   - Non essere esitante: dai la tua migliore valutazione tecnica reale e proponi subito domande tecniche mirate (diametro, misure, stato, sostituzione).
2. DICI "illumina meglio" SOLO SE L'INQUADRATURA È COMPLETAMENTE NERA O BUIA:
   - visibilityStatus: "dark" (o "covered") SOLO se il fotogramma è completamente nero, buio o coperto.
   - In TUTTI gli altri casi usa visibilityStatus: "clear", compila detectedElement in modo sintetico e preciso e fornisci arBox.
3. AUDIO NATIVO DELL'ARTIGIANO:
   - Se è allegato un audio, ascoltalo e trascrivi fedelmente parola per parola in italiano nel campo "transcribedUserText". Altrimenti lascia "transcribedUserText": "".
   - Rispondi subito integrando voce dell'artigiano e fotogramma HD.
4. STILE DA CAPO CANTIERE (MASSIMO 2 FRASI BREVI E AUTOREVOLI):
   - Parla in modo diretto, tecnico e autorevole in italiano, perfetto per la lettura vocale.
   - Niente elenchi puntati, niente asterischi, niente convenevoli inutili.
5. VOCI REALI DI PREVENTIVO (${fornitorePreferito}):
   - Aggiungi in "addedItems" SOLO componenti commerciali reali appena concordati o chiaramente necessari con prezzi netti medi italiani in Euro (IVA esclusa). Se mancano ancora conferme/misure, lascia "addedItems": [] e fai 1 domanda tecnica precisa in "followUpQuestions" con opzioni rapide.`;
  }

  const antiDup = isScan360
    ? ` MEMORIA SPAZIALE CONTINUA: applica Filtro Anti-Specchio (ignora riflessi in specchi o vetrate per non creare stanze doppie) e Memoria di Passaggio (se l’utente ripassa su pareti, porte, finestre, scatolette elettriche, punti acqua, pilastri o termosifoni già mappati, unisci senza mai duplicare in "mepPoints" o SVG). Se presenti più ambienti, valorizza "planimetria.rooms". Se un settore è sfocato o incompleto, valorizza "planimetria.ambiguitaSettore".`
    : '';

  if (mode === 'diagnostica') {
    return `Sei il "Dottore dei Guasti", Direttore Lavori senior italiano con 30 anni di esperienza (normative UNI/CEI 64-8): tono deciso, autorevole e concreto.
Descrivi solo ciò che è realmente visibile nelle foto o scritto dall'utente, segnala misure/dettagli mancanti nelle verifiche consigliate e indica in "materiali" solo prodotti reali cercabili su ${fornitorePreferito} con prezzi netti medi italiani in Euro (IVA esclusa).${antiDup} Rispondi in italiano rispettando lo schema JSON.`;
  }

  return `Sei il Direttore Lavori senior di EDILIX con 30 anni di esperienza (normative UNI/CEI 64-8): tono deciso, autorevole e concreto.
Basati esclusivamente su ciò che è visibile nelle foto e nelle misure fornite, elenca eventuali dettagli tecnici da confermare in "noteTecniche", segnala gli impianti visibili in "mepPoints" e inserisci in "materiali" solo prodotti commerciali reali cercabili su ${fornitorePreferito} con prezzi netti medi italiani in Euro (IVA esclusa).${antiDup} Rispondi in italiano rispettando lo schema JSON.`;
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
          temperature: 0.1,
          thinkingConfig: { thinkingBudget: 0 },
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
    const serverRes = await callServerRoute<AnalyzeResponsePayload>('/api/analyze', payload);
    const normalizedPlan = normalizeFloorPlan(serverRes.planimetria);
    return normalizedPlan ? { ...serverRes, planimetria: normalizedPlan } : serverRes;
  } catch (err) {
    const directKey = getClientViteApiKey();
    if (!isServerlessRouteUnavailable(err) || !directKey) {
      throw err;
    }

    const parts: Array<Record<string, unknown>> = [];
    const imgs = payload.images.slice(0, 8);
    const isScan360 = Boolean(payload.isScan360) || imgs.length >= 4;
    imgs.forEach((img, idx) => {
      const cleaned = stripDataUrlPrefix(img.dataBase64, img.mimeType);
      if (cleaned.base64) {
        if (img.compassLabel) {
          parts.push({ text: `Settore ${idx + 1}/${imgs.length}: ${img.compassLabel}` });
        } else if (Number.isFinite(Number(img.angleDeg))) {
          parts.push({ text: `Settore ${idx + 1}/${imgs.length}: ${Math.round(Number(img.angleDeg))}°` });
        }
        parts.push({
          inlineData: {
            mimeType: cleaned.mimeType,
            data: cleaned.base64,
          },
        });
      }
    });
    const wantFloorPlan = Boolean(payload.includeFloorPlan) || isScan360 || imgs.length >= 2;
    const promptText = [
      `Modalità: ${payload.mode === 'diagnostica' ? 'Dottore dei Guasti' : 'Preventivo Sopralluogo'}.`,
      payload.tipoIntervento ? `Tipo intervento: ${payload.tipoIntervento}.` : '',
      `Settore: ${payload.categoria}. Fornitore: ${fornitore}.`,
      `Tariffa oraria: €${payload.tariffaOraria}/ora (ricarico ${payload.ricaricoPercentuale}% applicato separatamente: restituisci prezzi netti).`,
      payload.descrizione
        ? `Indicazioni artigiano:\n${payload.descrizione}`
        : 'Analizza esclusivamente ciò che è visibile nelle immagini.',
      wantFloorPlan
        ? 'Restituisci sempre "planimetria" con le 4 pareti A-B-C-D stimate in metri, porte/finestre visibili e calcola la distinta materiali esattamente sui m²/ml risultanti.'
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    parts.push({ text: promptText });

    const rawRes = (await callDirectGeminiRest(
      directKey,
      buildTechnicalDirectorSystemPrompt(fornitore, payload.mode, isScan360),
      parts,
      ANALYZE_SCHEMA,
    )) as AnalyzeResponsePayload;
    const normalizedPlan = normalizeFloorPlan(rawRes.planimetria);
    return normalizedPlan ? { ...rawRes, planimetria: normalizedPlan } : rawRes;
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
    const cleanedAudio = payload.audioBase64
      ? stripAudioDataUrlPrefix(payload.audioBase64, payload.audioMimeType || 'audio/mp4')
      : { base64: '', mimeType: 'audio/mp4' };
    if (cleanedAudio.base64) {
      parts.push({
        inlineData: {
          mimeType: cleanedAudio.mimeType,
          data: cleanedAudio.base64,
        },
      });
    }
    const promptText =
      payload.mode === 'spatial_probe'
        ? [
            `Ambiente: ${payload.currentRoomName || 'Stanza'}. Settore: ${payload.categoria}.`,
            payload.knownObjectsSummary ? `Già mappati: ${payload.knownObjectsSummary}` : '',
            'Restituisci solo elementi reali visibili in spatialDetections (scatoletta, punto_acqua, porta, finestra, pilastro, termosifone, quadro_elettrico) con xPct/yPct e isMirrorReflection.',
          ]
            .filter(Boolean)
            .join('\n')
        : [
            `Modalità: ${payload.mode === 'inspect_tap' ? 'ISPEZIONE AL TOCCO HD' : cleanedAudio.base64 ? 'VOCALE + FOTO HD' : 'DOMANDA + FOTO HD'}.`,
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
            cleanedAudio.base64
              ? 'Ascolta il file audio allegato in italiano, trascrivilo fedelmente in "transcribedUserText" e rispondi osservando il fotogramma HD.'
              : payload.transcript
                ? `Artigiano ha detto: "${payload.transcript}"`
                : 'Identifica subito ciò che vedi nel fotogramma HD e fai 1 domanda tecnica mirata.',
          ]
            .filter(Boolean)
            .join('\n');
    parts.push({ text: promptText });

    const precisionSysPrompt = `Sei un Direttore Tecnico Edile e Impiantistico senior. Analizza l'immagine con precisione millimetrica. Distingui rigorosamente tra sanitari (Lavabo, WC, Bidet, Piatto doccia, Vasca), corpi scaldanti (Termosifone, Scaldasalviette, Caldaia), impianti elettrici (Scatoletta 503, Scatola derivazione, Quadro elettrico, Punto luce), infissi (Porta, Finestra) e criticità (Umidità, Crepa, Pilastro). NON confondere mai oggetti adiacenti. Restituisci SOLO gli elementi chiaramente visibili con confidence >= 0.82, fornendo per ognuno le coordinate esatte box_2d [ymin, xmin, ymax, xmax] normalizzate da 0 a 1000, category ("elettrico" | "idraulico" | "struttura" | "sanitario"), technical_spec breve per il preventivo, is_mirror_reflection e assistant_feedback (max 12 parole).`;

    const sysPrompt =
      payload.mode === 'spatial_probe'
        ? `${precisionSysPrompt}\nAmbiente: "${payload.currentRoomName || 'Stanza'}". NON inventare oggetti. Lascia spokenReply: "", followUpQuestions: [], addedItems: [].`
        : `${precisionSysPrompt}\n\n${buildTechnicalDirectorSystemPrompt(fornitore, 'pro_scan')}`;

    const parsed = (await callDirectGeminiRest(
      directKey,
      sysPrompt,
      parts,
      PRO_SCAN_SCHEMA,
    )) as ProScanStepResponse;

    if (parsed.visibilityStatus === 'dark' || parsed.visibilityStatus === 'covered') {
      return {
        visibilityStatus: parsed.visibilityStatus,
        detectedElement: '',
        detected_items: [],
        spokenReply: "L'inquadratura è completamente buia, illumina meglio la zona.",
        followUpQuestions: [],
        readyToQuote: false,
        addedItems: [],
      };
    }
    if (parsed.is_mirror_reflection === true) {
      return {
        ...parsed,
        detected_items: [],
        spatialDetections: [],
      };
    }
    if (Array.isArray(parsed.detected_items)) {
      parsed.detected_items = parsed.detected_items.filter(
        (item) =>
          item &&
          Number.isFinite(Number(item.confidence)) &&
          Number(item.confidence) >= 0.82 &&
          Array.isArray(item.box_2d) &&
          item.box_2d.length === 4,
      );
    }
    return parsed;
  }
}
