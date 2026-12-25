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
    planimetria: {
      type: 'object',
      properties: {
        roomName: { type: 'string' },
        ceilingHeightMeters: { type: 'number' },
        walls: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              lengthMeters: { type: 'number' },
              heightMeters: { type: 'number' },
              openings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    type: { type: 'string' },
                    positionPct: { type: 'number' },
                    widthMeters: { type: 'number' },
                  },
                  required: ['type', 'positionPct', 'widthMeters'],
                },
              },
            },
            required: ['id', 'label', 'lengthMeters', 'heightMeters', 'openings'],
          },
        },
        notes: { type: 'string' },
        ambiguitaSettore: {
          type: 'object',
          properties: {
            wallId: { type: 'string' },
            sectorLabel: { type: 'string' },
            question: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
          },
          required: ['wallId', 'sectorLabel', 'question', 'options'],
        },
        mepPoints: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              type: { type: 'string' },
              label: { type: 'string' },
              wallId: { type: 'string' },
              positionPct: { type: 'number' },
            },
            required: ['id', 'type', 'label'],
          },
        },
        rooms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              areaMq: { type: 'number' },
              perimeterMl: { type: 'number' },
              ceilingHeightMeters: { type: 'number' },
              notes: { type: 'string' },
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
    const images = Array.isArray(body.images) ? body.images.slice(0, 12) : [];
    const isScan360 = Boolean(body.isScan360);
    const includeFloorPlan = Boolean(body.includeFloorPlan) || isScan360 || images.length >= 2;
    const tipoIntervento = typeof body.tipoIntervento === 'string' ? body.tipoIntervento.trim() : '';

    if (!descrizione && images.length === 0) {
      res.status(400).json({ error: 'Inserisci almeno una foto reale o una descrizione tecnica.' });
      return;
    }

    const input: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> = [];
    images.forEach((item, idx) => {
      if (item && typeof item === 'object' && typeof (item as { dataBase64?: unknown }).dataBase64 === 'string') {
        const img = item as {
          dataBase64: string;
          mimeType?: string;
          compassLabel?: string;
          angleDeg?: number;
          roomName?: string;
        };
        const cleaned = stripBase64(img.dataBase64, img.mimeType || 'image/jpeg');
        if (cleaned.base64) {
          const prefix = img.roomName ? `[${img.roomName}] ` : '';
          if (img.compassLabel) {
            input.push({ type: 'text', text: `${prefix}Fotogramma ${idx + 1}/${images.length}: ${img.compassLabel}` });
          } else if (Number.isFinite(Number(img.angleDeg))) {
            input.push({ type: 'text', text: `${prefix}Fotogramma ${idx + 1}/${images.length}: ${Math.round(Number(img.angleDeg))}°` });
          }
          input.push({ type: 'image', mime_type: cleaned.mimeType, data: cleaned.base64 });
        }
      }
    });

    input.push({
      type: 'text',
      text: [
        `Modalità: ${mode === 'diagnostica' ? 'Dottore dei Guasti' : 'Preventivo Sopralluogo'}.`,
        tipoIntervento ? `Intervento: ${tipoIntervento}.` : '',
        `Settore: ${categoria}. Fornitore: ${fornitore}.`,
        `Tariffa: €${tariffa}/h (ricarico ${ricarico}% applicato separatamente: restituisci prezzi netti).`,
        descrizione ? `Indicazioni:\n${descrizione}` : 'Descrivi solo ciò che è visibile nelle immagini.',
        includeFloorPlan
          ? 'Ricostruisci sempre "planimetria" con le 4 pareti A-B-C-D stimate in metri, porte/finestre visibili, "mepPoints" (scatolette, punti acqua, pilastri, termosifoni) e "rooms" se multi-stanza.'
          : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    });

    const antiDup = isScan360 || images.length >= 3
      ? ' MEMORIA SPAZIALE CONTINUA: applica Filtro Anti-Specchio (ignora riflessi in specchi o vetrate per non creare stanze doppie) e Memoria di Passaggio (se l’utente ripassa su pareti, porte, finestre, scatolette, punti acqua, pilastri o termosifoni già mappati, unisci senza mai duplicare). Se un settore è sfocato o incompleto, compila "planimetria.ambiguitaSettore".'
      : '';

    const systemInstruction = `Sei il Direttore Lavori senior di EDILIX con 30 anni di esperienza (normative UNI/CEI 64-8): tono deciso, autorevole e concreto.
Analizza solo ciò che è realmente visibile nelle foto o scritto dall'utente. Non inventare danni o componenti non presenti. Segnala misure/diametri mancanti in "noteTecniche" (e "verificheConsigliate" se diagnostica). Inserisci in "materiali" solo prodotti reali ricercabili su ${fornitore} con prezzi netti medi italiani in Euro (IVA esclusa).${includeFloorPlan ? ' Restituisci sempre il campo "planimetria" con pareti A-B-C-D, porte/finestre, altezza soffitto e impianti visibili in "mepPoints", calcolando le quantità materiali su quei m²/ml.' : ''}${antiDup} Rispondi in italiano rispettando lo schema JSON.`;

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

    res.status(200).json(JSON.parse(rawText));
  } catch (error) {
    const errObj = error as { status?: number; message?: string };
    const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
    res.status(status).json({ error: errObj?.message || 'Errore interno analisi Gemini.' });
  }
}
