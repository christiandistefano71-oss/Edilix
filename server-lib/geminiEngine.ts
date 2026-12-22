import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_MODEL,
  resolveServerGeminiApiKey,
  stripDataUrlPrefix,
} from '../src/utils/geminiPayload';

export class GeminiEngineError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'GeminiEngineError';
    this.status = status;
  }
}

function getActiveGeminiModel(): string {
  const envModel = (process.env.GEMINI_MODEL || '').trim();
  return envModel || GEMINI_MODEL;
}

function createGeminiClient() {
  const apiKey = resolveServerGeminiApiKey(process.env);
  if (!apiKey) {
    throw new GeminiEngineError(
      500,
      'GEMINI_API_KEY non configurata sul server. Imposta GEMINI_API_KEY (oppure VITE_GEMINI_API_KEY) nelle variabili d’ambiente di AI Studio o Vercel.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractHttpStatus(error: unknown): number {
  const errObj = error as { status?: number; statusCode?: number; code?: number };
  if (typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status <= 599) {
    return errObj.status;
  }
  if (typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode <= 599) {
    return errObj.statusCode;
  }
  return 500;
}

export const ANALYSIS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    titolo: {
      type: 'string',
      description: 'Titolo breve e professionale dell’intervento basato solo su quanto realmente visibile o descritto.',
    },
    categoria: {
      type: 'string',
      description: 'Una tra: Idraulica, Elettricità, Muratura, Manutenzione.',
    },
    materiali: {
      type: 'array',
      description: 'Solo i materiali e ricambi REALI necessari per i componenti visibilmente riconosciuti nella foto o dichiarati dall’utente. Lasciare [] se non si vede alcun elemento tecnico chiaro.',
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'Nome specifico commerciale ricercabile sul sito del fornitore.' },
          quantita: { type: 'number', description: 'Quantità stimata.' },
          unita: { type: 'string', description: 'Unità: pz, m, kg, mq, kit, rotolo, L.' },
          prezzoUnitario: {
            type: 'number',
            description: 'Prezzo medio unitario netto di mercato in Italia in Euro (IVA esclusa).',
          },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario'],
      },
    },
    oreManodopera: {
      type: 'number',
      description: 'Ore totali di manodopera stimate per completare l’intervento.',
    },
    tariffaOrariaSuggerita: {
      type: 'number',
      description: 'Tariffa oraria media italiana consigliata in Euro/ora per questo mestiere.',
    },
    noteTecniche: {
      type: 'string',
      description: 'Descrizione di ciò che è realmente visibile nella foto, eventuali domande su misure/diametri mancanti e note operative.',
    },
    diagnosi: {
      type: 'object',
      description: 'Sezione diagnostica obbligatoria in modalità Dottore dei Guasti.',
      properties: {
        causaProbabile: {
          type: 'string',
          description: 'Analisi tecnica della causa osservabile nelle foto e nella descrizione.',
        },
        livelloUrgenza: {
          type: 'string',
          description: 'Uno tra: Bassa, Media, Alta, Critica.',
        },
        sicurezza: {
          type: 'string',
          description: 'Precauzioni immediate di sicurezza.',
        },
        verificheConsigliate: {
          type: 'array',
          items: { type: 'string' },
          description: 'Lista di 2-4 verifiche o misure mancanti da confermare sul posto.',
        },
      },
      required: ['causaProbabile', 'livelloUrgenza', 'sicurezza', 'verificheConsigliate'],
    },
  },
  required: ['titolo', 'categoria', 'materiali', 'oreManodopera', 'tariffaOrariaSuggerita', 'noteTecniche'],
};

export const PRO_SCAN_STEP_SCHEMA = {
  type: 'object',
  properties: {
    visibilityStatus: {
      type: 'string',
      description: 'Valutazione reale della visibilità del fotogramma: "clear", "dark", "blurry", "unclear", "covered".',
    },
    detectedElement: {
      type: 'string',
      description: 'Nome tecnico preciso di ciò che è realmente visibile nella foto. Stringa vuota "" se visibilityStatus != "clear".',
    },
    spokenReply: {
      type: 'string',
      description: 'Risposta vocale breve in italiano (max 30 parole) da leggere con speechSynthesis. Se scura, mossa o poco chiara chiedi chiarimenti tecnici o di avvicinare/illuminare la zona.',
    },
    arBox: {
      type: 'object',
      description: 'Riquadro AR SOLO se visibilityStatus === "clear" e l’elemento è chiaramente localizzato.',
      properties: {
        label: { type: 'string', description: 'Es. "Rilevato: Sifone a bottiglia PVC"' },
        xPct: { type: 'number', description: 'Sinistra % (5-60)' },
        yPct: { type: 'number', description: 'Alto % (10-55)' },
        widthPct: { type: 'number', description: 'Larghezza % (22-70)' },
        heightPct: { type: 'number', description: 'Altezza % (22-65)' },
      },
      required: ['label', 'xPct', 'yPct', 'widthPct', 'heightPct'],
    },
    followUpQuestions: {
      type: 'array',
      description: 'Da 0 a 2 domande tecniche su misure/diametri/materiali mancanti con 2-4 opzioni rapide.',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'Domanda tecnica breve in italiano.' },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: '2-4 risposte rapide cliccabili.',
          },
        },
        required: ['question', 'options'],
      },
    },
    readyToQuote: {
      type: 'boolean',
      description: 'true solo quando tutti i parametri essenziali sono stati chiariti.',
    },
    addedItems: {
      type: 'array',
      description: 'SOLO componenti REALI effettivamente riconosciuti nella foto o richiesti esplicitamente a voce dall’artigiano. [] se visibilityStatus != "clear" o se mancano misure fondamentali.',
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'Nome tecnico commerciale reale.' },
          quantita: { type: 'number', description: 'Quantità stimata.' },
          unita: { type: 'string', description: 'Unità: pz, mq, m, kg, kit, L.' },
          prezzoUnitario: { type: 'number', description: 'Prezzo unitario netto medio italiano in Euro.' },
          oreManodopera: { type: 'number', description: 'Ore di manodopera stimate.' },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario', 'oreManodopera'],
      },
    },
  },
  required: ['visibilityStatus', 'detectedElement', 'spokenReply', 'followUpQuestions', 'readyToQuote', 'addedItems'],
};

export async function runAnalyzeWithGemini(body: Record<string, unknown>) {
  const mode = body.mode === 'diagnostica' ? 'diagnostica' : 'preventivo';
  const categoria = typeof body.categoria === 'string' ? body.categoria : 'Manutenzione';
  const descrizione = typeof body.descrizione === 'string' ? body.descrizione.trim() : '';
  const fornitorePreferito =
    typeof body.fornitorePreferito === 'string' && body.fornitorePreferito.trim()
      ? body.fornitorePreferito.trim()
      : 'Leroy Merlin';
  const ricaricoPercentuale = Number.isFinite(Number(body.ricaricoPercentuale))
    ? Number(body.ricaricoPercentuale)
    : 15;
  const tariffaOraria =
    Number.isFinite(Number(body.tariffaOraria)) && Number(body.tariffaOraria) > 0
      ? Number(body.tariffaOraria)
      : 45;
  const rawImages = Array.isArray(body.images) ? body.images.slice(0, 3) : [];

  if (!descrizione && rawImages.length === 0) {
    throw new GeminiEngineError(
      400,
      'Inserisci almeno una foto reale del lavoro o una descrizione tecnica prima di avviare l’analisi Gemini.',
    );
  }

  const ai = createGeminiClient();

  const systemInstruction =
    mode === 'diagnostica'
      ? `Sei il "Dottore dei Guasti" di EDILIX, perito tecnico italiano (normative UNI 9182 / UNI EN 12056 / CEI 64-8).
REGOLE OBBLIGATORIE:
1. DESCRIVI SOLO CIÒ CHE È VISIBILMENTE PRESENTE NELLE FOTO o esplicitamente scritto dall'utente. NON inventare guasti, componenti o materiali non visibili.
2. Se nella foto mancano misure, diametri o dettagli per una stima sicura, segnalalo chiaramente come domanda tecnica dentro "noteTecniche" e "verificheConsigliate".
3. Inserisci in "materiali" SOLO i componenti reali effettivamente riconosciuti o richiesti, con nomi commerciali cercabili su ${fornitorePreferito} e prezzi netti medi italiani in Euro (IVA esclusa, senza ricarico).
4. Rispondi esclusivamente in italiano rispettando lo schema JSON.`
      : `Sei il "Capo Cantiere Esperto" di EDILIX, perito preventivista italiano (normative UNI / CEI 64-8).
REGOLE OBBLIGATORIE:
1. DESCRIVI SOLO CIÒ CHE È VISIBILMENTE PRESENTE NELLE FOTO o esplicitamente scritto dall'utente. NON inventare componenti o lavori non giustificati dall'immagine/testo.
2. Se mancano misure, diametri o tipologie di supporto, elenca le domande tecniche esatte da chiarire in "noteTecniche".
3. Inserisci in "materiali" SOLO componenti reali ricercabili sul catalogo ${fornitorePreferito}, con prezzi netti medi italiani in Euro (IVA esclusa, senza applicare ricarico).
4. Rispondi esclusivamente in italiano rispettando lo schema JSON.`;

  const promptText = [
    `Modalità: ${mode === 'diagnostica' ? 'Dottore dei Guasti' : 'Preventivo Sopralluogo'}.`,
    `Settore indicato: ${categoria}.`,
    `Fornitore di riferimento: ${fornitorePreferito}.`,
    `Tariffa oraria artigiano: €${tariffaOraria}/ora (ricarico materiali ${ricaricoPercentuale}% applicato separatamente dal software: restituisci prezzi netti).`,
    descrizione
      ? `Descrizione / indicazioni dell'artigiano:\n${descrizione}`
      : 'Nessuna descrizione testuale: analizza esclusivamente ciò che è visibilmente presente nelle immagini allegate.',
    rawImages.length > 0
      ? `Foto reali allegate: ${rawImages.length}.`
      : 'Nessuna foto allegata.',
  ].join('\n\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  for (const img of rawImages) {
    if (img && typeof img === 'object' && typeof (img as { dataBase64?: unknown }).dataBase64 === 'string') {
      const candidate = img as { dataBase64: string; mimeType?: string };
      const cleaned = stripDataUrlPrefix(candidate.dataBase64, candidate.mimeType || 'image/jpeg');
      if (cleaned.base64.length > 0) {
        inputBlocks.push({
          type: 'image',
          mime_type: cleaned.mimeType,
          data: cleaned.base64,
        });
      }
    }
  }

  inputBlocks.push({ type: 'text', text: promptText });

  const activeModel = getActiveGeminiModel();
  try {
    const interaction = await ai.interactions.create({
      model: activeModel,
      system_instruction: systemInstruction,
      input: inputBlocks,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ANALYSIS_RESPONSE_SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new GeminiEngineError(
        502,
        `Il modello ${activeModel} non ha restituito testo JSON valido.`,
      );
    }

    return JSON.parse(rawText);
  } catch (error) {
    if (error instanceof GeminiEngineError) throw error;
    const status = extractHttpStatus(error);
    const message = error instanceof Error ? error.message : String(error);
    throw new GeminiEngineError(status, message);
  }
}

export async function runProScanStepWithGemini(body: Record<string, unknown>) {
  const scanMode = body.mode === 'inspect_tap' ? 'inspect_tap' : 'voice_step';
  const tapPointObj = body.tapPoint as { xPct?: unknown; yPct?: unknown } | undefined;
  const tapPoint =
    tapPointObj &&
    Number.isFinite(Number(tapPointObj.xPct)) &&
    Number.isFinite(Number(tapPointObj.yPct))
      ? {
          xPct: Math.max(0, Math.min(100, Number(tapPointObj.xPct))),
          yPct: Math.max(0, Math.min(100, Number(tapPointObj.yPct))),
        }
      : null;

  const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
  const categoria = typeof body.categoria === 'string' ? body.categoria : 'Manutenzione';
  const fornitorePreferito =
    typeof body.fornitorePreferito === 'string' && body.fornitorePreferito.trim()
      ? body.fornitorePreferito.trim()
      : 'Leroy Merlin';
  const tariffaOraria = Number(body.tariffaOraria) > 0 ? Number(body.tariffaOraria) : 45;
  const existingItemNames = Array.isArray(body.existingItemNames) ? body.existingItemNames : [];
  const conversationHistory = Array.isArray(body.conversationHistory)
    ? body.conversationHistory.slice(-6)
    : [];

  const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
  const rawMime = typeof body.imageMimeType === 'string' ? body.imageMimeType : 'image/jpeg';
  const cleanedImg = stripDataUrlPrefix(rawImage, rawMime);

  if (!transcript && !cleanedImg.base64) {
    throw new GeminiEngineError(
      400,
      'Fornisci un fotogramma video/foto o una frase vocale da inviare a Gemini.',
    );
  }

  const ai = createGeminiClient();

  const systemInstruction = `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX: un maestro di cantiere italiano con 30 anni di esperienza (normative UNI 9182, UNI EN 12056, CEI 64-8, diametri tubi 32/40/50/110 mm, sezioni cavi 1.5/2.5/4/6 mm², sanitari, piastrelle, rubinetteria, prese, intonaci, cartongesso).
Stai conducendo una CHIAMATA VOCALE CONTINUA a mani libere con l'artigiano sul cantiere.

REGOLE FERREE:
1. ZERO INVENZIONI: osserva attentamente SOLO ciò che è realmente inquadrato nel fotogramma del bagno/stanza (es. sanitari, WC a terra/sospeso, piastrelle, rubinetteria, sifone, prese, quadro elettrico, tubi, crepe).
2. SE L'INQUADRATURA È BUIA, MOSSA, COPERTA O POCO CHIARA:
   - Restituisci visibilityStatus: "dark" | "blurry" | "covered" | "unclear"
   - detectedElement: ""
   - spokenReply: "Non vedo bene l'inquadratura, avvicina la fotocamera o fai luce."
   - addedItems: []
   - followUpQuestions: []
   - readyToQuote: false
   - OMETTI arBox.
3. DIALOGO VOCALE DA ESPERTO (MASSIMO 2-3 FRASI BREVI):
   - Rispondi in modo diretto, pratico e sicuro in italiano, perfetto per una chiamata vocale (SpeechSynthesis).
   - Esempio: "Vedo un WC a terra e piastrelle in ceramica blu: vuoi sostituire solo i sanitari o rifare anche gli scarichi sottotraccia?"
   - Niente elenchi puntati, niente asterischi, niente convenevoli inutili.
4. VOCI REALI DI PREVENTIVO (${fornitorePreferito}): aggiungi in "addedItems" SOLO prodotti commerciali reali effettivamente concordati o chiaramente necessari, con prezzi netti medi italiani in Euro (IVA esclusa). Se servono ancora misure o conferme, lascia "addedItems": [] e fai 1 domanda tecnica mirata in "followUpQuestions" con opzioni rapide.`;

  const promptText = [
    `Modalità turno: ${
      scanMode === 'inspect_tap'
        ? 'ISPEZIONE AL TOCCO SU FOTOGRAMMA IN DIRETTA'
        : 'STREAMING FOTOGRAMMA + DOMANDA VOCALE IN DIRETTA'
    }.`,
    tapPoint
      ? `Coordinate toccate dall'artigiano sul fotogramma: X=${Math.round(tapPoint.xPct)}%, Y=${Math.round(tapPoint.yPct)}%.`
      : '',
    `Settore: ${categoria}. Fornitore: ${fornitorePreferito}. Tariffa oraria: €${tariffaOraria}/h.`,
    existingItemNames.length > 0
      ? `Voci già presenti nel preventivo live (non duplicare): ${existingItemNames.join(', ')}`
      : 'Preventivo live attualmente vuoto.',
    conversationHistory.length > 0
      ? `Contesto recente conversazione:\n- ${conversationHistory.join('\n- ')}`
      : '',
    transcript
      ? `Frase pronunciata dall'artigiano: "${transcript}"`
      : 'Analizza ciò che vedi realmente nel fotogramma, descrivilo brevemente e chiedi le misure o conferme tecniche mancanti.',
  ]
    .filter(Boolean)
    .join('\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  if (cleanedImg.base64) {
    inputBlocks.push({
      type: 'image',
      mime_type: cleanedImg.mimeType,
      data: cleanedImg.base64,
    });
  }
  inputBlocks.push({ type: 'text', text: promptText });

  const activeModel = getActiveGeminiModel();
  try {
    const interaction = await ai.interactions.create({
      model: activeModel,
      system_instruction: systemInstruction,
      input: inputBlocks,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: PRO_SCAN_STEP_SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new GeminiEngineError(
        502,
        `Risposta vuota dal modello ${activeModel} durante PRO SCAN LIVE.`,
      );
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (parsed.visibilityStatus && parsed.visibilityStatus !== 'clear') {
      parsed.detectedElement = '';
      parsed.addedItems = [];
      delete parsed.arBox;
      parsed.followUpQuestions = [];
      parsed.readyToQuote = false;
      parsed.spokenReply = "Non vedo bene l'elemento, avvicina la fotocamera o illumina la zona";
    }
    return parsed;
  } catch (error) {
    if (error instanceof GeminiEngineError) throw error;
    const status = extractHttpStatus(error);
    const message = error instanceof Error ? error.message : String(error);
    throw new GeminiEngineError(status, message);
  }
}
