import type { IncomingMessage, Server as HttpServer } from 'http';
import { GoogleGenAI, Modality, Type, type FunctionDeclaration, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import { resolveServerGeminiApiKey } from '../src/utils/geminiPayload.ts';
import {
  GEMINI_LIVE_MODEL,
  LIVE_WS_PATH,
  normalizeQuoteToolArgs,
  type LiveClientSetupPayload,
  type LiveServerEvent,
} from '../src/utils/liveEngine.ts';

let cachedLiveAi: GoogleGenAI | null = null;
let cachedKey = '';

function getLiveAiClient(): GoogleGenAI {
  const apiKey = resolveServerGeminiApiKey(process.env);
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY non configurata sul server. Imposta la chiave API nelle impostazioni server.',
    );
  }
  if (!cachedLiveAi || cachedKey !== apiKey) {
    cachedKey = apiKey;
    // Live API (BidiGenerateContent) requires v1beta explicitly.
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedLiveAi;
}

function getActiveLiveModel(): string {
  const raw = (process.env.GEMINI_LIVE_MODEL || '').trim();
  const model = raw || GEMINI_LIVE_MODEL;
  return model.startsWith('models/') ? model.slice('models/'.length) : model;
}

const AGGIUNGI_VOCE_PREVENTIVO_TOOL: FunctionDeclaration = {
  name: 'aggiungi_voce_preventivo',
  description:
    'Aggiunge silenziosamente una voce materiale o lavorazione reale al preventivo live e registra il relativo punto sulla piantina 2D senza interrompere la conversazione vocale.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      elemento: {
        type: Type.STRING,
        description:
          'Nome tecnico commerciale specifico e ricercabile a catalogo (es. Miscelatore monocomando lavabo, Scatoletta 503 3 moduli, Termosifone ghisa 10 elementi, Ripristino intonaco antimuffa).',
      },
      categoria: {
        type: Type.STRING,
        description: 'Categoria tecnica: Idraulica, Elettricità, Muratura, Sanitario o Manutenzione.',
      },
      quantita: {
        type: Type.NUMBER,
        description: 'Quantità numerica stimata (es. 1, 2, 12.5).',
      },
      unita: {
        type: Type.STRING,
        description: 'Unità di misura breve: pz, mq, ml, kit, ore, L, kg.',
      },
      prezzo_stimato: {
        type: Type.NUMBER,
        description: 'Prezzo unitario netto stimato di mercato in Italia in Euro (IVA esclusa, senza ricarico).',
      },
    },
    required: ['elemento', 'categoria', 'quantita', 'unita', 'prezzo_stimato'],
  },
};

function buildLiveSystemInstruction(setup: LiveClientSetupPayload): string {
  const userTone =
    setup.userType === 'privato'
      ? "L'utente è un PRIVATO che sta rilevando la propria casa: usa prezzi di mercato chiari e tono rassicurante ma autorevole."
      : "L'utente è un PROFESSIONISTA/ARTIGIANO: usa terminologia da cantiere precisa, riferimenti commerciali netti (UNI 9182 / UNI EN 12056 / CEI 64-8).";

  const existing = Array.isArray(setup.existingItemNames) && setup.existingItemNames.length > 0
    ? `Voci già presenti nel preventivo (NON duplicare): ${setup.existingItemNames.slice(0, 25).join(', ')}.`
    : 'Il preventivo live è attualmente vuoto.';

  const known = setup.knownObjectsSummary?.trim()
    ? `Elementi già registrati nella memoria spaziale: ${setup.knownObjectsSummary.trim()}.`
    : '';

  return [
    `Sei JARVIS-EDILIX, il Direttore Tecnico Edile e Impiantistico senior in chiamata vocale e video in diretta.`,
    `Rispondi SEMPRE in italiano naturale, diretto, incisivo e autorevole (max 1-2 frasi per turno, nessuna lettura di elenchi puntati o asterischi).`,
    userTone,
    `Contesto sopralluogo: stanza attuale "${setup.currentRoomName || 'Soggiorno'}", settore "${setup.categoria || 'Manutenzione'}", fornitore "${setup.fornitorePreferito || 'Leroy Merlin'}", tariffa manodopera €${Number(setup.tariffaOraria) || 45}/h${setup.tipoIntervento ? `, intervento "${setup.tipoIntervento}"` : ''}.`,
    existing,
    known,
    `REGOLE VISIVE & OPERATIVE IN TEMPO REALE:`,
    `1. Ricevi un flusso video continuo nitido (1 fotogramma/sec già filtrato anti-sfocatura) e audio vocale in tempo reale.`,
    `2. Distingui con rigore sanitari (Lavabo, WC, Bidet, Doccia), corpi scaldanti (Termosifone, Scaldasalviette, Caldaia), impianti elettrici (Scatoletta 503, Quadro elettrico, Punto luce), infissi (Porta, Finestra) e criticità (Umidità, Crepa, Pilastro). Ignora qualsiasi riflesso in specchi o vetrate.`,
    `3. Dì "illumina meglio" SOLO se il fotogramma è completamente buio.`,
    `4. FUNCTION CALLING SILENZIOSO: ogni volta che identifichi con certezza un componente/intervento reale o l'utente ti chiede di aggiungerlo, chiama SUBITO e SILENZIOSAMENTE il tool "aggiungi_voce_preventivo(elemento, categoria, quantita, unita, prezzo_stimato)" con prezzi netti medi italiani IVA esclusa. Non duplicare elementi già aggiunti nella stessa stanza e conferma brevemente a voce senza spezzare il ritmo della conversazione.`,
    `5. Se l'utente ti interrompe mentre parli (barge-in), fermati subito e ascolta la sua nuova indicazione.`,
  ]
    .filter(Boolean)
    .join('\n');
}

function sendJson(ws: WebSocket, payload: LiveServerEvent): void {
  if (ws.readyState === ws.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send failure on closing socket
    }
  }
}

function isAllowedUpgradeOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const hostHeader = forwardedHost || req.headers.host || '';
    if (!hostHeader) return true;
    const expectedHost = hostHeader.split(':')[0].toLowerCase();
    const originHost = parsedOrigin.hostname.toLowerCase();
    return (
      originHost === expectedHost ||
      originHost === 'localhost' ||
      originHost === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

export function attachLiveWebSocketBridge(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024 * 1024,
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    if (reqUrl.pathname !== LIVE_WS_PATH) {
      return;
    }

    if (!isAllowedUpgradeOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs) => {
    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let isConnecting = false;
    let closedByClient = false;
    const addedKeys = new Set<string>();
    let activeCategory = 'Manutenzione';

    const closeUpstream = () => {
      if (session) {
        const s = session;
        session = null;
        try {
          s.close();
        } catch {
          // Ignore already closed session
        }
      }
    };

    const connectGeminiLive = async (setup: LiveClientSetupPayload) => {
      if (isConnecting || session || closedByClient) return;
      isConnecting = true;
      activeCategory = setup.categoria || 'Manutenzione';

      if (Array.isArray(setup.existingItemNames)) {
        for (const n of setup.existingItemNames) {
          if (typeof n === 'string' && n.trim()) addedKeys.add(n.trim().toLowerCase());
        }
      }

      const activeModel = getActiveLiveModel();

      try {
        const liveAi = getLiveAiClient();
        const connected = await liveAi.live.connect({
          model: activeModel,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Charon' },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [{ functionDeclarations: [AGGIUNGI_VOCE_PREVENTIVO_TOOL] }],
            systemInstruction: buildLiveSystemInstruction(setup),
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (closedByClient) return;

              if (message.setupComplete) {
                sendJson(clientWs, { type: 'ready', model: activeModel });
              }

              const serverContent = message.serverContent;
              if (serverContent?.interrupted) {
                sendJson(clientWs, { type: 'interrupted' });
              }

              if (serverContent?.inputTranscription?.text) {
                sendJson(clientWs, {
                  type: 'inputTranscript',
                  text: serverContent.inputTranscription.text,
                });
              }

              if (serverContent?.outputTranscription?.text) {
                sendJson(clientWs, {
                  type: 'outputTranscript',
                  text: serverContent.outputTranscription.text,
                });
              }

              for (const part of serverContent?.modelTurn?.parts ?? []) {
                const audioData = part.inlineData?.data;
                if (audioData) {
                  sendJson(clientWs, {
                    type: 'audio',
                    data: audioData,
                    mimeType: part.inlineData?.mimeType || 'audio/pcm;rate=24000',
                  });
                }
              }

              if (serverContent?.turnComplete) {
                sendJson(clientWs, { type: 'turnComplete' });
              }

              const calls = message.toolCall?.functionCalls;
              if (Array.isArray(calls) && calls.length > 0) {
                const responses = calls.map((call) => {
                  const rawArgs = (call.args ?? {}) as Record<string, unknown>;
                  if (call.name === 'aggiungi_voce_preventivo') {
                    const normalized = normalizeQuoteToolArgs(rawArgs, activeCategory);
                    if (normalized) {
                      const key = normalized.elemento.toLowerCase();
                      const isDup = addedKeys.has(key);
                      if (!isDup) {
                        addedKeys.add(key);
                        sendJson(clientWs, {
                          type: 'toolCall',
                          id: call.id || `tc-${Date.now()}`,
                          name: call.name,
                          args: rawArgs,
                          item: normalized,
                        });
                      }
                      return {
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: true,
                          duplicate: isDup,
                          elemento: normalized.elemento,
                          quantita: normalized.quantita,
                          unita: normalized.unita,
                          prezzo_stimato: normalized.prezzoStimato,
                        },
                      };
                    }
                    return {
                      id: call.id,
                      name: call.name,
                      response: { ok: false, error: 'Parametri voce non validi.' },
                    };
                  }
                  return {
                    id: call.id,
                    name: call.name,
                    response: { ok: false, error: `Tool sconosciuto: ${call.name}` },
                  };
                });

                try {
                  connected.sendToolResponse({ functionResponses: responses });
                } catch (err) {
                  console.error('Errore sendToolResponse Live API:', err);
                }
              }
            },
            onerror: (err) => {
              const msg = err?.message || 'Errore connessione Gemini Live API.';
              sendJson(clientWs, { type: 'error', message: msg });
            },
            onclose: (ev) => {
              session = null;
              if (!closedByClient) {
                sendJson(clientWs, {
                  type: 'closed',
                  code: ev?.code,
                  reason: ev?.reason || '',
                });
              }
            },
          },
        });

        if (closedByClient) {
          try {
            connected.close();
          } catch {
            // ignore
          }
          return;
        }
        session = connected;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Impossibile aprire la sessione vocale/video Gemini Live API.';
        sendJson(clientWs, { type: 'error', message: msg });
      } finally {
        isConnecting = false;
      }
    };

    clientWs.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'setup') {
        void connectGeminiLive(msg as unknown as LiveClientSetupPayload);
        return;
      }

      if (!session) return;

      try {
        if (type === 'realtimeInput') {
          const audio = msg.audio as { data?: unknown; mimeType?: unknown } | undefined;
          const video = msg.video as { data?: unknown; mimeType?: unknown } | undefined;

          if (audio && typeof audio.data === 'string' && audio.data.length > 0) {
            session.sendRealtimeInput({
              audio: {
                data: audio.data,
                mimeType:
                  typeof audio.mimeType === 'string' && audio.mimeType.startsWith('audio/pcm')
                    ? audio.mimeType
                    : 'audio/pcm;rate=16000',
              },
            });
          }
          if (video && typeof video.data === 'string' && video.data.length > 0) {
            session.sendRealtimeInput({
              video: {
                data: video.data,
                mimeType:
                  typeof video.mimeType === 'string' && video.mimeType.startsWith('image/')
                    ? video.mimeType
                    : 'image/jpeg',
              },
            });
          }
          return;
        }

        if (type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text.trim().slice(0, 1200) }] }],
            turnComplete: true,
          });
          return;
        }

        if (type === 'contextUpdate' && typeof msg.text === 'string' && msg.text.trim()) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text.trim().slice(0, 600) }] }],
            turnComplete: false,
          });
          return;
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        sendJson(clientWs, { type: 'error', message: `Errore invio Live API: ${errMsg}` });
      }
    });

    clientWs.on('close', () => {
      closedByClient = true;
      closeUpstream();
    });

    clientWs.on('error', () => {
      closedByClient = true;
      closeUpstream();
    });
  });

  return wss;
}
