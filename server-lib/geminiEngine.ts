import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_MODEL,
  resolveServerGeminiApiKey,
  stripDataUrlPrefix,
} from '../src/utils/geminiPayload.ts';
import { stripAudioDataUrlPrefix } from '../src/utils/audioRecorder.ts';
import { normalizeFloorPlan } from '../src/utils/floorPlan.ts';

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
    planimetria: {
      type: 'object',
      description: 'Planimetria 2D quotata dell’ambiente rilevato dai fotogrammi della stanza (pareti A-B-C-D con lunghezze stimate in metri, porte/finestre e altezza soffitto).',
      properties: {
        roomName: { type: 'string', description: 'Nome ambiente (es. Camera matrimoniale, Bagno, Soggiorno).' },
        ceilingHeightMeters: { type: 'number', description: 'Altezza stimata del soffitto in metri (default 2.7).' },
        walls: {
          type: 'array',
          description: 'Le 4 pareti perimetrali in senso orario: A (fronte), B (destra), C (opposta), D (sinistra).',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Una tra: A, B, C, D.' },
              label: { type: 'string', description: 'Etichetta breve parete.' },
              lengthMeters: { type: 'number', description: 'Lunghezza stimata parete in metri.' },
              heightMeters: { type: 'number', description: 'Altezza parete in metri.' },
              openings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    type: { type: 'string', description: 'door oppure window.' },
                    positionPct: { type: 'number', description: 'Posizione lungo la parete da 15 a 85%.' },
                    widthMeters: { type: 'number', description: 'Larghezza stimata apertura in metri.' },
                  },
                  required: ['type', 'positionPct', 'widthMeters'],
                },
              },
            },
            required: ['id', 'label', 'lengthMeters', 'heightMeters', 'openings'],
          },
        },
        notes: { type: 'string', description: 'Nota breve su come sono state stimate le quote.' },
        ambiguitaSettore: {
          type: 'object',
          description: 'SOLO se un settore 360° è sfocato, buio o incompleto: domanda mirata con risposte rapide per chiarire prima di chiudere la planimetria.',
          properties: {
            wallId: { type: 'string', description: 'Una tra: A, B, C, D.' },
            sectorLabel: { type: 'string', description: 'Es. Parete destra ingresso (90° Est).' },
            question: { type: 'string', description: 'Es. Non ho visto bene la parete a destra dell’ingresso: è cieca o c’è una finestra?' },
            options: {
              type: 'array',
              items: { type: 'string' },
              description: '2-3 risposte rapide cliccabili, es. ["Parete cieca", "C’è una finestra", "C’è una porta"].',
            },
          },
          required: ['wallId', 'sectorLabel', 'question', 'options'],
        },
        mepPoints: {
          type: 'array',
          description: 'Punti impiantistici e strutturali realmente visibili (scatolette elettriche, punti acqua, pilastri, termosifoni, quadri elettrici) senza duplicati.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              type: { type: 'string', description: 'Uno tra: scatoletta, punto_acqua, pilastro, termosifone, quadro_elettrico.' },
              label: { type: 'string', description: 'Descrizione breve es. Scatoletta 503, Punto acqua lavabo.' },
              wallId: { type: 'string', description: 'Una tra: A, B, C, D.' },
              positionPct: { type: 'number', description: 'Posizione lungo la parete da 10 a 90.' },
            },
            required: ['id', 'type', 'label'],
          },
        },
        rooms: {
          type: 'array',
          description: 'Riepilogo sintetico multi-stanza se sono stati acquisiti più ambienti (es. Soggiorno, Cucina, Bagno).',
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

export const PRO_SCAN_STEP_SCHEMA = {
  type: 'object',
  properties: {
    visibilityStatus: {
      type: 'string',
      description: 'Valutazione reale della visibilità del fotogramma: "clear", "dark", "blurry", "unclear", "covered".',
    },
    detectedElement: {
      type: 'string',
      description: 'Nome tecnico preciso di ciò che è realmente visibile nella foto (es. Miscelatore monocomando lavabo, Sifone a bottiglia ottone, Quadro elettrico 12 moduli, Presa bipasso, Crepa intonaco). Vuoto "" solo se il fotogramma è completamente nero/buio.',
    },
    transcribedUserText: {
      type: 'string',
      description: 'Se è stato inviato un clip audio vocale, trascrivi fedelmente parola per parola ciò che ha detto l’artigiano in italiano. Altrimenti stringa vuota "".',
    },
    spokenReply: {
      type: 'string',
      description: 'Risposta vocale breve e risolutiva in italiano (max 2 frasi autorevoli) da leggere con speechSynthesis.',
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
    spatialDetections: {
      type: 'array',
      description: 'Oggetti tecnici e impiantistici rilevati nel fotogramma per ancoraggio 3D (max 5). Ignora riflessi in specchi marcando isMirrorReflection: true.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            description: 'Uno tra: scatoletta, punto_acqua, porta, finestra, pilastro, termosifone, quadro_elettrico, altro.',
          },
          label: { type: 'string', description: 'Etichetta breve es. Scatoletta 503, Attacco acqua, Porta 80cm, Pilastro.' },
          xPct: { type: 'number', description: 'Centro orizzontale nel fotogramma (10-90).' },
          yPct: { type: 'number', description: 'Centro verticale nel fotogramma (15-80).' },
          isMirrorReflection: { type: 'boolean', description: 'true se visibile dentro uno specchio o vetrata riflettente.' },
        },
        required: ['type', 'label', 'xPct', 'yPct'],
      },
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
  const rawImages = Array.isArray(body.images) ? body.images.slice(0, 12) : [];
  const isScan360 = Boolean(body.isScan360);
  const includeFloorPlan = Boolean(body.includeFloorPlan) || isScan360 || rawImages.length >= 2;
  const tipoIntervento = typeof body.tipoIntervento === 'string' ? body.tipoIntervento.trim() : '';
  const userType = body.userType === 'privato' ? 'privato' : 'professionista';

  if (!descrizione && rawImages.length === 0) {
    throw new GeminiEngineError(
      400,
      'Inserisci almeno una foto reale del lavoro o una descrizione tecnica prima di avviare l’analisi Gemini.',
    );
  }

  const ai = createGeminiClient();

  const spatialMemoryRule = isScan360 || rawImages.length >= 3
    ? `\n6. MEMORIA SPAZIALE CONTINUA (ANTI-SPECCHIO & UNIONE PASSAGGI):
   - FILTRO ANTI-SPECCHIO: Riconosci e scarta riflessi in specchi, ante lucide o vetrate; NON creare mai stanze o porte duplicate dai riflessi.
   - MEMORIA DI PASSAGGIO: I fotogrammi seguono una sequenza ordinata per stanza e angolo giroscopico. Se l'utente ripassa su una parete, porta, finestra, scatoletta elettrica, punto acqua, pilastro o termosifone già visto, UNISCI le rilevazioni senza mai duplicarle sulla piantina SVG o nella lista "mepPoints".
   - Se più stanze sono presenti, compila "planimetria.rooms" con la superficie stimata di ciascun ambiente. Se un settore è sfocato o incompleto, valorizza "planimetria.ambiguitaSettore" con una domanda mirata e 2-3 opzioni rapide.`
    : '';

  const floorPlanRule = includeFloorPlan
    ? `\n5. PLANIMETRIA 2D QUOTATA & IMPIANTI: ricostruisci "planimetria" con le 4 pareti A-B-C-D in senso orario, lunghezze reali stimate in metri, porte/finestre, altezza soffitto e "mepPoints" (scatolette, punti acqua, pilastri, termosifoni realmente visibili). Calcola le quantità dei "materiali" esattamente sui metri quadri/lineari derivati da quella planimetria!${spatialMemoryRule}`
    : '';

  const personaTone =
    userType === 'privato'
      ? 'L’utente è un PRIVATO che ristruttura casa: usa prezzi di mercato chiari e trasparenti senza tecnicismi inutili, mantenendo il tono deciso, autorevole e concreto da Direttore Lavori senior.'
      : 'L’utente è un PROFESSIONISTA/ARTIGIANO: usa tono deciso, autorevole e concreto da Direttore Lavori senior con riferimenti commerciali netti.';

  const systemInstruction =
    mode === 'diagnostica'
      ? `Sei il "Dottore dei Guasti" di EDILIX, Direttore Lavori senior italiano con 30 anni di cantiere (normative UNI 9182 / UNI EN 12056 / CEI 64-8). ${personaTone}
REGOLE OBBLIGATORIE:
1. DESCRIVI SOLO CIÒ CHE È VISIBILMENTE PRESENTE NELLE FOTO o esplicitamente scritto dall'utente. NON inventare guasti, componenti o materiali non visibili.
2. Se nella foto mancano misure, diametri o dettagli per una stima sicura, segnalalo chiaramente come domanda tecnica dentro "noteTecniche" e "verificheConsigliate".
3. Inserisci in "materiali" SOLO i componenti reali effettivamente riconosciuti o richiesti, con nomi commerciali cercabili su ${fornitorePreferito} e prezzi netti medi italiani in Euro (IVA esclusa, senza ricarico).
4. Rispondi esclusivamente in italiano rispettando lo schema JSON.${floorPlanRule}`
      : `Sei il Direttore Lavori senior di EDILIX, perito edile e impiantistico italiano (normative UNI / CEI 64-8). ${personaTone}
REGOLE OBBLIGATORIE:
1. DESCRIVI SOLO CIÒ CHE È VISIBILMENTE PRESENTE NELLE FOTO o esplicitamente scritto dall'utente. NON inventare componenti o lavori non giustificati dall'immagine/testo.
2. Se mancano misure, diametri o tipologie di supporto, elenca le domande tecniche esatte da chiarire in "noteTecniche".
3. Inserisci in "materiali" SOLO componenti reali ricercabili sul catalogo ${fornitorePreferito}, con prezzi netti medi italiani in Euro (IVA esclusa, senza applicare ricarico).
4. Rispondi esclusivamente in italiano rispettando lo schema JSON.${floorPlanRule}`;

  const promptText = [
    `Modalità: ${mode === 'diagnostica' ? 'Dottore dei Guasti' : 'Preventivo Sopralluogo'}.`,
    tipoIntervento ? `Tipo intervento selezionato: ${tipoIntervento}.` : '',
    `Settore indicato: ${categoria}.`,
    `Fornitore di riferimento: ${fornitorePreferito}.`,
    `Tariffa oraria artigiano: €${tariffaOraria}/ora (ricarico materiali ${ricaricoPercentuale}% applicato separatamente dal software: restituisci prezzi netti).`,
    descrizione
      ? `Descrizione / indicazioni dell'artigiano:\n${descrizione}`
      : 'Nessuna descrizione testuale: analizza esclusivamente ciò che è visibilmente presente nelle immagini allegate.',
    rawImages.length > 0
      ? `Foto reali acquisite (angolazioni ambiente): ${rawImages.length}.`
      : 'Nessuna foto allegata.',
    includeFloorPlan
      ? 'Restituisci sempre "planimetria" con le 4 pareti A-B-C-D stimate in metri, porte/finestre visibili e calcola la distinta materiali in base ai m²/ml risultanti.'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  rawImages.forEach((img, idx) => {
    if (img && typeof img === 'object' && typeof (img as { dataBase64?: unknown }).dataBase64 === 'string') {
      const candidate = img as {
        dataBase64: string;
        mimeType?: string;
        angleDeg?: number;
        compassLabel?: string;
        roomName?: string;
      };
      const cleaned = stripDataUrlPrefix(candidate.dataBase64, candidate.mimeType || 'image/jpeg');
      if (cleaned.base64.length > 0) {
        const roomPrefix =
          typeof candidate.roomName === 'string' && candidate.roomName.trim()
            ? `[${candidate.roomName.trim()}] `
            : '';
        if (typeof candidate.compassLabel === 'string' && candidate.compassLabel.trim()) {
          inputBlocks.push({
            type: 'text',
            text: `${roomPrefix}Fotogramma ${idx + 1}/${rawImages.length}: ${candidate.compassLabel.trim()}`,
          });
        } else if (Number.isFinite(Number(candidate.angleDeg))) {
          inputBlocks.push({
            type: 'text',
            text: `${roomPrefix}Fotogramma ${idx + 1}/${rawImages.length}: ${Math.round(Number(candidate.angleDeg))}°`,
          });
        }
        inputBlocks.push({
          type: 'image',
          mime_type: cleaned.mimeType,
          data: cleaned.base64,
        });
      }
    }
  });

  inputBlocks.push({ type: 'text', text: promptText });

  const activeModel = getActiveGeminiModel();
  try {
    const interaction = await ai.interactions.create({
      model: activeModel,
      system_instruction: systemInstruction,
      input: inputBlocks,
      generation_config: { thinking_level: 'minimal' },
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

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const normalizedPlan = normalizeFloorPlan(parsed.planimetria);
    if (normalizedPlan) {
      parsed.planimetria = normalizedPlan;
    } else {
      delete parsed.planimetria;
    }
    return parsed;
  } catch (error) {
    if (error instanceof GeminiEngineError) throw error;
    const status = extractHttpStatus(error);
    const message = error instanceof Error ? error.message : String(error);
    throw new GeminiEngineError(status, message);
  }
}

export async function runProScanStepWithGemini(body: Record<string, unknown>) {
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

  const rawAudio = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
  const rawAudioMime = typeof body.audioMimeType === 'string' ? body.audioMimeType : 'audio/mp4';
  const cleanedAudio = stripAudioDataUrlPrefix(rawAudio, rawAudioMime);

  if (scanMode !== 'spatial_probe' && !transcript && !cleanedImg.base64 && !cleanedAudio.base64) {
    throw new GeminiEngineError(
      400,
      'Fornisci un fotogramma video/foto, un messaggio vocale o un testo da inviare a Gemini.',
    );
  }
  if (scanMode === 'spatial_probe' && !cleanedImg.base64) {
    return {
      visibilityStatus: 'unclear',
      detectedElement: '',
      spokenReply: '',
      followUpQuestions: [],
      readyToQuote: false,
      spatialDetections: [],
      addedItems: [],
    };
  }

  const ai = createGeminiClient();

  const systemInstruction =
    scanMode === 'spatial_probe'
      ? `Sei il motore di visione spaziale silenziosa di EDILIX. Analizza velocemente il fotogramma della stanza "${currentRoomName}" e restituisci SOLO gli elementi strutturali e impiantistici chiaramente visibili in "spatialDetections" (max 5): scatoletta (prese/interruttori/503), punto_acqua (attacchi/rubinetti/scarichi/miscelatori/sifoni/lavabi), porta, finestra, pilastro, termosifone, quadro_elettrico.
REGOLE FERREE:
1. FILTRO ANTI-SPECCHIO: se un elemento è dentro uno specchio o vetrata riflettente, imposta "isMirrorReflection": true così verrà scartato.
2. Posizione reale: imposta "xPct" (10-90) e "yPct" (15-80) sul centro effettivo dell'oggetto nel fotogramma.
3. NON inventare oggetti: se la parete è vuota restituisci "spatialDetections": [].
4. Lascia sempre "spokenReply": "", "followUpQuestions": [], "addedItems": [].`
      : `Sei il Direttore Tecnico Edile e Impiantistico di EDILIX: un tecnico esperto e risoluto con 30 anni di esperienza in cantiere (normative UNI 9182, UNI EN 12056, CEI 64-8, diametri tubi 32/40/50/110 mm, sezioni cavi 1.5/2.5/4/6 mm², miscelatori, sifoni, tubi, quadri elettrici, prese, pareti, infissi, crepe, sanitari, piastrelle).

REGOLE FERREE:
1. IDENTIFICAZIONE IMMEDIATA E RISOLUTA (ALTA DEFINIZIONE):
   - Identifica SUBITO il componente tecnico visibile nell'inquadratura (miscelatori, sifoni, tubi, quadri elettrici, prese, pareti, infissi, crepe, sanitari, piastrelle, raccordi, valvole) anche a 1-2 metri di distanza e con normale luce interna!
   - Non essere mai esitante e non rifiutare un'immagine normale o leggermente sfocata: dai la tua migliore valutazione tecnica reale e fai subito domande tecniche mirate (diametro, marca, stato, misure).
2. DICI "illumina meglio" SOLO SE L'INQUADRATURA È COMPLETAMENTE NERA O BUIA:
   - Restituisci visibilityStatus: "dark" (o "covered") SOLO se l'immagine è completamente nera, buia o coperta da un dito/oggetto.
   - In TUTTI gli altri casi restituisci visibilityStatus: "clear", compila detectedElement in modo sintetico e preciso (es. "Miscelatore cromato lavabo", "Sifone PVC sottolavello", "Quadro elettrico") e fornisci arBox.
3. AUDIO NATIVO DELL'ARTIGIANO:
   - Se è allegato un file audio, ascolta attentamente la voce italiana dell'artigiano e trascrivi fedelmente parola per parola nel campo "transcribedUserText".
   - Se non c'è audio, lascia "transcribedUserText": "".
   - Rispondi direttamente a ciò che l'artigiano ha detto a voce integrando quello che vedi nel fotogramma HD.
4. STILE DA CAPO CANTIERE (MASSIMO 2 FRASI BREVI E AUTOREVOLI):
   - Rispondi in modo diretto, tecnico e autorevole in italiano, perfetto per la lettura vocale.
   - Niente elenchi puntati, niente asterischi, niente convenevoli inutili.
5. VOCI REALI DI PREVENTIVO (${fornitorePreferito}): aggiungi in "addedItems" SOLO prodotti commerciali reali effettivamente concordati o chiaramente necessari, con prezzi netti medi italiani in Euro (IVA esclusa). Se servono ancora misure o conferme, lascia "addedItems": [] e fai 1 domanda tecnica mirata in "followUpQuestions" con opzioni rapide.`;

  const promptText =
    scanMode === 'spatial_probe'
      ? [
          `Ambiente corrente: ${currentRoomName}. Settore: ${categoria}.`,
          knownObjectsSummary
            ? `Elementi già mappati in memoria spaziale (evita duplicazioni): ${knownObjectsSummary}`
            : 'Nessun elemento ancora mappato in questa stanza.',
          'Restituisci gli elementi reali visibili in spatialDetections con coordinate xPct/yPct e flag isMirrorReflection se riflessi in specchio.',
        ].join('\n')
      : [
          `Modalità turno: ${
            scanMode === 'inspect_tap'
              ? 'ISPEZIONE AL TOCCO SU FOTOGRAMMA HD'
              : cleanedAudio.base64
                ? 'MESSAGGIO VOCALE NATIVO + FOTOGRAMMA HD'
                : 'FOTOGRAMMA HD + RICHIESTA TECNICA'
          }.`,
          tapPoint
            ? `Coordinate toccate dall'artigiano sul fotogramma: X=${Math.round(tapPoint.xPct)}%, Y=${Math.round(tapPoint.yPct)}%. Concentrati esattamente su ciò che si trova in quel punto.`
            : '',
          `Settore: ${categoria}. Fornitore: ${fornitorePreferito}. Tariffa oraria: €${tariffaOraria}/h.`,
          existingItemNames.length > 0
            ? `Voci già presenti nel preventivo live (non duplicare): ${existingItemNames.join(', ')}`
            : 'Preventivo live attualmente vuoto.',
          conversationHistory.length > 0
            ? `Contesto recente conversazione:\n- ${conversationHistory.join('\n- ')}`
            : '',
          cleanedAudio.base64
            ? 'Ascolta la registrazione audio allegata, trascrivila integralmente in "transcribedUserText" e rispondi tecnicamente riferendoti anche al fotogramma HD allegato.'
            : transcript
              ? `Richiesta dell'artigiano: "${transcript}"`
              : 'Identifica subito il componente principale visibile nel fotogramma HD, descrivilo brevemente e fai una domanda tecnica mirata per il preventivo.',
        ]
          .filter(Boolean)
          .join('\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'audio'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  if (cleanedImg.base64) {
    inputBlocks.push({
      type: 'image',
      mime_type: cleanedImg.mimeType,
      data: cleanedImg.base64,
    });
  }
  if (cleanedAudio.base64) {
    inputBlocks.push({
      type: 'audio',
      mime_type: cleanedAudio.mimeType,
      data: cleanedAudio.base64,
    });
  }
  inputBlocks.push({ type: 'text', text: promptText });

  const activeModel = getActiveGeminiModel();
  try {
    const interaction = await ai.interactions.create({
      model: activeModel,
      system_instruction: systemInstruction,
      input: inputBlocks,
      generation_config: { thinking_level: 'minimal' },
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
    if (parsed.visibilityStatus === 'dark' || parsed.visibilityStatus === 'covered') {
      parsed.detectedElement = '';
      parsed.addedItems = [];
      delete parsed.arBox;
      parsed.followUpQuestions = [];
      parsed.readyToQuote = false;
      parsed.spokenReply = "L'inquadratura è completamente buia, illumina meglio la zona.";
    }
    return parsed;
  } catch (error) {
    if (error instanceof GeminiEngineError) throw error;
    const status = extractHttpStatus(error);
    const message = error instanceof Error ? error.message : String(error);
    throw new GeminiEngineError(status, message);
  }
}
