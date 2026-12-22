import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ArHighlightBox,
  MaterialItem,
  PreferredSupplier,
  ProScanStepResponse,
  TechnicalFollowUpQuestion,
  TradeCategory,
} from '../types';
import { formatEuro } from '../utils/quoteMath';
import { preparePhotoFromFile } from '../utils/imagePrep';
import {
  LOW_VISIBILITY_MESSAGE,
  assessFrameQuality,
  isRunningInIframe,
} from '../utils/visionQuality';
import {
  decideSpeechRestart,
  isFatalSpeechError,
  isLikelyAiEcho,
} from '../utils/speechLogic';
import {
  formatGeminiApiError,
  mergeUniqueMaterialItems,
  stripDataUrlPrefix,
} from '../utils/geminiPayload';

interface ProScanLiveModalProps {
  isOpen: boolean;
  categoria: TradeCategory;
  preferredSupplier: PreferredSupplier;
  hourlyRate: number;
  markupPct: number;
  onClose: () => void;
  onCompleteCall: (result: {
    titolo: string;
    categoria: TradeCategory;
    materiali: MaterialItem[];
    oreManodopera: number;
    capturedFrames: Array<{ dataUrl: string; base64: string }>;
    transcriptSummary: string;
    arTags: string[];
  }) => Promise<void> | void;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function playArLockChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.11);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
    setTimeout(() => void ctx.close().catch(() => {}), 260);
  } catch {
    // Ignore audio context restrictions
  }
}

export function ProScanLiveModal({
  isOpen,
  categoria,
  preferredSupplier,
  hourlyRate,
  markupPct,
  onClose,
  onCompleteCall,
}: ProScanLiveModalProps) {
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'live' | 'photo' | 'error'>(
    'starting',
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [staticPhoto, setStaticPhoto] = useState<{ dataUrl: string; base64: string } | null>(null);

  const [isAudioReplyOn, setIsAudioReplyOn] = useState(true);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [isContinuousMicOn, setIsContinuousMicOn] = useState(false);
  const [isPttHeld, setIsPttHeld] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState<boolean>(true);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isDrawerExpanded, setIsDrawerExpanded] = useState(false);

  const [commandInput, setCommandInput] = useState('');
  const [lastAiReply, setLastAiReply] = useState<string>(
    'Inquadra l’impianto e tieni premuto per parlare, oppure tocca un punto sullo schermo.',
  );
  const [detectedElementName, setDetectedElementName] = useState<string>('');
  const [lowVisibilityWarning, setLowVisibilityWarning] = useState<string | null>(null);
  const [pendingTapMarker, setPendingTapMarker] = useState<{ xPct: number; yPct: number } | null>(
    null,
  );
  const [followUpQuestions, setFollowUpQuestions] = useState<TechnicalFollowUpQuestion[]>([]);
  const [transcriptHistory, setTranscriptHistory] = useState<string[]>([]);
  const [arBoxes, setArBoxes] = useState<ArHighlightBox[]>([]);
  const [capturedFrames, setCapturedFrames] = useState<Array<{ dataUrl: string; base64: string }>>(
    [],
  );
  const [receiptItems, setReceiptItems] = useState<MaterialItem[]>([]);
  const [totalLaborHours, setTotalLaborHours] = useState<number>(0);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hiddenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isContinuousMicRef = useRef(false);
  const isPttHeldRef = useRef(false);
  const isAiSpeakingRef = useRef(false);
  const lastAiReplyRef = useRef('');
  const pttBufferRef = useRef('');
  const sendFrameAndVoiceRef = useRef<
    ((
      spokenText: string,
      opts?: {
        mode?: 'voice_step' | 'inspect_tap';
        tapPoint?: { xPct: number; yPct: number };
        photoOverride?: { dataUrl: string; base64: string };
      },
    ) => Promise<void>) | null
  >(null);

  useEffect(() => {
    isContinuousMicRef.current = isContinuousMicOn;
  }, [isContinuousMicOn]);
  useEffect(() => {
    isPttHeldRef.current = isPttHeld;
  }, [isPttHeld]);
  useEffect(() => {
    isAiSpeakingRef.current = isAiSpeaking;
  }, [isAiSpeaking]);
  useEffect(() => {
    lastAiReplyRef.current = lastAiReply;
  }, [lastAiReply]);

  const stopCameraStream = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopSpeechRecognition = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors if already ended
      }
    }
  }, []);

  const startLiveCamera = useCallback(async () => {
    stopCameraStream();
    setStaticPhoto(null);
    setCameraError(null);
    setCameraStatus('starting');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraStatus('error');
      setCameraError(
        'Questo browser o ambiente non espone navigator.mediaDevices.getUserMedia. Apri l’app in una scheda esterna HTTPS oppure usa lo scatto foto reale qui sotto.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraStatus('live');
    } catch (err) {
      const errName = (err as { name?: string })?.name || '';
      const errMsg = err instanceof Error ? err.message : String(err);
      let friendlyDetail = `${errName ? `${errName}: ` : ''}${errMsg || 'Accesso alla fotocamera non riuscito.'}`;
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        friendlyDetail =
          'Permesso fotocamera negato dal browser o bloccato dall’iframe. Concedi il permesso oppure apri a schermo intero / usa lo scatto foto reale.';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        friendlyDetail =
          'Nessuna fotocamera posteriore trovata su questo dispositivo. Puoi comunque scattare o caricare una foto reale per l’analisi Gemini.';
      }
      setCameraStatus('error');
      setCameraError(friendlyDetail);
    }
  }, [stopCameraStream]);

  // Capture crisp frame from live <video> or static photo via hidden <canvas>
  const captureCurrentFrame = useCallback(
    async (
      tapPoint?: { xPct: number; yPct: number },
      photoOverride?: { dataUrl: string; base64: string },
    ): Promise<{
      dataUrl: string;
      base64: string;
      isUsable: boolean;
      qualityMessage: string;
    } | null> => {
      const canvas = hiddenCanvasRef.current || document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      const drawOverlayAndExport = (w: number, h: number) => {
        const imgData = ctx.getImageData(0, 0, w, h);
        const report = assessFrameQuality(imgData.data, w, h);
        const cleanDataUrl = canvas.toDataURL('image/jpeg', 0.84);
        const cleanBase64 = stripDataUrlPrefix(cleanDataUrl, 'image/jpeg').base64;

        let annotatedDataUrl = cleanDataUrl;
        if (tapPoint && report.isUsable) {
          const cx = (tapPoint.xPct / 100) * w;
          const cy = (tapPoint.yPct / 100) * h;
          ctx.save();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = Math.max(3, Math.round(Math.min(w, h) * 0.005));
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(18, Math.min(w, h) * 0.055), 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx - 14, cy);
          ctx.lineTo(cx + 14, cy);
          ctx.moveTo(cx, cy - 14);
          ctx.lineTo(cx, cy + 14);
          ctx.stroke();
          ctx.restore();
          annotatedDataUrl = canvas.toDataURL('image/jpeg', 0.84);
        }

        const finalBase64 = stripDataUrlPrefix(annotatedDataUrl, 'image/jpeg').base64;
        return {
          dataUrl: cleanDataUrl,
          base64: finalBase64 || cleanBase64,
          isUsable: report.isUsable,
          qualityMessage: report.message,
        };
      };

      const sourcePhoto = photoOverride || staticPhoto;
      if (cameraStatus === 'live' && videoRef.current && videoRef.current.videoWidth > 0 && !photoOverride) {
        const video = videoRef.current;
        const maxW = 1024;
        const scale = Math.min(1, maxW / Math.max(1, video.videoWidth));
        const w = Math.max(1, Math.round(video.videoWidth * scale));
        const h = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(video, 0, 0, w, h);
        return drawOverlayAndExport(w, h);
      }

      if (sourcePhoto) {
        return await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            const maxW = 1024;
            const naturalW = img.naturalWidth || img.width;
            const naturalH = img.naturalHeight || img.height;
            const scale = Math.min(1, maxW / Math.max(1, naturalW));
            const w = Math.max(1, Math.round(naturalW * scale));
            const h = Math.max(1, Math.round(naturalH * scale));
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(img, 0, 0, w, h);
            resolve(drawOverlayAndExport(w, h));
          };
          img.onerror = () => resolve(null);
          img.src = sourcePhoto.dataUrl;
        });
      }

      return null;
    },
    [cameraStatus, staticPhoto],
  );

  const speakItalianAndResumeMic = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean || !isAudioReplyOn) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

      // Pause continuous mic while AI speaks to prevent echo feedback loop
      if (isContinuousMicRef.current && !isPttHeldRef.current) {
        stopSpeechRecognition();
      }

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.lang = 'it-IT';
        utterance.rate = 1.05;
        utterance.onstart = () => {
          isAiSpeakingRef.current = true;
          setIsAiSpeaking(true);
        };
        const finishTts = () => {
          isAiSpeakingRef.current = false;
          setIsAiSpeaking(false);
          const decision = decideSpeechRestart({
            isVoiceActive: isContinuousMicRef.current,
            isAiSpeaking: false,
            isPushToTalkHeld: isPttHeldRef.current,
          });
          if (decision.action === 'restart') {
            restartTimerRef.current = setTimeout(() => {
              if (isContinuousMicRef.current && !isPttHeldRef.current && !isAiSpeakingRef.current) {
                startContinuousMicRef.current?.();
              }
            }, decision.delayMs);
          }
        };
        utterance.onend = finishTts;
        utterance.onerror = finishTts;
        window.speechSynthesis.speak(utterance);
      } catch {
        isAiSpeakingRef.current = false;
        setIsAiSpeaking(false);
      }
    },
    [isAudioReplyOn, stopSpeechRecognition],
  );

  const startContinuousMicRef = useRef<(() => void) | null>(null);

  const sendFrameAndVoiceToGemini = useCallback(
    async (
      spokenText: string,
      opts?: {
        mode?: 'voice_step' | 'inspect_tap';
        tapPoint?: { xPct: number; yPct: number };
        photoOverride?: { dataUrl: string; base64: string };
      },
    ) => {
      const scanMode = opts?.mode ?? 'voice_step';
      const clean = spokenText.trim();

      setIsProcessing(true);
      setErrorNotice(null);
      setLowVisibilityWarning(null);

      try {
        const frame = await captureCurrentFrame(opts?.tapPoint, opts?.photoOverride);

        if (!frame && !clean) {
          setErrorNotice(
            'Nessun fotogramma disponibile. Attiva la fotocamera live o scatta una foto reale.',
          );
          return;
        }

        if (frame && !frame.isUsable) {
          setLowVisibilityWarning(LOW_VISIBILITY_MESSAGE);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(LOW_VISIBILITY_MESSAGE);
          speakItalianAndResumeMic(LOW_VISIBILITY_MESSAGE);
          if (clean) {
            setTranscriptHistory((prev) => [...prev, clean]);
          }
          return;
        }

        if (frame) {
          setCapturedFrames((prev) => [{ dataUrl: frame.dataUrl, base64: frame.base64 }, ...prev.slice(0, 2)]);
        }
        if (clean) {
          setTranscriptHistory((prev) => [...prev, clean]);
        }

        const res = await fetch('/api/pro-scan-step', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: scanMode,
            tapPoint: opts?.tapPoint,
            transcript: clean,
            categoria,
            fornitorePreferito: preferredSupplier,
            tariffaOraria: hourlyRate,
            ricaricoPercentuale: markupPct,
            imageBase64: frame?.base64 || '',
            imageMimeType: 'image/jpeg',
            existingItemNames: receiptItems.map((i) => i.nome),
            conversationHistory: transcriptHistory.slice(-6),
          }),
        });

        const contentType = res.headers.get('content-type') || '';
        const rawBody = contentType.includes('application/json') ? await res.json() : await res.text();
        if (!res.ok) {
          const rawMsg =
            typeof rawBody === 'object' && rawBody && 'error' in rawBody
              ? String((rawBody as { error?: unknown }).error)
              : String(rawBody || res.statusText);
          throw new Error(formatGeminiApiError(res.status, rawMsg));
        }

        const stepRes = rawBody as ProScanStepResponse;

        if (stepRes.visibilityStatus && stepRes.visibilityStatus !== 'clear') {
          setLowVisibilityWarning(LOW_VISIBILITY_MESSAGE);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(LOW_VISIBILITY_MESSAGE);
          speakItalianAndResumeMic(LOW_VISIBILITY_MESSAGE);
          return;
        }

        if (stepRes.detectedElement?.trim()) {
          setDetectedElementName(stepRes.detectedElement.trim());
        }

        if (stepRes.arBox) {
          const aiBox: ArHighlightBox = {
            ...stepRes.arBox,
            label:
              stepRes.arBox.label?.trim() ||
              (stepRes.detectedElement ? `Rilevato: ${stepRes.detectedElement}` : 'Elemento rilevato'),
            id: `ai-${Date.now()}`,
            tone: 'emerald',
          };
          setArBoxes((prev) => [...prev.slice(-2), aiBox]);
        }

        if (Array.isArray(stepRes.followUpQuestions) && stepRes.followUpQuestions.length > 0) {
          setFollowUpQuestions(stepRes.followUpQuestions.slice(0, 2));
        } else if (stepRes.readyToQuote) {
          setFollowUpQuestions([]);
        }

        if (Array.isArray(stepRes.addedItems) && stepRes.addedItems.length > 0) {
          setReceiptItems((prev) => mergeUniqueMaterialItems(prev, stepRes.addedItems, 'ps').items);
          const addedHours = stepRes.addedItems.reduce(
            (sum, item) => sum + (Number(item.oreManodopera) || 0),
            0,
          );
          if (addedHours > 0) {
            setTotalLaborHours((prev) => Math.round((prev + addedHours) * 10) / 10);
          }
        }

        if (stepRes.spokenReply?.trim()) {
          setLastAiReply(stepRes.spokenReply.trim());
          speakItalianAndResumeMic(stepRes.spokenReply.trim());
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Errore di comunicazione con Gemini.';
        setErrorNotice(msg);
        setLastAiReply(msg);
      } finally {
        setIsProcessing(false);
        setPendingTapMarker(null);
      }
    },
    [
      captureCurrentFrame,
      categoria,
      hourlyRate,
      markupPct,
      preferredSupplier,
      receiptItems,
      speakItalianAndResumeMic,
      transcriptHistory,
    ],
  );

  useEffect(() => {
    sendFrameAndVoiceRef.current = sendFrameAndVoiceToGemini;
  }, [sendFrameAndVoiceToGemini]);

  const startContinuousMic = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setIsContinuousMicOn(false);
      setMicError('Riconoscimento vocale del browser non supportato. Usa il campo testo / dettatura tastiera.');
      return;
    }

    stopSpeechRecognition();
    setMicError(null);

    try {
      const rec = new Ctor();
      rec.lang = 'it-IT';
      rec.continuous = false; // Safari iOS reliability: handle restart manually
      rec.interimResults = true;

      let latestFinal = '';

      rec.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalChunk += ` ${text}`;
          } else {
            interim += ` ${text}`;
          }
        }
        const combinedInterim = (finalChunk || interim).trim();
        setLiveTranscript(combinedInterim);
        if (finalChunk.trim()) {
          latestFinal = finalChunk.trim();
        }
      };

      rec.onerror = (event) => {
        if (isFatalSpeechError(event.error)) {
          setIsContinuousMicOn(false);
          isContinuousMicRef.current = false;
          setMicError(
            `Errore microfono (${event.error}): verifica i permessi microfono del browser.`,
          );
          stopSpeechRecognition();
        }
      };

      rec.onend = () => {
        const spoken = latestFinal.trim();
        setLiveTranscript('');
        if (spoken && !isLikelyAiEcho(spoken, lastAiReplyRef.current)) {
          void sendFrameAndVoiceRef.current?.(spoken, { mode: 'voice_step' });
          return;
        }
        const decision = decideSpeechRestart({
          isVoiceActive: isContinuousMicRef.current,
          isAiSpeaking: isAiSpeakingRef.current,
          isPushToTalkHeld: isPttHeldRef.current,
        });
        if (decision.action === 'restart') {
          restartTimerRef.current = setTimeout(() => {
            if (isContinuousMicRef.current && !isAiSpeakingRef.current && !isPttHeldRef.current) {
              startContinuousMicRef.current?.();
            }
          }, decision.delayMs);
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile avviare il microfono.';
      setMicError(msg);
      setIsContinuousMicOn(false);
    }
  }, [stopSpeechRecognition]);

  useEffect(() => {
    startContinuousMicRef.current = startContinuousMic;
  }, [startContinuousMic]);

  const handleToggleContinuousMic = () => {
    if (isContinuousMicOn) {
      setIsContinuousMicOn(false);
      isContinuousMicRef.current = false;
      setLiveTranscript('');
      stopSpeechRecognition();
    } else {
      setMicError(null);
      setIsContinuousMicOn(true);
      isContinuousMicRef.current = true;
      startContinuousMic();
    }
  };

  const handlePttStart = () => {
    if (isProcessing || isFinalizing) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setMicError('Microfono browser non disponibile: scrivi o detta nella barra in basso.');
      return;
    }

    stopSpeechRecognition();
    setMicError(null);
    pttBufferRef.current = '';
    setLiveTranscript('Ascolto in corso...');
    setIsPttHeld(true);
    isPttHeldRef.current = true;

    try {
      const rec = new Ctor();
      rec.lang = 'it-IT';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event) => {
        let buffer = '';
        for (let i = 0; i < event.results.length; i++) {
          buffer += ` ${event.results[i][0]?.transcript || ''}`;
        }
        pttBufferRef.current = buffer.trim();
        setLiveTranscript(pttBufferRef.current || 'Ascolto in corso...');
      };
      rec.onerror = (event) => {
        if (isFatalSpeechError(event.error)) {
          setMicError(`Errore microfono (${event.error}): controlla i permessi del browser.`);
        }
      };
      rec.onend = () => {
        // PTT completion is handled on release or stop
      };
      recognitionRef.current = rec;
      rec.start();
    } catch (err) {
      setIsPttHeld(false);
      isPttHeldRef.current = false;
      setLiveTranscript('');
      setMicError(err instanceof Error ? err.message : 'Microfono non avviabile.');
    }
  };

  const handlePttEnd = () => {
    if (!isPttHeldRef.current) return;
    setIsPttHeld(false);
    isPttHeldRef.current = false;

    const spokenText = pttBufferRef.current.trim();
    pttBufferRef.current = '';
    setLiveTranscript('');
    stopSpeechRecognition();

    // Always capture the exact live video frame right when the button is released!
    void sendFrameAndVoiceToGemini(spokenText, {
      mode: spokenText ? 'voice_step' : 'inspect_tap',
      tapPoint: spokenText ? undefined : { xPct: 50, yPct: 50 },
    });
  };

  // Lifecycle: open modal -> reset state & start live rear camera
  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      stopSpeechRecognition();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    setArBoxes([]);
    setCapturedFrames([]);
    setTranscriptHistory([]);
    setReceiptItems([]);
    setTotalLaborHours(0);
    setIsProcessing(false);
    setIsFinalizing(false);
    setIsDrawerExpanded(false);
    setErrorNotice(null);
    setMicError(null);
    setDetectedElementName('');
    setLowVisibilityWarning(null);
    setPendingTapMarker(null);
    setFollowUpQuestions([]);
    setCommandInput('');
    setIsContinuousMicOn(false);
    isContinuousMicRef.current = false;
    setIsPttHeld(false);
    isPttHeldRef.current = false;
    setLiveTranscript('');
    setLastAiReply(
      'Inquadra l’impianto e tieni premuto per parlare, oppure tocca un punto sullo schermo.',
    );

    void startLiveCamera();

    return () => {
      stopCameraStream();
      stopSpeechRecognition();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsAiSpeaking(false);
    };
  }, [isOpen, startLiveCamera, stopCameraStream, stopSpeechRecognition]);

  const handleFallbackPhotoFile = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorNotice(null);
    try {
      const prepared = await preparePhotoFromFile(fileList[0]);
      stopCameraStream();
      const photoObj = { dataUrl: prepared.previewUrl, base64: prepared.dataBase64 };
      setStaticPhoto(photoObj);
      setCameraStatus('photo');
      setCameraError(null);
      setArBoxes([]);
      setDetectedElementName('');
      setPendingTapMarker({ xPct: 50, yPct: 50 });
      void sendFrameAndVoiceToGemini('', {
        mode: 'inspect_tap',
        tapPoint: { xPct: 50, yPct: 50 },
        photoOverride: photoObj,
      });
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Impossibile leggere il file immagine.',
      );
    }
  };

  const handleViewportTap = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-hud-overlay="true"]')) return;
    if (isProcessing || (cameraStatus !== 'live' && cameraStatus !== 'photo')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.min(92, Math.max(8, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const yPct = Math.min(82, Math.max(12, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));

    if (isAudioReplyOn) playArLockChime();
    setPendingTapMarker({ xPct, yPct });
    setLastAiReply('Invio fotogramma reale a Gemini...');
    void sendFrameAndVoiceToGemini('', {
      mode: 'inspect_tap',
      tapPoint: { xPct, yPct },
    });
  };

  const handleSubmitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd || isProcessing || isFinalizing) return;
    setCommandInput('');
    void sendFrameAndVoiceToGemini(cmd, { mode: 'voice_step' });
  };

  const handleFinishCall = async () => {
    if (isFinalizing) return;
    setErrorNotice(null);
    setIsFinalizing(true);
    try {
      let framesToUse = capturedFrames.slice(0, 3);
      if (framesToUse.length === 0 && (cameraStatus === 'live' || cameraStatus === 'photo')) {
        const snap = await captureCurrentFrame();
        if (snap && snap.isUsable) {
          framesToUse = [{ dataUrl: snap.dataUrl, base64: snap.base64 }];
        }
      }

      const primaryTitle =
        detectedElementName || `Sopralluogo ${categoria}`;

      await onCompleteCall({
        titolo: primaryTitle,
        categoria,
        materiali: receiptItems,
        oreManodopera: totalLaborHours > 0 ? totalLaborHours : 0,
        capturedFrames: framesToUse,
        transcriptSummary: transcriptHistory.join('\n'),
        arTags: arBoxes.map((b) => b.label),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Impossibile completare il preventivo tramite Gemini.';
      setErrorNotice(msg);
      setIsDrawerExpanded(true);
    } finally {
      setIsFinalizing(false);
    }
  };

  const liveTotalMaterials = useMemo(() => {
    const net = receiptItems.reduce((acc, i) => acc + i.quantita * i.prezzoUnitario, 0);
    return net * (1 + markupPct / 100);
  }, [receiptItems, markupPct]);

  const liveTotalEstimate = useMemo(
    () => liveTotalMaterials + totalLaborHours * hourlyRate,
    [liveTotalMaterials, totalLaborHours, hourlyRate],
  );

  if (!isOpen) return null;

  const statusBadge = isFinalizing
    ? { label: 'GEMINI...', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' }
    : isAiSpeaking
      ? { label: 'AI PARLA', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' }
      : isProcessing
        ? { label: 'ANALISI LIVE', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' }
        : cameraStatus === 'live'
          ? { label: 'VIDEO LIVE', dot: 'bg-emerald-400 animate-pulse', text: 'text-emerald-300' }
          : cameraStatus === 'photo'
            ? { label: 'FOTO REALE', dot: 'bg-amber-400', text: 'text-amber-200' }
            : { label: 'PRO SCAN', dot: 'bg-zinc-400', text: 'text-zinc-200' };

  const inIframe = isRunningInIframe();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PRO SCAN LIVE Assistente Video Gemini"
      data-testid="pro-scan-live-modal"
      className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-[#050507] text-zinc-100"
    >
      {/* Hidden canvas for real video-frame extraction */}
      <canvas ref={hiddenCanvasRef} className="hidden" aria-hidden="true" />

      {/* Fallback real photo inputs (only used if camera stream is unavailable or user wants a shot) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Scatta foto reale con fotocamera"
        data-testid="pro-scan-fallback-camera-input"
        onChange={(e) => {
          void handleFallbackPhotoFile(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        aria-label="Carica foto reale dalla galleria"
        onChange={(e) => {
          void handleFallbackPhotoFile(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* FULL-SCREEN LIVE VIDEO / REAL PHOTO VIEWPORT */}
      <div
        data-testid="pro-scan-viewport"
        onPointerDown={handleViewportTap}
        className="absolute inset-0 h-full w-full cursor-crosshair select-none touch-none bg-black"
      >
        <video
          ref={videoRef}
          data-testid="pro-scan-live-video"
          playsInline
          autoPlay
          muted
          className={`h-full w-full object-cover pointer-events-none ${
            cameraStatus === 'live' ? 'block' : 'hidden'
          }`}
        />

        {cameraStatus === 'photo' && staticPhoto && (
          <img
            src={staticPhoto.dataUrl}
            alt="Foto reale acquisita per analisi Gemini"
            data-testid="pro-scan-real-photo"
            className="h-full w-full object-contain pointer-events-none"
          />
        )}

        {/* Starting live camera state */}
        {cameraStatus === 'starting' && (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-amber-400" aria-hidden="true" />
            <p className="text-sm font-semibold text-zinc-200">
              Avvio fotocamera posteriore in diretta...
            </p>
            <p className="text-xs text-zinc-500">
              Concedi l’accesso a fotocamera per lo streaming live verso Gemini.
            </p>
          </div>
        )}

        {/* Honest camera error state (zero fake video / zero simulated scene) */}
        {cameraStatus === 'error' && (
          <div
            data-testid="pro-scan-camera-error"
            className="flex h-full w-full flex-col items-center justify-center px-5 pt-14 pb-24 text-center"
          >
            <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-[#121215] p-5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15">
                <Video className="h-6 w-6 text-amber-400" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-bold text-zinc-100">
                  Streaming video live non disponibile
                </h2>
                <p className="text-xs leading-relaxed text-zinc-300">
                  {cameraError}
                </p>
                {inIframe && (
                  <p className="text-[11px] text-amber-300/90">
                    Sei dentro un’anteprima iframe: su browser mobili i permessi live possono essere bloccati finché non apri l’URL diretto in una scheda esterna.
                  </p>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void startLiveCamera()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-amber-500/60 bg-amber-500/15 px-4 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Riprova Fotocamera Live
                </button>
                <button
                  type="button"
                  data-testid="pro-scan-fallback-camera-btn"
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-extrabold text-zinc-950 hover:bg-amber-400"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Scatta Foto Reale (Invia a Gemini)
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-[#18181b] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-amber-500/60"
                >
                  <ImagePlus className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  Carica Foto dalla Galleria
                </button>
              </div>
            </div>
          </div>
        )}

        {/* AR Brackets & Laser Line on active stream/photo */}
        {(cameraStatus === 'live' || cameraStatus === 'photo') && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/65 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/85 to-transparent" />

            <div
              data-testid="pro-scan-hud"
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-4 top-16 bottom-[36dvh]"
            >
              <div className="absolute left-0 top-0 h-6 w-6 border-l-2 border-t-2 border-amber-400/75" />
              <div className="absolute right-0 top-0 h-6 w-6 border-r-2 border-t-2 border-amber-400/75" />
              <div className="absolute bottom-0 left-0 h-6 w-6 border-b-2 border-l-2 border-amber-400/75" />
              <div className="absolute bottom-0 right-0 h-6 w-6 border-b-2 border-r-2 border-amber-400/75" />
              {isProcessing && (
                <div className="animate-forge-laser absolute inset-x-2 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-400 to-transparent" />
              )}
            </div>

            {pendingTapMarker && (
              <div
                data-testid="tap-inspect-marker"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${pendingTapMarker.xPct}%`, top: `${pendingTapMarker.yPct}%` }}
              >
                <span className="absolute inset-0 flex h-12 w-12 animate-ping items-center justify-center rounded-full border-2 border-amber-400 bg-amber-500/20" />
                <span className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-amber-400 bg-black/50">
                  <Loader2 className="h-5 w-5 animate-spin text-amber-400" aria-hidden="true" />
                </span>
              </div>
            )}

            {arBoxes.map((box, index) => (
              <div
                key={box.id ?? `ar-${index}`}
                data-testid={index === arBoxes.length - 1 ? 'ar-highlight-box' : 'ar-highlight-secondary'}
                className="pointer-events-none absolute rounded-xl border-2 border-emerald-400 bg-emerald-500/15 shadow-[0_0_24px_rgba(16,185,129,0.35)]"
                style={{
                  left: `${Math.min(76, Math.max(4, box.xPct))}%`,
                  top: `${Math.min(58, Math.max(12, box.yPct))}%`,
                  width: `${Math.min(88, Math.max(16, box.widthPct))}%`,
                  height: `${Math.min(50, Math.max(16, box.heightPct))}%`,
                }}
              >
                <div className="absolute bottom-2 left-2 inline-flex max-w-[92%] items-center gap-1 rounded-md bg-emerald-400 px-2 py-0.5 text-[11px] font-bold text-zinc-950 shadow">
                  <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{box.label}</span>
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {/* CLEAN TOP BAR */}
      <header
        data-hud-overlay="true"
        className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-black/55 px-3 py-2 backdrop-blur-md pt-[max(0.5rem,env(safe-area-inset-top))]"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            data-testid="pro-scan-status-pill"
            className={`inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-bold tracking-wide whitespace-nowrap ${statusBadge.text}`}
          >
            <span className={`h-2 w-2 rounded-full ${statusBadge.dot}`} aria-hidden="true" />
            {statusBadge.label}
          </span>
          {cameraStatus === 'photo' && (
            <button
              type="button"
              onClick={() => void startLiveCamera()}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-300 whitespace-nowrap"
            >
              <Video className="h-3 w-3" aria-hidden="true" />
              Live
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            data-testid="live-receipt-total"
            className="rounded-full bg-black/65 px-2.5 py-1 font-mono text-sm font-bold text-amber-400 tabular-nums"
          >
            {formatEuro(liveTotalEstimate)}
          </span>
          <button
            type="button"
            onClick={() => {
              if (isAudioReplyOn && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
              }
              setIsAudioReplyOn((v) => !v);
            }}
            aria-label={isAudioReplyOn ? 'Disattiva voce AI' : 'Attiva voce AI'}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-zinc-200 hover:text-amber-400"
          >
            {isAudioReplyOn ? (
              <Volume2 className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi PRO SCAN LIVE"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-zinc-200 hover:text-red-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* FLOATING LIVE VOICE + FOLLOW-UP DOCK */}
      {(cameraStatus === 'live' || cameraStatus === 'photo') && !isDrawerExpanded && (
        <div
          data-hud-overlay="true"
          className="absolute inset-x-3 bottom-[calc(min(22dvh,108px)+0.5rem)] z-20 mx-auto max-w-2xl space-y-1.5"
        >
          {followUpQuestions.length > 0 && (() => {
            const activeFq = followUpQuestions[0];
            return (
              <div
                data-testid="expert-followup-pills"
                className="rounded-2xl border border-amber-500/45 bg-black/80 px-3 py-2 backdrop-blur-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-[11px] font-bold leading-snug text-amber-300 line-clamp-2">
                    {activeFq.question}
                  </p>
                  <button
                    type="button"
                    aria-label="Chiudi domanda tecnica"
                    onClick={() => setFollowUpQuestions([])}
                    className="shrink-0 rounded-md p-0.5 text-zinc-400 hover:text-zinc-100"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
                  {activeFq.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={isProcessing || isFinalizing}
                      onClick={() =>
                        void sendFrameAndVoiceToGemini(`${activeFq.question} → ${opt}`, {
                          mode: 'voice_step',
                        })
                      }
                      className="shrink-0 whitespace-nowrap rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-50"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Push-to-Talk + Continuous Mic + Live Text Fallback */}
          <div className="space-y-1.5 rounded-2xl border border-white/15 bg-black/80 px-3 py-2 backdrop-blur-md">
            {(liveTranscript || micError) && (
              <p className={`text-[11px] font-medium truncate ${micError ? 'text-red-300' : 'text-emerald-300'}`}>
                {micError || `“${liveTranscript}”`}
              </p>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="pro-scan-ptt-btn"
                disabled={isProcessing || isFinalizing}
                onPointerDown={handlePttStart}
                onPointerUp={handlePttEnd}
                onPointerCancel={handlePttEnd}
                onPointerLeave={() => {
                  if (isPttHeldRef.current) handlePttEnd();
                }}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-3 text-xs font-extrabold uppercase tracking-wide transition-colors select-none touch-none ${
                  isPttHeld
                    ? 'bg-red-500 text-white shadow-[0_0_24px_rgba(239,68,68,0.5)]'
                    : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                } disabled:opacity-50`}
              >
                <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {isPttHeld ? 'Rilascia per inviare frame' : 'Tieni premuto per parlare'}
                </span>
              </button>

              <button
                type="button"
                data-testid="pro-scan-continuous-mic-btn"
                aria-pressed={isContinuousMicOn}
                aria-label={isContinuousMicOn ? 'Disattiva microfono continuo' : 'Attiva microfono continuo'}
                disabled={!speechSupported || isProcessing || isFinalizing}
                onClick={handleToggleContinuousMic}
                className={`inline-flex h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-bold transition-colors ${
                  isContinuousMicOn
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400'
                } disabled:opacity-40`}
              >
                {isContinuousMicOn ? (
                  <Mic className="h-4 w-4 animate-pulse" aria-hidden="true" />
                ) : (
                  <MicOff className="h-4 w-4" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {isContinuousMicOn ? 'Continuo ON' : 'Mic Continuo'}
                </span>
              </button>
            </div>

            <form onSubmit={handleSubmitCommand} className="flex items-center gap-1.5">
              <input
                type="text"
                enterKeyHint="send"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Oppure scrivi / detta domanda sul fotogramma..."
                aria-label="Domanda tecnica sul fotogramma live"
                className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/20 bg-zinc-950/90 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isProcessing || isFinalizing || !commandInput.trim()}
                aria-label="Invia fotogramma e domanda a Gemini"
                className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-amber-400 hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-40"
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* COMPACT BOTTOM RECEIPT & ERROR DRAWER */}
      <section
        data-hud-overlay="true"
        data-testid="pro-scan-bottom-drawer"
        className={`absolute inset-x-0 bottom-0 z-20 flex flex-col border-t border-white/15 bg-black/80 backdrop-blur-lg transition-all duration-300 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${
          isDrawerExpanded ? 'max-h-[72dvh]' : 'max-h-[22dvh]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1.5 sm:px-5">
          <div className="min-w-0 flex-1">
            {errorNotice ? (
              <p
                data-testid="pro-scan-real-error"
                className="flex items-center gap-1.5 truncate text-xs font-semibold text-red-300"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                <span className="truncate">{errorNotice}</span>
              </p>
            ) : lowVisibilityWarning ? (
              <p
                data-testid="low-visibility-warning"
                className="flex items-center gap-1.5 truncate text-xs font-semibold text-amber-300"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                <span className="truncate">{lowVisibilityWarning}</span>
              </p>
            ) : detectedElementName ? (
              <p data-testid="detected-element-text" className="truncate text-xs text-emerald-300">
                <span className="font-bold">Rilevato:</span> {detectedElementName}
              </p>
            ) : (
              <p data-testid="pro-scan-ai-reply" className="truncate text-xs text-zinc-200">
                {lastAiReply}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsDrawerExpanded((v) => !v)}
            aria-expanded={isDrawerExpanded}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-zinc-100 hover:border-amber-400/60"
          >
            {isDrawerExpanded ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                Riduci
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                Voci ({receiptItems.length})
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 px-3 pb-2 sm:px-5">
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-[11px] font-bold text-zinc-200 hover:border-amber-500/60 whitespace-nowrap sm:text-xs"
          >
            <Camera className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span className="truncate">Scatta Foto</span>
          </button>

          <button
            type="button"
            disabled={isFinalizing || (capturedFrames.length === 0 && receiptItems.length === 0 && transcriptHistory.length === 0 && cameraStatus !== 'live' && cameraStatus !== 'photo')}
            onClick={() => void handleFinishCall()}
            className="inline-flex h-11 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-[11px] font-extrabold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap sm:text-xs"
          >
            {isFinalizing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Generazione...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Genera Preventivo</span>
              </>
            )}
          </button>
        </div>

        {isDrawerExpanded && (
          <div className="space-y-3 overflow-y-auto border-t border-white/10 px-3 py-3 sm:px-5">
            {errorNotice && (
              <div className="rounded-xl border border-red-500/40 bg-red-950/35 p-3 text-xs leading-relaxed text-red-200">
                <strong className="font-bold text-red-300">Errore tecnico reale: </strong>
                {errorNotice}
              </div>
            )}

            <div className="rounded-xl border border-white/10 bg-black/50 p-3">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                <span>Voci Reali Rilevate ({receiptItems.length})</span>
                <span className="font-mono text-amber-400">{formatEuro(liveTotalEstimate)}</span>
              </div>
              {receiptItems.length === 0 ? (
                <p className="mt-1.5 text-xs text-zinc-400">
                  Nessuna voce aggiunta finora. Parla o tocca l’elemento inquadrato per farlo analizzare da Gemini 2.5 Flash.
                </p>
              ) : (
                <div className="mt-2 space-y-1.5 text-xs">
                  {receiptItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-zinc-200">
                      <span className="min-w-0 truncate">
                        {item.nome} ({item.quantita} {item.unita})
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono tabular-nums text-zinc-300">
                          {formatEuro(item.quantita * item.prezzoUnitario)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Rimuovi ${item.nome}`}
                          onClick={() =>
                            setReceiptItems((prev) => prev.filter((i) => i.id !== item.id))
                          }
                          className="rounded p-1 text-zinc-400 hover:bg-red-950 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {totalLaborHours > 0 && (
                    <div className="flex items-center justify-between border-t border-white/10 pt-1 text-zinc-400">
                      <span>Manodopera ({totalLaborHours}h)</span>
                      <span className="font-mono tabular-nums">
                        {formatEuro(totalLaborHours * hourlyRate)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {lastAiReply && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-xs leading-relaxed text-zinc-300">
                <span className="font-bold text-amber-400">Ultima risposta Gemini: </span>
                {lastAiReply}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
