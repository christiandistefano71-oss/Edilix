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

    const systemInstruction =
      scanMode === 'spatial_probe'
        ? `Sei il motore di visione spaziale silenziosa di EDILIX per la stanza "${currentRoomName}". Restituisci SOLO oggetti tecnici/impiantistici realmente visibili in "spatialDetections" (max 5): scatoletta, punto_acqua, porta, finestra, pilastro, termosifone, quadro_elettrico. Marca isMirrorReflection: true se riflessi in specchi. Lascia spokenReply: "", followUpQuestions: [], addedItems: [].`
        : `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX: un tecnico esperto e risoluto con 30 anni di esperienza (UNI/CEI 64-8, tubi 32/40/50/110 mm, miscelatori, sifoni, quadri elettrici, prese, pareti, infissi, crepe).

REGOLE FERREE:
1. IDENTIFICA SUBITO I COMPONENTI (anche a 1-2 m di distanza e con normale luce interna): usa "visibilityStatus": "clear" in ogni caso in cui si distinguono oggetti, pareti, rubinetti, sifoni, quadri, prese, infissi o crepe.
2. Dì "illumina meglio" ("visibilityStatus": "dark") SOLO SE il fotogramma è completamente nero, buio pesto o coperto. Negli altri casi identifica subito l'oggetto e proponi domande tecniche mirate!
3. Se è allegato un audio vocale, ascoltalo in italiano, trascrivilo fedelmente in "transcribedUserText" e rispondi direttamente alla richiesta.
4. Massimo 2 frasi brevi, dirette e autorevoli in italiano (ideale per speechSynthesis). Zero elenchi o asterischi.
5. Aggiungi in "addedItems" SOLO prodotti reali (${fornitore}, prezzi netti medi italiani IVA esclusa) appena concordati o chiaramente necessari.`;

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
      generation_config: { thinking_level: 'minimal' },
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
      parsed.addedItems = [];
      delete parsed.arBox;
      parsed.followUpQuestions = [];
      parsed.readyToQuote = false;
      parsed.spokenReply = "L'inquadratura è completamente buia, illumina meglio la zona.";
    }

    res.status(200).json(parsed);
  } catch (error) {
    const errObj = error as { status?: number; message?: string };
    const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
    res.status(status).json({ error: errObj?.message || 'Errore interno PRO SCAN LIVE.' });
  }
}
