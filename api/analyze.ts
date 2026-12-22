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
    titolo: { type: 'string' },
    categoria: { type: 'string' },
    materiali: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string' },
          quantita: { type: 'number' },
          unita: { type: 'string' },
          prezzoUnitario: { type: 'number' },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario'],
      },
    },
    oreManodopera: { type: 'number' },
    tariffaOrariaSuggerita: { type: 'number' },
    noteTecniche: { type: 'string' },
    diagnosi: {
      type: 'object',
      properties: {
        causaProbabile: { type: 'string' },
        livelloUrgenza: { type: 'string' },
        sicurezza: { type: 'string' },
        verificheConsigliate: { type: 'array', items: { type: 'string' } },
      },
      required: ['causaProbabile', 'livelloUrgenza', 'sicurezza', 'verificheConsigliate'],
    },
  },
  required: ['titolo', 'categoria', 'materiali', 'oreManodopera', 'tariffaOrariaSuggerita', 'noteTecniche'],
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

    const mode = body.mode === 'diagnostica' ? 'diagnostica' : 'preventivo';
    const categoria = typeof body.categoria === 'string' ? body.categoria : 'Manutenzione';
    const descrizione = typeof body.descrizione === 'string' ? body.descrizione.trim() : '';
    const fornitore =
      typeof body.fornitorePreferito === 'string' && body.fornitorePreferito.trim()
        ? body.fornitorePreferito.trim()
        : 'Leroy Merlin';
    const ricarico = Number.isFinite(Number(body.ricaricoPercentuale))
      ? Number(body.ricaricoPercentuale)
      : 15;
    const tariffa = Number(body.tariffaOraria) > 0 ? Number(body.tariffaOraria) : 45;
    const images = Array.isArray(body.images) ? body.images.slice(0, 3) : [];

    if (!descrizione && images.length === 0) {
      res.status(400).json({ error: 'Inserisci almeno una foto reale o una descrizione tecnica.' });
      return;
    }

    const input: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> = [];
    for (const item of images) {
      if (item && typeof item === 'object' && typeof (item as { dataBase64?: unknown }).dataBase64 === 'string') {
        const img = item as { dataBase64: string; mimeType?: string };
        const cleaned = stripBase64(img.dataBase64, img.mimeType || 'image/jpeg');
        if (cleaned.base64) {
          input.push({ type: 'image', mime_type: cleaned.mimeType, data: cleaned.base64 });
        }
      }
    }

    input.push({
      type: 'text',
      text: [
        `Modalità: ${mode === 'diagnostica' ? 'Dottore dei Guasti' : 'Preventivo Sopralluogo'}.`,
        `Settore: ${categoria}. Fornitore: ${fornitore}.`,
        `Tariffa: €${tariffa}/h (ricarico ${ricarico}% applicato separatamente: restituisci prezzi netti).`,
        descrizione ? `Indicazioni:\n${descrizione}` : 'Descrivi solo ciò che è visibile nelle immagini.',
      ].join('\n\n'),
    });

    const systemInstruction = `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX con 30 anni di esperienza (normative UNI/CEI 64-8).
Analizza solo ciò che è realmente visibile nelle foto o scritto dall'utente. Non inventare danni o componenti non presenti. Segnala misure/diametri mancanti in "noteTecniche" (e "verificheConsigliate" se diagnostica). Inserisci in "materiali" solo prodotti reali ricercabili su ${fornitore} con prezzi netti medi italiani in Euro (IVA esclusa). Rispondi in italiano rispettando lo schema JSON.`;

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

    res.status(200).json(JSON.parse(rawText));
  } catch (error) {
    const errObj = error as { status?: number; message?: string };
    const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
    res.status(status).json({ error: errObj?.message || 'Errore interno analisi Gemini.' });
  }
}
