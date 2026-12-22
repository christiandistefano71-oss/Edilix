import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY non configurata sul server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const ANALYSIS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    titolo: {
      type: 'string',
      description: 'Titolo breve e professionale del lavoro o intervento tecnico in italiano.',
    },
    categoria: {
      type: 'string',
      description: 'Una tra: Idraulica, Elettricità, Muratura, Manutenzione.',
    },
    materiali: {
      type: 'array',
      description: 'Lista dettagliata dei materiali e ricambi necessari con prezzi medi di mercato italiani in Euro.',
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'Nome specifico del materiale o componente ricercabile sul sito del fornitore.' },
          quantita: { type: 'number', description: 'Quantità stimata.' },
          unita: { type: 'string', description: 'Unità di misura: pz, m, kg, mq, kit, rotolo, L.' },
          prezzoUnitario: {
            type: 'number',
            description: 'Prezzo medio unitario di mercato in Italia in Euro (IVA esclusa) allineato al fornitore indicato.',
          },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario'],
      },
    },
    oreManodopera: {
      type: 'number',
      description: 'Ore totali di manodopera stimate per completare l’intervento a regola d’arte.',
    },
    tariffaOrariaSuggerita: {
      type: 'number',
      description: 'Tariffa oraria media italiana consigliata in Euro/ora per questo mestiere (es. 35-65).',
    },
    noteTecniche: {
      type: 'string',
      description: 'Note tecniche operative, tempistiche, garanzie e condizioni di cantiere in italiano.',
    },
    diagnosi: {
      type: 'object',
      description: 'Sezione diagnostica obbligatoria in modalità Dottore dei Guasti (opzionale in Preventivo).',
      properties: {
        causaProbabile: {
          type: 'string',
          description: 'Analisi tecnica della causa principale del guasto osservato nelle foto e descrizione.',
        },
        livelloUrgenza: {
          type: 'string',
          description: 'Uno tra: Bassa, Media, Alta, Critica.',
        },
        sicurezza: {
          type: 'string',
          description: 'Precauzioni immediate di sicurezza per il cliente e per l’operatore.',
        },
        verificheConsigliate: {
          type: 'array',
          items: { type: 'string' },
          description: 'Lista di 2-4 verifiche strumentali o prove da effettuare sul posto.',
        },
      },
      required: ['causaProbabile', 'livelloUrgenza', 'sicurezza', 'verificheConsigliate'],
    },
  },
  required: ['titolo', 'categoria', 'materiali', 'oreManodopera', 'tariffaOrariaSuggerita', 'noteTecniche'],
};

const PRO_SCAN_STEP_SCHEMA = {
  type: 'object',
  properties: {
    visibilityStatus: {
      type: 'string',
      description: 'Valutazione reale della visibilità del fotogramma: uno tra "clear", "dark", "blurry", "unclear", "covered". Se scuro, sfocato o coperto, NON inventare mai nulla.',
    },
    detectedElement: {
      type: 'string',
      description: 'Nome tecnico preciso dell’elemento realmente identificato nella foto (es. "Sifone a bottiglia in PVC sottolavello" o "Quadro elettrico da incasso 12 moduli"). Lasciare stringa vuota "" se visibilityStatus != "clear".',
    },
    spokenReply: {
      type: 'string',
      description: 'Risposta vocale breve e diretta in italiano da leggere all’artigiano (max 28 parole). Se visibilityStatus != "clear" scrivere ESATTAMENTE: "Non vedo bene l\'elemento, avvicina la fotocamera o illumina la zona". Se mancano dati essenziali per non sbagliare acquisto, fare la domanda tecnica principale in modo diretto.',
    },
    arBox: {
      type: 'object',
      description: 'Riquadro AR luminoso SOLO se visibilityStatus === "clear" e l’elemento è chiaramente localizzabile nell’inquadratura.',
      properties: {
        label: { type: 'string', description: 'Etichetta tecnica reale es. "Rilevato: Sifone a bottiglia PVC"' },
        xPct: { type: 'number', description: 'Posizione sinistra in percentuale 5-60' },
        yPct: { type: 'number', description: 'Posizione alto in percentuale 10-55' },
        widthPct: { type: 'number', description: 'Larghezza in percentuale 22-70' },
        heightPct: { type: 'number', description: 'Altezza in percentuale 22-65' },
      },
      required: ['label', 'xPct', 'yPct', 'widthPct', 'heightPct'],
    },
    followUpQuestions: {
      type: 'array',
      description: 'Da 0 a 2 domande tecniche mirate da Capo Cantiere Esperto per evitare errori di acquisto (es. diametro scarico 32 o 40 mm, attacco 1" 1/4, altezza soffitto, cartongesso vs intonaco civile, sezione cavo). Ogni domanda ha 2-4 opzioni rapide cliccabili.',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'Domanda tecnica breve e precisa in italiano.' },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: '2-4 risposte rapide cliccabili (es. ["32 mm", "40 mm", "50 mm"]).',
          },
        },
        required: ['question', 'options'],
      },
    },
    readyToQuote: {
      type: 'boolean',
      description: 'true solo quando tutti i parametri tecnici essenziali sono stati chiariti e le voci materiali sono definitive.',
    },
    addedItems: {
      type: 'array',
      description: 'Voci materiali REALI e reperibili nei cataloghi italiani (es. "Sifone salvaspazio 1 1/4 pollici diametro 40 mm", MAI nomi generici come "tubo generico"). Lasciare [] se visibilityStatus != "clear" o se mancano i parametri essenziali e si sta ancora chiedendo all’artigiano.',
      items: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'Nome tecnico commerciale reale ricercabile su Leroy Merlin / Tecnomat / Obi / Bricocenter / Würth.' },
          quantita: { type: 'number', description: 'Quantità stimata.' },
          unita: { type: 'string', description: 'Unità: pz, mq, m, kg, kit, L.' },
          prezzoUnitario: { type: 'number', description: 'Prezzo unitario netto medio italiano in Euro (IVA esclusa).' },
          oreManodopera: { type: 'number', description: 'Ore di manodopera associate a questa voce.' },
        },
        required: ['nome', 'quantita', 'unita', 'prezzoUnitario', 'oreManodopera'],
      },
    },
  },
  required: ['visibilityStatus', 'detectedElement', 'spokenReply', 'followUpQuestions', 'readyToQuote', 'addedItems'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const body = req.body ?? {};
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
      const tariffaOraria = Number.isFinite(Number(body.tariffaOraria)) && Number(body.tariffaOraria) > 0
        ? Number(body.tariffaOraria)
        : 45;
      const images = Array.isArray(body.images) ? body.images.slice(0, 3) : [];

      if (!descrizione && images.length === 0) {
        res.status(400).json({
          error: 'Inserisci almeno una foto del lavoro o una descrizione vocale/testuale prima di generare.',
        });
        return;
      }

      const ai = createGeminiClient();

      const systemInstruction =
        mode === 'diagnostica'
          ? `Sei il "Dottore dei Guasti" e un maestro artigiano italiano con 30 anni di esperienza in cantiere (normative UNI 9182 / UNI EN 12056 / CEI 64-8, diametri tubi 32/40/50/110 mm, sezioni cavi 1.5/2.5/4/6 mm², portate e materiali edili).
REGOLE FERREE:
1. ZERO ALLUCINAZIONI: analizza solo ciò che è realmente visibile nelle foto e indicato nella descrizione. Se un parametro critico non è deducibile (es. diametro esatto o stato interno tubazione), esplicitalo in "verificheConsigliate" e "noteTecniche" senza inventare danni inesistenti.
2. NOMI PRODOTTO REALI DA CATALOGO ITALIANO (${fornitorePreferito}): ogni riga della lista materiali DEVE usare il nome tecnico commerciale preciso cercabile direttamente su ${fornitorePreferito} (es. "Sifone salvaspazio 1 1/4 pollici diametro 40 mm", "Interruttore magnetotermico differenziale 16A 30mA curva C 2P", "Tubo multistrato isolato diametro 16 mm"). MAI scrivere voci vaghe come "tubo generico" o "materiale elettrico".
3. Prezzi netti medi di mercato italiani in Euro (IVA esclusa, listino ${fornitorePreferito} senza applicare il ricarico).
4. Rispondi esclusivamente in italiano rispettando rigorosamente lo schema JSON.`
          : `Sei il "Capo Cantiere Esperto" di EDILIX, un maestro artigiano e perito preventivista italiano con 30 anni di esperienza sul campo (normative UNI/CEI 64-8, diametri tubi, sezioni cavi, portate, supporti in cartongesso vs intonaco civile).
REGOLE FERREE:
1. ZERO ALLUCINAZIONI: basa il preventivo esclusivamente sugli elementi realmente visibili nelle foto e sulle misure/indicazioni fornite dall'artigiano. Specifica nelle "noteTecniche" eventuali verifiche dimensionali da confermare prima dell'ordine definitivo.
2. NOMI PRODOTTO REALI DA CATALOGO ITALIANO (${fornitorePreferito}): ogni singola voce in "materiali" DEVE essere un nome tecnico commerciale preciso e realmente cercabile nel catalogo ${fornitorePreferito} (es. "Sifone salvaspazio 1 1/4 pollici diametro 40 mm", "Rasoio rasante murale a base gesso 25 kg", "Cavo elettrico unipolare FS17 2,5 mm² matassa 100 m"). MAI scrivere nomi generici o inventati.
3. Prezzi netti medi italiani in Euro (IVA esclusa, senza ricarico — il software calcola ricarico, sconto e IVA separatamente).
4. Rispondi esclusivamente in italiano rispettando rigorosamente lo schema JSON.`;

      const promptText = [
        `Modalità richiesta: ${mode === 'diagnostica' ? 'Dottore dei Guasti (Diagnostica Guasto + Preventivo Riparazione)' : 'Preventivo Sopralluogo'}.`,
        `Settore principale indicato: ${categoria}.`,
        `Fornitore preferito per allineamento listini e nomi prodotto REALI: ${fornitorePreferito}.`,
        `Tariffa oraria di riferimento dell'artigiano: €${tariffaOraria}/ora (ricarico materiali impostato al ${ricaricoPercentuale}% — NON applicare tu il ricarico ai prezzi dei materiali: indica i prezzi netti medi del fornitore).`,
        descrizione ? `Descrizione e specifiche tecniche dell'artigiano:\n${descrizione}` : 'Nessuna descrizione testuale aggiuntiva: basati esclusivamente sugli elementi realmente visibili nelle immagini allegate.',
        images.length > 0
          ? `Sono allegate ${images.length} foto reali del cantiere/guasto da analizzare.`
          : 'Nessuna foto allegata: esegui la stima tecnica sulla base della descrizione fornita.',
      ].join('\n\n');

      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      for (const img of images) {
        if (img && typeof img.dataBase64 === 'string' && img.dataBase64.length > 0) {
          inputBlocks.push({
            type: 'image',
            mime_type: typeof img.mimeType === 'string' && img.mimeType.startsWith('image/') ? img.mimeType : 'image/jpeg',
            data: img.dataBase64,
          });
        }
      }

      inputBlocks.push({
        type: 'text',
        text: promptText,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: systemInstruction,
        input: inputBlocks,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANALYSIS_RESPONSE_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Il modello AI non ha restituito un risultato testuale valido. Riprova.',
        });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (error: unknown) {
      const errObj = error as { status?: number; message?: string };
      console.error('Errore /api/analyze:', errObj);
      const statusCode = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
      const message =
        errObj?.message || 'Errore durante l’analisi multimodale con Gemini. Verifica i dati e riprova.';
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/pro-scan-step', async (req, res) => {
    try {
      const body = req.body ?? {};
      const scanMode = body.mode === 'inspect_tap' ? 'inspect_tap' : 'voice_step';
      const tapPoint =
        body.tapPoint &&
        Number.isFinite(Number(body.tapPoint.xPct)) &&
        Number.isFinite(Number(body.tapPoint.yPct))
          ? {
              xPct: Math.max(0, Math.min(100, Number(body.tapPoint.xPct))),
              yPct: Math.max(0, Math.min(100, Number(body.tapPoint.yPct))),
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
      const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
      const imageMimeType =
        typeof body.imageMimeType === 'string' && body.imageMimeType.startsWith('image/')
          ? body.imageMimeType
          : 'image/jpeg';

      if (!transcript && !imageBase64) {
        res.status(400).json({ error: 'Fornisci un comando vocale o un fotogramma da analizzare.' });
        return;
      }

      const ai = createGeminiClient();

      const systemInstruction = `Sei il "Capo Cantiere Esperto" di EDILIX in modalità chiamata live sul cantiere ("PRO SCAN LIVE").
Ragioni come un maestro artigiano italiano con 30 anni di esperienza (normative UNI/CEI 64-8, diametri tubi 32/40/50 mm, attacchi 1" 1/4 o 1" 1/2, sezioni cavi 1.5/2.5/4/6 mm², portate, cartongesso vs intonaco civile, altezze soffitti).

REGOLE FERREE ASSOLUTE:
1. ZERO ALLUCINAZIONI VISIVE:
   - Se la foto allegata è buia, coperta, sfocata, priva di dettagli tecnici o non mostra chiaramente alcun impianto/parete/elemento edile/idraulico/elettrico, DEVI restituire:
     - visibilityStatus: "dark" | "blurry" | "covered" | "unclear"
     - detectedElement: ""
     - spokenReply: "Non vedo bene l'elemento, avvicina la fotocamera o illumina la zona"
     - addedItems: []
     - followUpQuestions: []
     - readyToQuote: false
     - OMETTI arBox.
   - NON inventare MAI un sifone, una parete, un quadro o componenti che non vedi realmente nella foto!
2. IDENTIFICAZIONE REALE AL TOCCO (mode = inspect_tap):
   - L'artigiano ha toccato il punto X=${tapPoint ? `${Math.round(tapPoint.xPct)}%` : 'centro'}, Y=${tapPoint ? `${Math.round(tapPoint.yPct)}%` : 'centro'} dell'immagine.
   - Identifica SOLO ciò che si trova realmente in quell'area (es. "Sifone a bottiglia in PVC sottolavello", "Quadro elettrico da incasso con interruttori", "Crepa verticale su intonaco civile").
   - In "arBox.label" scrivi "Rilevato: <elemento reale>".
   - Se mancano misure o specifiche critiche prima di comprare il pezzo giusto, NON aggiungere ancora prezzi a caso: lascia "addedItems": [] e compila "followUpQuestions" con domande tecniche chirurgiche e 2-4 opzioni cliccabili!
3. DOMANDE TECNICHE DA CAPO CANTIERE ESPERTO:
   - Esempio idraulica (sifone/scarico): "Che diametro è lo scarico?" -> ["32 mm", "40 mm", "50 mm"] e "È attacco standard 1 pollice e 1/4?" -> ["Sì 1\" 1/4", "No, 1\" 1/2", "Non so, misura std"].
   - Esempio edilizia (parete/rasatura/pittura): "Che altezza ha il soffitto e che supporto è?" -> ["Intonaco civile 2,70 m", "Cartongesso 2,70 m", "Soffitto alto 3,00 m+"].
   - Esempio elettrico (quadro/linee/prese): "Che sezione hanno i cavi / portata linea?" -> ["1,5 mm² (Luci 10A)", "2,5 mm² (Prese 16A)", "4-6 mm² (Carichi/Forno)"].
4. NOMI DI PRODOTTI REALI (${fornitorePreferito}):
   - Quando l'artigiano risponde o conferma i dati tecnici (o fornisce già misure esatte nel comando vocale), aggiungi in "addedItems" SOLO prodotti reali ricercabili sul catalogo ${fornitorePreferito} (es. "Sifone salvaspazio 1 1/4 pollici diametro 40 mm"), prezzi netti medi italiani in Euro e ore di manodopera stimate.`;

      const promptText = [
        `Modalità turno: ${scanMode === 'inspect_tap' ? 'ISPEZIONE AL TOCCO SU FOTOGRAMMA ESATTO' : 'RISPOSTA / COMANDO VOCALE ARTIGIANO'}.`,
        tapPoint ? `Coordinate esatte toccate sullo schermo: X=${Math.round(tapPoint.xPct)}%, Y=${Math.round(tapPoint.yPct)}%.` : '',
        `Settore: ${categoria}. Fornitore preferito: ${fornitorePreferito}. Tariffa oraria: €${tariffaOraria}/h.`,
        existingItemNames.length > 0
          ? `Voci già presenti nello scontrino (non duplicarle se non richiesto): ${existingItemNames.join(', ')}`
          : 'Lo scontrino al momento è vuoto.',
        conversationHistory.length > 0
          ? `Cronologia tecnica recente chiamata:\n- ${conversationHistory.join('\n- ')}`
          : '',
        transcript
          ? `Frase / risposta tecnica dell'artigiano: "${transcript}"`
          : 'Ispeziona con precisione l’elemento reale nel punto toccato della foto e chiedi eventuali parametri mancanti (diametri, attacchi, supporti, misure) prima di ordinare.',
      ]
        .filter(Boolean)
        .join('\n');

      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      if (imageBase64) {
        inputBlocks.push({
          type: 'image',
          mime_type: imageMimeType,
          data: imageBase64,
        });
      }
      inputBlocks.push({ type: 'text', text: promptText });

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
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
        res.status(502).json({ error: 'Risposta vuota durante PRO SCAN LIVE.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      // Hard safety guardrail: never pass fabricated items when visibility is poor
      if (parsed.visibilityStatus && parsed.visibilityStatus !== 'clear') {
        parsed.detectedElement = '';
        parsed.addedItems = [];
        parsed.arBox = undefined;
        parsed.followUpQuestions = [];
        parsed.readyToQuote = false;
        parsed.spokenReply = "Non vedo bene l'elemento, avvicina la fotocamera o illumina la zona";
      }

      res.json(parsed);
    } catch (error: unknown) {
      const errObj = error as { status?: number; message?: string };
      console.error('Errore /api/pro-scan-step:', errObj);
      const statusCode = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
      res.status(statusCode).json({
        error: errObj?.message || 'Errore durante la chiamata PRO SCAN LIVE.',
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EDILIX server attivo su http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Avvio server fallito:', err);
  process.exit(1);
});
