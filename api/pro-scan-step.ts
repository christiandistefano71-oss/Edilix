import { GoogleGenAI } from '@google/genai';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (payload: unknown) => void;
}

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

function resolveKey(): string {
  for (const val of [process.env.GEMINI_API_KEY, process.env.VITE_GEMINI_API_KEY]) {
    const t = (val || '').trim();
    if (t && t !== 'MY_GEMINI_API_KEY' && t !== 'your_api_key_here') return t;
  }
  return '';
}

function stripBase64(raw: string, fallbackMime = 'image/jpeg') {
  const t = (raw || '').trim();
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(t);
  if (m) return { mimeType: m[1].toLowerCase(), base64: m[2].replace(/\s+/g, '') };
  return {
    mimeType: fallbackMime.startsWith('image/') ? fallbackMime : 'image/jpeg',
    base64: t.replace(/\s+/g, ''),
  };
}

function stripAudioBase64(raw: string, fallbackMime = 'audio/mp4') {
  const t = (raw || '').trim();
  const norm = (m: string) => {
    const base = m.split(';')[0].trim().toLowerCase();
    if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'video/mp4') return 'audio/mp4';
    if (base === 'video/webm') return 'audio/webm';
    return base.startsWith('audio/') ? base : 'audio/mp4';
  };
  const m = /^data:([a-zA-Z0-9.+/-]+)(?:;[^,]*)?;base64,(.+)$/s.exec(t);
  if (m) return { mimeType: norm(m[1]), base64: m[2].replace(/\s+/g, '') };
  return { mimeType: norm(fallbackMime), base64: t.replace(/\s+/g, '') };
}

const SCHEMA = {
  type: 'object',
  properties: {
    visibilityStatus: { type: 'string' },
    detectedElement: { type: 'string' },
    transcribedUserText: { type: 'string' },
    spokenReply: { type: 'string' },
    arBox: {
      type: 'object',
      properties: {
        label: { type: 'string' },
        xPct: { type: 'number' },
        yPct: { type: 'number' },
        widthPct: { type: 'number' },
        heightPct: { type: 'number' },
      },
      required: ['label', 'xPct', 'yPct', 'widthPct', 'heightPct'],
    },
    followUpQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
        },
        required: ['question', 'options'],
      },
    },
    readyToQuote: { type: 'boolean' },
    detected_items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          category: { type: 'string' },
          box_2d: { type: 'array', items: { type: 'number' } },
          confidence: { type: 'number' },
          technical_spec: { type: 'string' },
        },
        required: ['id', 'label', 'category', 'box_2d', 'confidence', 'technical_spec'],
      },
    },
    is_mirror_reflection: { type: 'boolean' },
    assistant_feedback: { type: 'string' },
    spatialDetections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          label: { type: 'string' },
          xPct: { type: 'number' },
          yPct: { type: 'number' },
          isMirrorReflection: { type: 'boolean' },
        },
        required: ['type', 'label', 'xPct', 'yPct'],
      },
    },
    addedItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string' },
          quantita: { type: 'number' },
          unita: { type: 'string' },
          prezzoUnitario: { type: 'number' },
          oreManodopera: { type: 'number' },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario', 'oreManodopera'],
      },
    },
  },
  required: ['visibilityStatus', 'detectedElement', 'spokenReply', 'followUpQuestions', 'readyToQuote', 'addedItems'],
};

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo non consentito. Usa POST.' });
    return;
  }

  try {
    const apiKey = resolveKey();
    if (!apiKey) {
      res.status(500).json({
        error: 'GEMINI_API_KEY non configurata su Vercel. Imposta GEMINI_API_KEY o VITE_GEMINI_API_KEY nelle Environment Variables.',
      });
      return;
    }

    const body =
      typeof req.body === 'string'
        ? (JSON.parse(req.body) as Record<string, unknown>)
        : ((req.body ?? {}) as Record<string, unknown>);

    const scanMode =
      body.mode === 'spatial_probe'
        ? 'spatial_probe'
        : body.mode === 'inspect_tap'
          ? 'inspect_tap'
          : 'voice_step';
    const currentRoomName =
      typeof body.currentRoomName === 'string' && body.currentRoomName.trim()
        ? body.currentRoomName.trim()
        : 'Stanza';
    const knownObjectsSummary =
      typeof body.knownObjectsSummary === 'string' ? body.knownObjectsSummary.trim() : '';
    const tapPointObj = body.tapPoint as { xPct?: unknown; yPct?: unknown } | undefined;
    const tapPoint =
      tapPointObj && Number.isFinite(Number(tapPointObj.xPct)) && Number.isFinite(Number(tapPointObj.yPct))
        ? {
            xPct: Math.max(0, Math.min(100, Number(tapPointObj.xPct))),
            yPct: Math.max(0, Math.min(100, Number(tapPointObj.yPct))),
          }
        : null;
    const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
    const categoria = typeof body.categoria === 'string' ? body.categoria : 'Manutenzione';
    const fornitore =
      typeof body.fornitorePreferito === 'string' && body.fornitorePreferito.trim()
        ? body.fornitorePreferito.trim()
        : 'Leroy Merlin';
    const tariffa = Number(body.tariffaOraria) > 0 ? Number(body.tariffaOraria) : 45;
    const existingItemNames = Array.isArray(body.existingItemNames) ? body.existingItemNames : [];
    const conversationHistory = Array.isArray(body.conversationHistory)
      ? body.conversationHistory.slice(-6)
      : [];
    const cleanedImg = stripBase64(
      typeof body.imageBase64 === 'string' ? body.imageBase64 : '',
      typeof body.imageMimeType === 'string' ? body.imageMimeType : 'image/jpeg',
    );
    const cleanedAudio = stripAudioBase64(
      typeof body.audioBase64 === 'string' ? body.audioBase64 : '',
      typeof body.audioMimeType === 'string' ? body.audioMimeType : 'audio/mp4',
    );

    if (!transcript && !cleanedImg.base64 && !cleanedAudio.base64) {
      res.status(400).json({ error: 'Fornisci un fotogramma, un vocale o una frase.' });
      return;
    }

    const precisionPrompt = `Sei un Direttore Tecnico Edile e Impiantistico senior. Analizza l'immagine con precisione millimetrica. Distingui rigorosamente tra sanitari (Lavabo, WC, Bidet, Piatto doccia, Vasca), corpi scaldanti (Termosifone, Scaldasalviette, Caldaia), impianti elettrici (Scatoletta 503, Scatola derivazione, Quadro elettrico, Punto luce), infissi (Porta, Finestra) e criticità (Umidità, Crepa, Pilastro). NON confondere mai oggetti adiacenti. Restituisci SOLO gli elementi chiaramente visibili con confidence >= 0.82, fornendo per ognuno le coordinate esatte box_2d [ymin, xmin, ymax, xmax] normalizzate da 0 a 1000, category ("elettrico" | "idraulico" | "struttura" | "sanitario"), technical_spec breve per il preventivo, is_mirror_reflection e assistant_feedback (max 12 parole).`;

    const systemInstruction =
      scanMode === 'spatial_probe'
        ? `${precisionPrompt}
Ambiente: "${currentRoomName}". NON inventare oggetti. Lascia spokenReply: "", followUpQuestions: [], addedItems: [].`
        : `${precisionPrompt}

REGOLE IN CHIAMATA (${fornitore}):
1. Usa "visibilityStatus": "dark" SOLO se il fotogramma è completamente nero/buio.
2. Se allegato un audio vocale, trascrivilo in "transcribedUserText".
3. "spokenReply": max 2 frasi autorevoli in italiano.
4. "addedItems": solo prodotti reali (${fornitore}, prezzi netti IVA esclusa).`;

    const input: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'audio'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];
    if (cleanedImg.base64) {
      input.push({ type: 'image', mime_type: cleanedImg.mimeType, data: cleanedImg.base64 });
    }
    if (cleanedAudio.base64 && scanMode !== 'spatial_probe') {
      input.push({ type: 'audio', mime_type: cleanedAudio.mimeType, data: cleanedAudio.base64 });
    }
    input.push({
      type: 'text',
      text:
        scanMode === 'spatial_probe'
          ? [
              `Ambiente: ${currentRoomName}. Settore: ${categoria}.`,
              knownObjectsSummary ? `Già mappati: ${knownObjectsSummary}` : '',
              'Restituisci solo elementi reali visibili in spatialDetections con xPct/yPct e isMirrorReflection.',
            ]
              .filter(Boolean)
              .join('\n')
          : [
              `Modalità: ${scanMode === 'inspect_tap' ? 'ISPEZIONE AL TOCCO HD' : cleanedAudio.base64 ? 'VOCALE + FOTO HD' : 'DOMANDA + FOTO HD'}.`,
              tapPoint ? `Coordinate toccate: X=${Math.round(tapPoint.xPct)}%, Y=${Math.round(tapPoint.yPct)}%.` : '',
              `Settore: ${categoria}. Fornitore: ${fornitore}. Tariffa: €${tariffa}/h.`,
              existingItemNames.length > 0 ? `Voci già in preventivo: ${existingItemNames.join(', ')}` : 'Preventivo live vuoto.',
              conversationHistory.length > 0 ? `Ultime battute:\n- ${conversationHistory.join('\n- ')}` : '',
              cleanedAudio.base64
                ? 'Ascolta il file audio allegato in italiano, trascrivilo fedelmente in "transcribedUserText" e rispondi osservando il fotogramma HD.'
                : transcript
                  ? `L'artigiano ha detto: "${transcript}"`
                  : 'Identifica subito l’oggetto visibile nel fotogramma HD e fai la domanda tecnica più utile.',
            ]
              .filter(Boolean)
              .join('\n'),
    });

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const model = (process.env.GEMINI_MODEL || process.env.VITE_GEMINI_MODEL || DEFAULT_MODEL).trim();
    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input,
      generation_config: { thinking_level: 'minimal', temperature: 0.1 },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: `Risposta vuota da ${model}.` });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (parsed.visibilityStatus === 'dark' || parsed.visibilityStatus === 'covered') {
      parsed.detectedElement = '';
      parsed.detected_items = [];
      parsed.addedItems = [];
      delete parsed.arBox;
      parsed.followUpQuestions = [];
      parsed.readyToQuote = false;
      parsed.spokenReply = "L'inquadratura è completamente buia, illumina meglio la zona.";
    } else if (parsed.is_mirror_reflection === true) {
      parsed.detected_items = [];
      parsed.spatialDetections = [];
    } else if (Array.isArray(parsed.detected_items)) {
      parsed.detected_items = parsed.detected_items.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as { confidence?: unknown; box_2d?: unknown };
        const conf = Number(rec.confidence);
        return Number.isFinite(conf) && conf >= 0.82 && Array.isArray(rec.box_2d) && rec.box_2d.length === 4;
      });
    }

    res.status(200).json(parsed);
  } catch (error) {
    const errObj = error as { status?: number; message?: string };
    const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
    res.status(status).json({ error: errObj?.message || 'Errore interno PRO SCAN LIVE.' });
  }
}
