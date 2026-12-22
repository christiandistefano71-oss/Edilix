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

const SCHEMA = {
  type: 'object',
  properties: {
    visibilityStatus: { type: 'string' },
    detectedElement: { type: 'string' },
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

    const scanMode = body.mode === 'inspect_tap' ? 'inspect_tap' : 'voice_step';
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

    if (!transcript && !cleanedImg.base64) {
      res.status(400).json({ error: 'Fornisci un fotogramma o una frase vocale.' });
      return;
    }

    const systemInstruction = `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX: un maestro di cantiere italiano con 30 anni di esperienza (normative UNI/CEI 64-8, diametri tubi 32/40/50/110 mm, sezioni cavi 1.5/2.5/4/6 mm², sanitari, piastrelle, rubinetteria, prese, intonaci, cartongesso).
Stai conducendo una CHIAMATA VOCALE CONTINUA a mani libere con l'artigiano sul cantiere.

REGOLE FERREE:
1. ZERO INVENZIONI: osserva con attenzione SOLO ciò che è realmente inquadrato nel fotogramma del bagno/stanza (es. sanitari, WC a terra/sospeso, piastrelle, rubinetteria, sifone, prese, tubi).
2. SE BUIO, MOSSO, COPERTO O POCO CHIARO:
   - visibilityStatus: "dark" | "blurry" | "covered" | "unclear"
   - detectedElement: ""
   - spokenReply: "Non vedo bene l'inquadratura, avvicina la fotocamera o fai luce."
   - addedItems: []
   - followUpQuestions: []
   - readyToQuote: false
   - ometti arBox.
3. STILE DA CAPO CANTIERE AL TELEFONO (MASSIMO 2 FRASI BREVI E AUTOREVOLI):
   - Parla in modo diretto, tecnico e autorevole in italiano, perfetto per sintesi vocale.
   - Esempio: "Vedo un sifone in ottone ossidato con perdita sul raccordo. Sostituiamo tutto con un kit PVC da 40 mm?"
   - Zero elenchi puntati, zero asterischi.
4. VOCI REALI (${fornitore}): aggiungi in "addedItems" SOLO prodotti reali appena confermati o chiaramente necessari (prezzi netti medi italiani IVA esclusa). Se mancano misure/scelte, lascia "addedItems": [] e fai 1 domanda tecnica precisa.`;

    const input: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> = [];
    if (cleanedImg.base64) {
      input.push({ type: 'image', mime_type: cleanedImg.mimeType, data: cleanedImg.base64 });
    }
    input.push({
      type: 'text',
      text: [
        `Modalità: ${scanMode === 'inspect_tap' ? 'ISPEZIONE AL TOCCO' : 'CHIAMATA VOCALE CONTINUA'}.`,
        tapPoint ? `Coordinate toccate: X=${Math.round(tapPoint.xPct)}%, Y=${Math.round(tapPoint.yPct)}%.` : '',
        `Settore: ${categoria}. Fornitore: ${fornitore}. Tariffa: €${tariffa}/h.`,
        existingItemNames.length > 0 ? `Voci già in preventivo: ${existingItemNames.join(', ')}` : 'Preventivo live vuoto.',
        conversationHistory.length > 0 ? `Ultime battute:\n- ${conversationHistory.join('\n- ')}` : '',
        transcript
          ? `L'artigiano ha detto: "${transcript}"`
          : 'Descrivi in 2 frasi ciò che vedi realmente nell’inquadratura e fai la domanda tecnica più utile.',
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
    if (parsed.visibilityStatus && parsed.visibilityStatus !== 'clear') {
      parsed.detectedElement = '';
      parsed.addedItems = [];
      delete parsed.arBox;
      parsed.followUpQuestions = [];
      parsed.readyToQuote = false;
      parsed.spokenReply = "Non vedo bene l'inquadratura, avvicina la fotocamera o fai luce.";
    }

    res.status(200).json(parsed);
  } catch (error) {
    const errObj = error as { status?: number; message?: string };
    const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
    res.status(status).json({ error: errObj?.message || 'Errore interno PRO SCAN LIVE.' });
  }
}
