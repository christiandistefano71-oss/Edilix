import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ArHighlightBox,
  MaterialItem,
  PreferredSupplier,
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
  LIVE_FRAME_JPEG_QUALITY,
  LIVE_FRAME_MAX_WIDTH,
  computeCompressedDimensions,
  mergeUniqueMaterialItems,
  pickBestItalianVoice,
  stripDataUrlPrefix,
} from '../utils/geminiPayload';
import { runProScanStep } from '../utils/geminiClient';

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

function AmberSoundwave({ state }: { state: 'listening' | 'thinking' | 'speaking' | 'muted' }) {
  const heights =
    state === 'speaking'
      ? ['h-3', 'h-6', 'h-5', 'h-7', 'h-4']
      : state === 'listening'
        ? ['h-2.5', 'h-5', 'h-3.5', 'h-6', 'h-3']
        : state === 'thinking'
          ? ['h-2', 'h-3.5', 'h-2', 'h-3.5', 'h-2']
          : ['h-1.5', 'h-1.5', 'h-1.5', 'h-1.5', 'h-1.5'];

  const colorClass =
    state === 'muted'
      ? 'bg-zinc-600'
      : state === 'speaking'
        ? 'bg-emerald-400'
        : state === 'thinking'
          ? 'bg-amber-300'
          : 'bg-amber-400';

  return (
    <span
      data-testid="voice-soundwave"
      aria-hidden="true"
      className="inline-flex h-7 items-center gap-[3px]"
    >
      {heights.map((hClass, idx) => (
        <span
          key={idx}
          className={`w-[3px] rounded-full transition-all duration-300 ${hClass} ${colorClass} ${
            state === 'muted' ? '' : 'animate-pulse'
          }`}
          style={state === 'muted' ? undefined : { animationDelay: `${idx * 110}ms` }}
        />
      ))}
    </span>
  );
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

  // Hands-free ChatGPT Voice call state
  const [isMicEnabled, setIsMicEnabled] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [isAudioReplyOn, setIsAudioReplyOn] = useState(true);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState<boolean>(true);
  const [showTextBar, setShowTextBar] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isDrawerExpanded, setIsDrawerExpanded] = useState(false);

  const [commandInput, setCommandInput] = useState('');
  const [lastAiReply, setLastAiReply] = useState<string>(
    'In ascolto... inquadra la stanza o il guasto e parlami pure a mani libere.',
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
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isOpenRef = useRef(false);
  const isMicEnabledRef = useRef(true);
  const isAiSpeakingRef = useRef(false);
  const isProcessingRef = useRef(false);
  const lastAiReplyRef = useRef('');
  const startListeningRef = useRef<(() => void) | null>(null);
  const sendTurnRef = useRef<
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
    isOpenRef.current = isOpen;
  }, [isOpen]);
  useEffect(() => {
    isMicEnabledRef.current = isMicEnabled;
  }, [isMicEnabled]);
  useEffect(() => {
    isAiSpeakingRef.current = isAiSpeaking;
  }, [isAiSpeaking]);
  useEffect(() => {
    isProcessingRef.current = isProcessing;
  }, [isProcessing]);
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
        // Ignore already-stopped recognition
      }
    }
    setIsListening(false);
  }, []);

  const scheduleMicRestart = useCallback((delayOverride?: number) => {
    if (!isOpenRef.current || !isMicEnabledRef.current || isAiSpeakingRef.current || isProcessingRef.current) {
      return;
    }
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
    }
    const decision = decideSpeechRestart({
      isVoiceActive: isMicEnabledRef.current,
      isAiSpeaking: isAiSpeakingRef.current,
      isPushToTalkHeld: false,
    });
    if (decision.action === 'restart') {
      restartTimerRef.current = setTimeout(() => {
        if (
          isOpenRef.current &&
          isMicEnabledRef.current &&
          !isAiSpeakingRef.current &&
          !isProcessingRef.current
        ) {
          startListeningRef.current?.();
        }
      }, delayOverride ?? decision.delayMs);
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
        'Questo browser o ambiente non espone navigator.mediaDevices.getUserMedia. Apri l’URL diretto in HTTPS oppure scatta una foto reale qui sotto.',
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
      let friendly = `${errName ? `${errName}: ` : ''}${errMsg || 'Accesso fotocamera non riuscito.'}`;
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        friendly =
          'Permesso fotocamera negato o bloccato dall’iframe. Concedi il permesso oppure scatta una foto reale per continuare la chiamata vocale.';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        friendly =
          'Nessuna fotocamera posteriore rilevata su questo dispositivo. Puoi scattare o caricare una foto reale e parlarne in chiamata.';
      }
      setCameraStatus('error');
      setCameraError(friendly);
    }
  }, [stopCameraStream]);

  // Compresses current live <video> frame (or static photo) to lightweight JPEG (max 800px, quality 0.7)
  const captureCompressedFrame = useCallback(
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

      const exportCanvas = (w: number, h: number) => {
        const imgData = ctx.getImageData(0, 0, w, h);
        const report = assessFrameQuality(imgData.data, w, h);
        const cleanDataUrl = canvas.toDataURL('image/jpeg', LIVE_FRAME_JPEG_QUALITY);
        const cleanBase64 = stripDataUrlPrefix(cleanDataUrl, 'image/jpeg').base64;

        let annotatedDataUrl = cleanDataUrl;
        if (tapPoint && report.isUsable) {
          const cx = (tapPoint.xPct / 100) * w;
          const cy = (tapPoint.yPct / 100) * h;
          ctx.save();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = Math.max(2, Math.round(Math.min(w, h) * 0.006));
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(16, Math.min(w, h) * 0.055), 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx - 12, cy);
          ctx.lineTo(cx + 12, cy);
          ctx.moveTo(cx, cy - 12);
          ctx.lineTo(cx, cy + 12);
          ctx.stroke();
          ctx.restore();
          annotatedDataUrl = canvas.toDataURL('image/jpeg', LIVE_FRAME_JPEG_QUALITY);
        }

        return {
          dataUrl: cleanDataUrl,
          base64: stripDataUrlPrefix(annotatedDataUrl, 'image/jpeg').base64 || cleanBase64,
          isUsable: report.isUsable,
          qualityMessage: report.message,
        };
      };

      const sourcePhoto = photoOverride || staticPhoto;
      if (cameraStatus === 'live' && videoRef.current && videoRef.current.videoWidth > 0 && !photoOverride) {
        const v = videoRef.current;
        const { width, height } = computeCompressedDimensions(
          v.videoWidth,
          v.videoHeight,
          LIVE_FRAME_MAX_WIDTH,
        );
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(v, 0, 0, width, height);
        return exportCanvas(width, height);
      }

      if (sourcePhoto) {
        return await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            const { width, height } = computeCompressedDimensions(
              img.naturalWidth || img.width,
              img.naturalHeight || img.height,
              LIVE_FRAME_MAX_WIDTH,
            );
            canvas.width = width;
            canvas.height = height;
            ctx.drawImage(img, 0, 0, width, height);
            resolve(exportCanvas(width, height));
          };
          img.onerror = () => resolve(null);
          img.src = sourcePhoto.dataUrl;
        });
      }

      return null;
    },
    [cameraStatus, staticPhoto],
  );

  // Speak naturally in Italian, pausing mic during playback and auto-resuming immediately onend
  const speakItalianAndResume = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) {
        scheduleMicRestart(180);
        return;
      }
      if (!isAudioReplyOn || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        scheduleMicRestart(250);
        return;
      }

      stopSpeechRecognition();

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.lang = 'it-IT';
        utterance.rate = 1.03;
        utterance.pitch = 1.0;

        const bestVoice = pickBestItalianVoice(window.speechSynthesis.getVoices());
        if (bestVoice) utterance.voice = bestVoice;

        utterance.onstart = () => {
          isAiSpeakingRef.current = true;
          setIsAiSpeaking(true);
        };

        const resumeAfterSpeech = () => {
          isAiSpeakingRef.current = false;
          setIsAiSpeaking(false);
          scheduleMicRestart(180);
        };

        utterance.onend = resumeAfterSpeech;
        utterance.onerror = resumeAfterSpeech;
        window.speechSynthesis.speak(utterance);
      } catch {
        isAiSpeakingRef.current = false;
        setIsAiSpeaking(false);
        scheduleMicRestart(200);
      }
    },
    [isAudioReplyOn, scheduleMicRestart, stopSpeechRecognition],
  );

  const sendTurnToDirector = useCallback(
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

      stopSpeechRecognition();
      setIsProcessing(true);
      isProcessingRef.current = true;
      setErrorNotice(null);
      setLowVisibilityWarning(null);

      try {
        const frame = await captureCompressedFrame(opts?.tapPoint, opts?.photoOverride);

        if (!frame && !clean) {
          setErrorNotice('Nessun fotogramma disponibile: inquadra la zona o scatta una foto reale.');
          return;
        }

        if (frame && !frame.isUsable) {
          setLowVisibilityWarning(LOW_VISIBILITY_MESSAGE);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(LOW_VISIBILITY_MESSAGE);
          if (clean) setTranscriptHistory((prev) => [...prev, `Tu: ${clean}`]);
          isProcessingRef.current = false;
          setIsProcessing(false);
          speakItalianAndResume(LOW_VISIBILITY_MESSAGE);
          return;
        }

        if (frame) {
          setCapturedFrames((prev) => [
            { dataUrl: frame.dataUrl, base64: frame.base64 },
            ...prev.slice(0, 2),
          ]);
        }
        if (clean) {
          setTranscriptHistory((prev) => [...prev, `Tu: ${clean}`]);
        }

        const stepRes = await runProScanStep({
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
        });

        if (stepRes.visibilityStatus && stepRes.visibilityStatus !== 'clear') {
          setLowVisibilityWarning(LOW_VISIBILITY_MESSAGE);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(LOW_VISIBILITY_MESSAGE);
          isProcessingRef.current = false;
          setIsProcessing(false);
          speakItalianAndResume(LOW_VISIBILITY_MESSAGE);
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

        const replyText = (stepRes.spokenReply || '').trim();
        if (replyText) {
          setLastAiReply(replyText);
          setTranscriptHistory((prev) => [...prev, `Direttore: ${replyText}`]);
        }

        isProcessingRef.current = false;
        setIsProcessing(false);
        setPendingTapMarker(null);
        speakItalianAndResume(replyText);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Errore di comunicazione con Gemini.';
        setErrorNotice(msg);
        setLastAiReply(msg);
        isProcessingRef.current = false;
        setIsProcessing(false);
        setPendingTapMarker(null);
        scheduleMicRestart(1200);
      }
    },
    [
      captureCompressedFrame,
      categoria,
      hourlyRate,
      markupPct,
      preferredSupplier,
      receiptItems,
      scheduleMicRestart,
      speakItalianAndResume,
      stopSpeechRecognition,
      transcriptHistory,
    ],
  );

  useEffect(() => {
    sendTurnRef.current = sendTurnToDirector;
  }, [sendTurnToDirector]);

  const startListening = useCallback(() => {
    if (!isOpenRef.current || !isMicEnabledRef.current || isAiSpeakingRef.current || isProcessingRef.current) {
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setIsListening(false);
      setShowTextBar(true);
      setMicError('Riconoscimento vocale non supportato in questo browser. Usa la barra testo.');
      return;
    }

    stopSpeechRecognition();
    setMicError(null);

    try {
      const rec = new Ctor();
      rec.lang = 'it-IT';
      rec.continuous = false; // Reliable Safari iOS hands-free loop
      rec.interimResults = true;

      let finalPhrase = '';

      rec.onresult = (event) => {
        let interim = '';
        let committed = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          const text = item[0]?.transcript || '';
          if (item.isFinal) {
            committed += ` ${text}`;
          } else {
            interim += ` ${text}`;
          }
        }
        if (committed.trim()) {
          finalPhrase = `${finalPhrase} ${committed}`.trim();
        }
        setLiveTranscript((finalPhrase || interim).trim());
      };

      rec.onerror = (event) => {
        if (isFatalSpeechError(event.error)) {
          setIsMicEnabled(false);
          isMicEnabledRef.current = false;
          setIsListening(false);
          setShowTextBar(true);
          setMicError(
            `Microfono bloccato (${event.error}): premi "Parla ora" oppure scrivi nella barra testo.`,
          );
          stopSpeechRecognition();
        }
      };

      rec.onend = () => {
        setIsListening(false);
        const spoken = finalPhrase.trim();
        setLiveTranscript('');
        if (spoken && !isLikelyAiEcho(spoken, lastAiReplyRef.current)) {
          void sendTurnRef.current?.(spoken, { mode: 'voice_step' });
          return;
        }
        scheduleMicRestart(160);
      };

      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch (err) {
      setIsListening(false);
      setMicError(err instanceof Error ? err.message : 'Microfono non avviabile.');
    }
  }, [scheduleMicRestart, stopSpeechRecognition]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Open modal -> start live rear camera + immediate hands-free voice call
  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      stopSpeechRecognition();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    const hasSpeech = Boolean(getSpeechRecognitionCtor());
    setSpeechSupported(hasSpeech);
    setShowTextBar(!hasSpeech);
    setIsMicEnabled(hasSpeech);
    isMicEnabledRef.current = hasSpeech;

    setArBoxes([]);
    setCapturedFrames([]);
    setTranscriptHistory([]);
    setReceiptItems([]);
    setTotalLaborHours(0);
    setIsProcessing(false);
    isProcessingRef.current = false;
    setIsFinalizing(false);
    setIsDrawerExpanded(false);
    setErrorNotice(null);
    setMicError(null);
    setDetectedElementName('');
    setLowVisibilityWarning(null);
    setPendingTapMarker(null);
    setFollowUpQuestions([]);
    setCommandInput('');
    setLiveTranscript('');
    setLastAiReply(
      hasSpeech
        ? 'In ascolto... inquadra la stanza o il guasto e parlami pure a mani libere.'
        : 'Inquadra la zona e scrivi o tocca lo schermo per parlare con il Direttore Tecnico.',
    );

    void startLiveCamera();

    // Auto-start hands-free listening immediately (ChatGPT Voice style)
    const initTimer = hasSpeech
      ? setTimeout(() => {
          if (isOpenRef.current && isMicEnabledRef.current) {
            startListeningRef.current?.();
          }
        }, 450)
      : null;

    return () => {
      if (initTimer) clearTimeout(initTimer);
      stopCameraStream();
      stopSpeechRecognition();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsAiSpeaking(false);
    };
  }, [isOpen, startLiveCamera, stopCameraStream, stopSpeechRecognition]);

  // Emergency Mute / Speak Now toggle
  const handleToggleMuteOrSpeakNow = () => {
    if (isAiSpeaking) {
      // Interrupt AI speech immediately and listen right away
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      isAiSpeakingRef.current = false;
      setIsAiSpeaking(false);
      setIsMicEnabled(true);
      isMicEnabledRef.current = true;
      startListening();
      return;
    }

    if (isMicEnabled) {
      setIsMicEnabled(false);
      isMicEnabledRef.current = false;
      setLiveTranscript('');
      stopSpeechRecognition();
    } else {
      setMicError(null);
      setIsMicEnabled(true);
      isMicEnabledRef.current = true;
      startListening();
    }
  };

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
      void sendTurnToDirector('', {
        mode: 'inspect_tap',
        tapPoint: { xPct: 50, yPct: 50 },
        photoOverride: photoObj,
      });
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Impossibile leggere la foto selezionata.',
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

    setPendingTapMarker({ xPct, yPct });
    setLastAiReply('Analizzo il punto inquadrato...');
    void sendTurnToDirector('', {
      mode: 'inspect_tap',
      tapPoint: { xPct, yPct },
    });
  };

  const handleSubmitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd || isProcessing || isFinalizing) return;
    setCommandInput('');
    void sendTurnToDirector(cmd, { mode: 'voice_step' });
  };

  const handleFinishCall = async () => {
    if (isFinalizing) return;
    stopSpeechRecognition();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setErrorNotice(null);
    setIsFinalizing(true);
    try {
      let framesToUse = capturedFrames.slice(0, 3);
      if (framesToUse.length === 0 && (cameraStatus === 'live' || cameraStatus === 'photo')) {
        const snap = await captureCompressedFrame();
        if (snap && snap.isUsable) {
          framesToUse = [{ dataUrl: snap.dataUrl, base64: snap.base64 }];
        }
      }

      await onCompleteCall({
        titolo: detectedElementName || `Sopralluogo ${categoria}`,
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
          : 'Impossibile generare il preventivo tramite Gemini.';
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

  const voiceState: 'listening' | 'thinking' | 'speaking' | 'muted' = isProcessing
    ? 'thinking'
    : isAiSpeaking
      ? 'speaking'
      : isMicEnabled && isListening
        ? 'listening'
        : 'muted';

  const voiceLabel =
    voiceState === 'thinking'
      ? 'Analisi frame...'
      : voiceState === 'speaking'
        ? 'Direttore parla...'
        : voiceState === 'listening'
          ? 'In ascolto...'
          : micError
            ? 'Mic bloccato'
            : 'Muto';

  const inIframe = isRunningInIframe();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PRO SCAN LIVE Chiamata Vocale Continua"
      data-testid="pro-scan-live-modal"
      className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-[#050507] text-zinc-100"
    >
      <canvas ref={hiddenCanvasRef} className="hidden" aria-hidden="true" />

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
            alt="Foto reale acquisita in chiamata"
            data-testid="pro-scan-real-photo"
            className="h-full w-full object-contain pointer-events-none"
          />
        )}

        {cameraStatus === 'starting' && (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-amber-400" aria-hidden="true" />
            <p className="text-sm font-semibold text-zinc-200">
              Avvio chiamata video con Direttore Tecnico...
            </p>
          </div>
        )}

        {cameraStatus === 'error' && (
          <div
            data-testid="pro-scan-camera-error"
            className="flex h-full w-full flex-col items-center justify-center px-5 pt-14 pb-28 text-center"
          >
            <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-[#121215] p-5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15">
                <Video className="h-6 w-6 text-amber-400" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-bold text-zinc-100">
                  Streaming video live non disponibile
                </h2>
                <p className="text-xs leading-relaxed text-zinc-300">{cameraError}</p>
                {inIframe && (
                  <p className="text-[11px] text-amber-300/90">
                    Nell’anteprima iframe i permessi live possono essere limitati: puoi aprire l’URL diretto o scattare una foto reale qui sotto.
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
                  Scatta Foto Reale (Avvia Chiamata)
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

        {(cameraStatus === 'live' || cameraStatus === 'photo') && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/65 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/90 to-transparent" />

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
        <div className="flex min-w-0 items-center gap-2">
          <span
            data-testid="pro-scan-status-pill"
            className="inline-flex items-center gap-2 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-bold tracking-wide text-amber-300 whitespace-nowrap"
          >
            <AmberSoundwave state={voiceState} />
            <span data-testid="pro-scan-voice-status">{voiceLabel}</span>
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
            aria-label="Chiudi chiamata PRO SCAN LIVE"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-red-600/85 text-white hover:bg-red-500"
          >
            <PhoneOff className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* FLOATING CONVERSATION BUBBLE + QUICK REPLY PILLS */}
      {(cameraStatus === 'live' || cameraStatus === 'photo') && !isDrawerExpanded && (
        <div
          data-hud-overlay="true"
          className="absolute inset-x-3 bottom-[calc(min(22dvh,118px)+0.5rem)] z-20 mx-auto max-w-2xl space-y-2"
        >
          {/* Live Spoken Caption */}
          {liveTranscript && (
            <div className="rounded-xl border border-amber-400/50 bg-black/75 px-3 py-1.5 text-xs font-medium text-amber-200 backdrop-blur-md">
              “{liveTranscript}”
            </div>
          )}

          {/* Director Reply Caption (concise 2-3 sentences) */}
          <div className="rounded-2xl border border-white/15 bg-black/75 px-3.5 py-2.5 backdrop-blur-md">
            <p
              data-testid="pro-scan-ai-reply"
              className="text-xs leading-relaxed text-zinc-100"
            >
              <span className="mr-1.5 font-bold text-amber-400">Direttore:</span>
              {errorNotice || lowVisibilityWarning || lastAiReply}
            </p>
            {followUpQuestions.length > 0 && (
              <div
                data-testid="expert-followup-pills"
                className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible"
              >
                {followUpQuestions[0].options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    disabled={isProcessing || isFinalizing}
                    onClick={() =>
                      void sendTurnToDirector(`${followUpQuestions[0].question} → ${opt}`, {
                        mode: 'voice_step',
                      })
                    }
                    className="shrink-0 whitespace-nowrap rounded-lg border border-amber-400/55 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-50"
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>

          {showTextBar && (
            <form onSubmit={handleSubmitCommand} className="flex items-center gap-1.5">
              <input
                type="text"
                enterKeyHint="send"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Scrivi o detta con la tastiera..."
                aria-label="Messaggio vocale o testuale per il Direttore Tecnico"
                className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-white/25 bg-black/85 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isProcessing || isFinalizing || !commandInput.trim()}
                aria-label="Invia al Direttore Tecnico"
                className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 disabled:opacity-40"
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </form>
          )}
        </div>
      )}

      {/* COMPACT BOTTOM CALL & RECEIPT DRAWER */}
      <section
        data-hud-overlay="true"
        data-testid="pro-scan-bottom-drawer"
        className={`absolute inset-x-0 bottom-0 z-20 flex flex-col border-t border-white/15 bg-black/85 backdrop-blur-lg transition-all duration-300 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${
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
            ) : detectedElementName ? (
              <p data-testid="detected-element-text" className="truncate text-xs text-emerald-300">
                <span className="font-bold">Rilevato:</span> {detectedElementName}
              </p>
            ) : micError ? (
              <p className="truncate text-xs text-amber-300">{micError}</p>
            ) : (
              <p className="truncate text-xs text-zinc-300">
                {receiptItems.length > 0
                  ? `${receiptItems.length} voci reali aggiunte al preventivo`
                  : 'Chiamata vocale continua attiva · tocca un punto per ispezionare'}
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

        {/* Emergency Mute / Speak Now + Keyboard + Finish */}
        <div className="flex items-center gap-2 px-3 pb-2 sm:px-5">
          <button
            type="button"
            data-testid="pro-scan-mute-speak-btn"
            onClick={handleToggleMuteOrSpeakNow}
            className={`inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-[11px] font-extrabold uppercase tracking-wide whitespace-nowrap transition-colors sm:text-xs ${
              isAiSpeaking
                ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                : isMicEnabled
                  ? 'border border-amber-500/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                  : 'border border-red-500/60 bg-red-500/20 text-red-200 hover:bg-red-500/30'
            }`}
          >
            {isAiSpeaking ? (
              <>
                <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Parla ora</span>
              </>
            ) : isMicEnabled ? (
              <>
                <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Muto</span>
              </>
            ) : (
              <>
                <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Parla ora</span>
              </>
            )}
          </button>

          <button
            type="button"
            aria-label={showTextBar ? 'Nascondi tastiera' : 'Scrivi domanda'}
            onClick={() => setShowTextBar((v) => !v)}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={
              isFinalizing ||
              (capturedFrames.length === 0 &&
                receiptItems.length === 0 &&
                transcriptHistory.length === 0 &&
                cameraStatus !== 'live' &&
                cameraStatus !== 'photo')
            }
            onClick={() => void handleFinishCall()}
            className="inline-flex h-11 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 text-[11px] font-extrabold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap sm:text-xs"
          >
            {isFinalizing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Creo...</span>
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
                <span>Voci Reali Preventivo ({receiptItems.length})</span>
                <span className="font-mono text-amber-400">{formatEuro(liveTotalEstimate)}</span>
              </div>
              {receiptItems.length === 0 ? (
                <p className="mt-1.5 text-xs text-zinc-400">
                  Nessuna voce ancora inserita. Rispondi alle domande del Direttore Tecnico per aggiungerle in tempo reale.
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

            {transcriptHistory.length > 0 && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 space-y-1 text-xs text-zinc-300">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Trascrizione Chiamata
                </p>
                {transcriptHistory.slice(-6).map((line, i) => (
                  <p key={i} className="leading-snug">
                    {line}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
