import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  ImagePlus,
  Keyboard,
  Loader2,
  Mic,
  PhoneOff,
  Plus,
  RefreshCw,
  ScanLine,
  Send,
  Square,
  Trash2,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ArHighlightBox,
  MaterialItem,
  PreferredSupplier,
  Scan360CapturedFrame,
  ScanInterventionId,
  ScanRoomCapture,
  ScannedElementRecord,
  SpatialAnchor,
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
import { QUICK_REPLY_PILLS } from '../utils/speechLogic';
import {
  formatRecordingTimer,
  normalizeAudioMimeType,
  pickSupportedRecorderMimeType,
  stripAudioDataUrlPrefix,
} from '../utils/audioRecorder';
import {
  LIVE_FRAME_JPEG_QUALITY,
  LIVE_FRAME_MAX_WIDTH,
  PRO_SCAN_GREETING_IT,
  computeCompressedDimensions,
  mergeUniqueMaterialItems,
  pickBestItalianVoice,
  stripDataUrlPrefix,
} from '../utils/geminiPayload';
import { runProScanStep } from '../utils/geminiClient';
import { GeminiLiveSessionClient } from '../utils/geminiLiveClient';
import type { LiveToolQuoteItem, SharpnessIssue } from '../utils/liveEngine';
import { SCAN_INTERVENTION_PRESETS, getInterventionPreset } from '../utils/floorPlan';
import {
  getCompassLabelForAngle,
  getNextSuggestedRoomName,
  normalizeDegrees,
  requestDeviceOrientationPermission,
  shortestAngleDelta,
} from '../utils/scan360';
import {
  detectedItemToSpatialAnchorType,
  formatScannedElementsSummaryForAI,
  formatSpatialMemorySummaryForAI,
  mergeDetectedSpatialAnchor,
  mergeScannedElements,
  sanitizeDetectedArItems,
} from '../utils/spatialEngine';
import { LaserScanOverlay } from './LaserScanOverlay';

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
    capturedFrames: Array<{
      dataUrl: string;
      base64: string;
      angleDeg?: number;
      compassLabel?: string;
      roomName?: string;
    }>;
    rooms?: Array<{ name: string; frameCount: number }>;
    transcriptSummary: string;
    arTags: string[];
    tipoIntervento?: ScanInterventionId;
    isScan360?: boolean;
  }) => Promise<void> | void;
}

function hasMediaRecorderSupport(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  );
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Impossibile convertire la registrazione audio.'));
    reader.readAsDataURL(blob);
  });
}

function DynamicIslandWave({ state }: { state: 'listening' | 'thinking' | 'speaking' | 'muted' }) {
  const isActive = state === 'listening' || state === 'speaking' || state === 'thinking';
  const barColor =
    state === 'speaking'
      ? 'bg-emerald-400'
      : state === 'listening'
        ? 'bg-amber-400'
        : state === 'thinking'
          ? 'bg-amber-200'
          : 'bg-zinc-600';

  const durations = ['0.72s', '0.58s', '0.84s', '0.64s', '0.78s'];
  const delays = ['0ms', '140ms', '60ms', '220ms', '110ms'];

  return (
    <span
      data-testid="voice-soundwave"
      aria-hidden="true"
      className="inline-flex h-5 items-center gap-[3px]"
    >
      {durations.map((duration, idx) => (
        <span
          key={idx}
          className={`w-[2.5px] rounded-full transition-colors duration-200 ${barColor} ${
            isActive ? 'h-4 animate-pro-island-wave' : 'h-1.5'
          }`}
          style={
            isActive
              ? {
                  animationDuration: state === 'thinking' ? '1.15s' : duration,
                  animationDelay: delays[idx],
                }
              : undefined
          }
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
  // Phase: 'briefing' (pre-call guide waiting for explicit user click) -> 'call' (hardware unlocked)
  const [phase, setPhase] = useState<'briefing' | 'call'>('briefing');
  const [selectedIntervention, setSelectedIntervention] =
    useState<ScanInterventionId>('tinteggiatura');
  const [completedRooms, setCompletedRooms] = useState<ScanRoomCapture[]>([]);
  const [currentRoomName, setCurrentRoomName] = useState<string>('Soggiorno');
  const [roomFrames, setRoomFrames] = useState<Scan360CapturedFrame[]>([]);
  const [currentHeadingDeg, setCurrentHeadingDeg] = useState<number>(0);
  const [currentPitchDeg, setCurrentPitchDeg] = useState<number>(0);
  const [spatialAnchors, setSpatialAnchors] = useState<SpatialAnchor[]>([]);
  const [scannedElements, setScannedElements] = useState<Record<string, ScannedElementRecord>>({});
  const [isProbingBackground, setIsProbingBackground] = useState<boolean>(false);
  const [gyroPermissionState, setGyroPermissionState] = useState<
    'idle' | 'granted' | 'denied' | 'unsupported'
  >('idle');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'live' | 'photo' | 'error'>(
    'idle',
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [staticPhoto, setStaticPhoto] = useState<{ dataUrl: string; base64: string } | null>(null);

  // Native MediaRecorder single-tap voice recording (audio/mp4 on iOS Safari, audio/webm on Chromium)
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isAudioReplyOn, setIsAudioReplyOn] = useState(true);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [lastUserTranscript, setLastUserTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [audioSupported, setAudioSupported] = useState<boolean>(true);
  const [showTextBar, setShowTextBar] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isDrawerExpanded, setIsDrawerExpanded] = useState(false);

  const [commandInput, setCommandInput] = useState('');
  const [lastAiReply, setLastAiReply] = useState<string>(PRO_SCAN_GREETING_IT);
  const [detectedElementName, setDetectedElementName] = useState<string>('');
  const [lowVisibilityWarning, setLowVisibilityWarning] = useState<string | null>(null);
  const [pendingTapMarker, setPendingTapMarker] = useState<{
    id: number;
    xPct: number;
    yPct: number;
    label: string;
  } | null>(null);
  const [followUpQuestions, setFollowUpQuestions] = useState<TechnicalFollowUpQuestion[]>([]);
  const [transcriptHistory, setTranscriptHistory] = useState<string[]>([]);
  const [arBoxes, setArBoxes] = useState<ArHighlightBox[]>([]);
  const [capturedFrames, setCapturedFrames] = useState<Array<{ dataUrl: string; base64: string }>>(
    [],
  );
  const [receiptItems, setReceiptItems] = useState<MaterialItem[]>([]);
  const [totalLaborHours, setTotalLaborHours] = useState<number>(0);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const initialAlphaRef = useRef<number | null>(null);
  const initialBetaRef = useRef<number | null>(null);
  const hasAbsoluteAlphaRef = useRef<boolean>(false);
  const headingRef = useRef<number>(0);
  const pitchRef = useRef<number>(0);
  const lastMotionTsRef = useRef<number>(0);
  const spatialAnchorsRef = useRef<SpatialAnchor[]>([]);
  const scannedElementsRef = useRef<Record<string, ScannedElementRecord>>({});
  const probeInFlightRef = useRef<boolean>(false);
  const lastKeyFrameRef = useRef<{ heading: number; ts: number }>({ heading: 0, ts: 0 });
  const roomFramesRef = useRef<Scan360CapturedFrame[]>([]);
  const currentRoomNameRef = useRef<string>('Soggiorno');
  const isFinalizingRef = useRef<boolean>(false);
  const isRecordingAudioRef = useRef<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hiddenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recorderMimeRef = useRef<string>('audio/mp4');
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingDiscardRef = useRef(false);
  const requestSeqRef = useRef(0);

  // Bidirectional Gemini Multimodal Live API WebSocket state
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'live' | 'error' | 'closed'>('idle');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isMicLive, setIsMicLive] = useState(false);
  const [sharpnessIssue, setSharpnessIssue] = useState<SharpnessIssue>('ok');
  const [liveToolToast, setLiveToolToast] = useState<string | null>(null);
  const liveClientRef = useRef<GeminiLiveSessionClient | null>(null);
  const liveInBufferRef = useRef<string>('');
  const liveOutBufferRef = useRef<string>('');
  const liveToolToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveStatusRef = useRef<'idle' | 'connecting' | 'live' | 'error' | 'closed'>('idle');
  const isMicMutedRef = useRef(false);

  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const isOpenRef = useRef(false);
  const phaseRef = useRef<'briefing' | 'call'>('briefing');
  const isAiSpeakingRef = useRef(false);
  const isProcessingRef = useRef(false);
  const isAudioReplyOnRef = useRef(true);
  const lastAiReplyRef = useRef(PRO_SCAN_GREETING_IT);
  const sendTurnRef = useRef<
    ((
      spokenText: string,
      opts?: {
        mode?: 'voice_step' | 'inspect_tap';
        tapPoint?: { xPct: number; yPct: number };
        photoOverride?: { dataUrl: string; base64: string };
        audioBase64?: string;
        audioMimeType?: string;
        requestId?: number;
      },
    ) => Promise<void>) | null
  >(null);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    isAiSpeakingRef.current = isAiSpeaking;
  }, [isAiSpeaking]);
  useEffect(() => {
    isProcessingRef.current = isProcessing;
  }, [isProcessing]);
  useEffect(() => {
    isAudioReplyOnRef.current = isAudioReplyOn;
  }, [isAudioReplyOn]);
  useEffect(() => {
    lastAiReplyRef.current = lastAiReply;
  }, [lastAiReply]);
  useEffect(() => {
    currentRoomNameRef.current = currentRoomName;
  }, [currentRoomName]);
  useEffect(() => {
    isFinalizingRef.current = isFinalizing;
  }, [isFinalizing]);
  useEffect(() => {
    isRecordingAudioRef.current = isRecordingAudio;
  }, [isRecordingAudio]);
  useEffect(() => {
    spatialAnchorsRef.current = spatialAnchors;
  }, [spatialAnchors]);
  useEffect(() => {
    scannedElementsRef.current = scannedElements;
  }, [scannedElements]);
  useEffect(() => {
    liveStatusRef.current = liveStatus;
  }, [liveStatus]);
  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  // Keep Apple iOS voices list warm (Enhanced / Premium / Alice / Luca load asynchronously on Safari)
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (list.length > 0) voicesRef.current = list;
      } catch {
        // Ignore unavailable speechSynthesis
      }
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  const clearTimers = useCallback(() => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (liveToolToastTimerRef.current) {
      clearTimeout(liveToolToastTimerRef.current);
      liveToolToastTimerRef.current = null;
    }
  }, []);

  const stopLiveSession = useCallback(() => {
    if (liveClientRef.current) {
      liveClientRef.current.disconnect();
      liveClientRef.current = null;
    }
    liveInBufferRef.current = '';
    liveOutBufferRef.current = '';
    setLiveStatus('idle');
    setIsMicLive(false);
    setSharpnessIssue('ok');
    setIsAiSpeaking(false);
    isAiSpeakingRef.current = false;
  }, []);

  const stopCameraStream = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopAudioTracks = useCallback(() => {
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
    }
  }, []);

  const abortAudioRecording = useCallback(() => {
    clearTimers();
    recordingDiscardRef.current = true;
    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore already-stopped MediaRecorder
      }
    }
    audioChunksRef.current = [];
    stopAudioTracks();
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
  }, [clearTimers, stopAudioTracks]);

  // Natural Italian TTS: always cancels prior queued audio first so replies never overlap.
  const speakItalian = useCallback((text: string, forceAudio = false) => {
    const clean = text.trim();
    if (!clean) return;
    if ((!isAudioReplyOnRef.current && !forceAudio) || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = 'it-IT';
      utterance.rate = 1.02;
      utterance.pitch = 1.0;

      const availableVoices =
        voicesRef.current.length > 0 ? voicesRef.current : window.speechSynthesis.getVoices();
      const bestVoice = pickBestItalianVoice(availableVoices);
      if (bestVoice) utterance.voice = bestVoice;

      utterance.onstart = () => {
        isAiSpeakingRef.current = true;
        setIsAiSpeaking(true);
      };

      const finishSpeech = () => {
        isAiSpeakingRef.current = false;
        setIsAiSpeaking(false);
      };

      utterance.onend = finishSpeech;
      utterance.onerror = finishSpeech;
      window.speechSynthesis.speak(utterance);
    } catch {
      isAiSpeakingRef.current = false;
      setIsAiSpeaking(false);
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
        'Questo browser non espone la fotocamera live. Apri l’URL diretto in HTTPS oppure scatta una foto qui sotto.',
      );
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraStatus('live');
      return true;
    } catch (err) {
      const errName = (err as { name?: string })?.name || '';
      const errMsg = err instanceof Error ? err.message : String(err);
      let friendly = `${errName ? `${errName}: ` : ''}${errMsg || 'Accesso fotocamera non riuscito.'}`;
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        friendly =
          'Permesso fotocamera negato o bloccato dal frame di anteprima. Concedi il permesso su Safari oppure scatta una foto reale.';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        friendly =
          'Nessuna fotocamera posteriore rilevata. Scatta o carica una foto per analizzarla in chiamata.';
      }
      setCameraStatus('error');
      setCameraError(friendly);
      return false;
    }
  }, [stopCameraStream]);

  // Compresses live <video> or static photo to high-definition JPEG (max 1280px, quality 0.88)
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
          ctx.arc(cx, cy, Math.max(14, Math.min(w, h) * 0.055), 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx - 10, cy);
          ctx.lineTo(cx + 10, cy);
          ctx.moveTo(cx, cy - 10);
          ctx.lineTo(cx, cy + 10);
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
      if (
        cameraStatus === 'live' &&
        videoRef.current &&
        videoRef.current.videoWidth > 0 &&
        !photoOverride
      ) {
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

  // Quiet helper to silently merge a live Gemini tool call into receipt + 2D floor plan anchors
  const handleLiveToolQuoteItem = useCallback((item: LiveToolQuoteItem) => {
    setReceiptItems((prev) => {
      const merged = mergeUniqueMaterialItems(
        prev,
        [
          {
            nome: item.elemento,
            quantita: item.quantita,
            unita: item.unita,
            prezzoUnitario: item.prezzoStimato,
          },
        ],
        'live',
      );
      return merged.items;
    });

    setDetectedElementName(item.elemento);

    const nowTs = Date.now();
    const updatedAnchors = mergeDetectedSpatialAnchor(
      spatialAnchorsRef.current,
      {
        type: item.mepType,
        label: item.elemento,
        xPct: 50,
        yPct: 48,
        isMirrorReflection: false,
      },
      currentRoomNameRef.current,
      headingRef.current,
      pitchRef.current,
      nowTs,
    );
    spatialAnchorsRef.current = updatedAnchors;
    setSpatialAnchors(updatedAnchors);

    setLiveToolToast(`+ ${item.elemento} (${item.quantita} ${item.unita})`);
    if (liveToolToastTimerRef.current) {
      clearTimeout(liveToolToastTimerRef.current);
    }
    liveToolToastTimerRef.current = setTimeout(() => {
      setLiveToolToast(null);
    }, 3200);
  }, []);

  const sendTurnToDirector = useCallback(
    async (
      spokenText: string,
      opts?: {
        mode?: 'voice_step' | 'inspect_tap';
        tapPoint?: { xPct: number; yPct: number };
        photoOverride?: { dataUrl: string; base64: string };
        audioBase64?: string;
        audioMimeType?: string;
        requestId?: number;
      },
    ) => {
      const scanMode = opts?.mode ?? 'voice_step';
      const clean = spokenText.trim();
      const hasAudio = Boolean(opts?.audioBase64);
      const seq = opts?.requestId ?? ++requestSeqRef.current;

      setIsProcessing(true);
      isProcessingRef.current = true;
      setErrorNotice(null);
      setLowVisibilityWarning(null);

      try {
        const frame = await captureCompressedFrame(opts?.tapPoint, opts?.photoOverride);
        if (seq !== requestSeqRef.current) return;

        if (!frame && !clean && !hasAudio) {
          setErrorNotice('Nessun fotogramma disponibile: inquadra la zona o scatta una foto reale.');
          setPendingTapMarker(null);
          isProcessingRef.current = false;
          setIsProcessing(false);
          return;
        }

        if (frame && !frame.isUsable) {
          setLowVisibilityWarning(LOW_VISIBILITY_MESSAGE);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(LOW_VISIBILITY_MESSAGE);
          setPendingTapMarker(null);
          if (clean) setTranscriptHistory((prev) => [...prev, `Tu: ${clean}`]);
          isProcessingRef.current = false;
          setIsProcessing(false);
          speakItalian(LOW_VISIBILITY_MESSAGE);
          return;
        }

        if (frame) {
          setCapturedFrames((prev) => [
            { dataUrl: frame.dataUrl, base64: frame.base64 },
            ...prev.slice(0, 4),
          ]);
        }
        if (clean) {
          setLastUserTranscript(clean);
          setTranscriptHistory((prev) => [...prev, `Tu: ${clean}`]);
        } else if (hasAudio) {
          setLastUserTranscript('Trascrizione vocale in corso...');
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
          audioBase64: opts?.audioBase64,
          audioMimeType: opts?.audioMimeType,
          existingItemNames: receiptItems.map((i) => i.nome),
          conversationHistory: transcriptHistory.slice(-6),
        });

        // Ignore stale responses if the user already tapped a newer point or sent another turn
        if (seq !== requestSeqRef.current) return;

        const transcribed = stepRes.transcribedUserText?.trim();
        if (transcribed) {
          setLastUserTranscript(transcribed);
          setTranscriptHistory((prev) => [...prev, `Tu: ${transcribed}`]);
        } else if (hasAudio) {
          setLastUserTranscript('');
        }

        if (stepRes.visibilityStatus === 'dark' || stepRes.visibilityStatus === 'covered') {
          const darkMsg = "L'inquadratura è completamente buia, illumina meglio la zona.";
          setLowVisibilityWarning(darkMsg);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(darkMsg);
          setPendingTapMarker(null);
          isProcessingRef.current = false;
          setIsProcessing(false);
          speakItalian(darkMsg);
          return;
        }

        const detected = stepRes.detectedElement?.trim() || '';
        const isMirror = stepRes.is_mirror_reflection === true;
        const cleanArItems = isMirror ? [] : sanitizeDetectedArItems(stepRes.detected_items);

        if (cleanArItems.length > 0) {
          const nowTs = Date.now();
          const mergedMem = mergeScannedElements(
            scannedElementsRef.current,
            cleanArItems,
            currentRoomNameRef.current,
            false,
            nowTs,
          );
          scannedElementsRef.current = mergedMem;
          setScannedElements(mergedMem);
          setDetectedElementName(detected || cleanArItems[0].label);

          // Mirror high-confidence box_2d items into gyro spatial anchors for 2D plan fusion
          let updatedAnchors = spatialAnchorsRef.current;
          for (const arItem of cleanArItems) {
            const [ymin, xmin, ymax, xmax] = arItem.box_2d;
            updatedAnchors = mergeDetectedSpatialAnchor(
              updatedAnchors,
              {
                type: detectedItemToSpatialAnchorType(arItem.label, arItem.category),
                label: arItem.label,
                xPct: (xmin + xmax) / 20,
                yPct: (ymin + ymax) / 20,
                isMirrorReflection: false,
              },
              currentRoomNameRef.current,
              headingRef.current,
              pitchRef.current,
              nowTs,
            );
          }
          spatialAnchorsRef.current = updatedAnchors;
          setSpatialAnchors(updatedAnchors);
        } else if (detected) {
          setDetectedElementName(detected);
        }

        if (!isMirror && Array.isArray(stepRes.spatialDetections) && stepRes.spatialDetections.length > 0) {
          const nowTs = Date.now();
          let updated = spatialAnchorsRef.current;
          for (const det of stepRes.spatialDetections) {
            updated = mergeDetectedSpatialAnchor(
              updated,
              det,
              currentRoomNameRef.current,
              headingRef.current,
              pitchRef.current,
              nowTs,
            );
          }
          spatialAnchorsRef.current = updated;
          setSpatialAnchors(updated);
        }

        const hasPrecisionBoxes = cleanArItems.length > 0;
        const hasSpatialBadges =
          !isMirror &&
          Array.isArray(stepRes.spatialDetections) &&
          stepRes.spatialDetections.length > 0;

        if (hasPrecisionBoxes) {
          setPendingTapMarker(null);
          setArBoxes([]);
        } else if (stepRes.arBox) {
          const aiBox: ArHighlightBox = {
            ...stepRes.arBox,
            label: stepRes.arBox.label?.trim() || (detected ? `Rilevato: ${detected}` : 'Elemento rilevato'),
            id: `ai-${Date.now()}`,
            tone: 'emerald',
          };
          setArBoxes((prev) => [...prev.slice(-2), aiBox]);
          setPendingTapMarker(null);
        } else if (hasSpatialBadges) {
          setPendingTapMarker(null);
        } else if (opts?.tapPoint && detected) {
          setPendingTapMarker({
            id: seq,
            xPct: opts.tapPoint.xPct,
            yPct: opts.tapPoint.yPct,
            label: detected,
          });
        } else {
          setPendingTapMarker(null);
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

        const feedbackText = (stepRes.assistant_feedback || '').trim();
        const replyText = (stepRes.spokenReply || feedbackText).trim();
        if (replyText) {
          setLastAiReply(replyText);
          setTranscriptHistory((prev) => [...prev, `Capo Cantiere: ${replyText}`]);
        }

        isProcessingRef.current = false;
        setIsProcessing(false);
        if ((stepRes.spokenReply || '').trim()) {
          speakItalian(replyText);
        }
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Errore di comunicazione con Gemini.';
        setErrorNotice(msg);
        setLastAiReply(msg);
        if (hasAudio) setLastUserTranscript('');
        isProcessingRef.current = false;
        setIsProcessing(false);
        setPendingTapMarker(null);
      }
    },
    [
      captureCompressedFrame,
      categoria,
      hourlyRate,
      markupPct,
      preferredSupplier,
      receiptItems,
      speakItalian,
      transcriptHistory,
    ],
  );

  useEffect(() => {
    sendTurnRef.current = sendTurnToDirector;
  }, [sendTurnToDirector]);

  // 1st tap: starts native MediaRecorder (audio/mp4 on iOS Safari, audio/webm on Chromium)
  const startAudioRecording = useCallback(async () => {
    if (!isOpenRef.current || phaseRef.current !== 'call') return;

    // Immediately silence any playing AI voice before opening the microphone
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    isAiSpeakingRef.current = false;
    setIsAiSpeaking(false);

    if (!hasMediaRecorderSupport()) {
      setAudioSupported(false);
      setShowTextBar(true);
      setMicError('Registrazione audio non supportata qui. Usa le risposte rapide o la tastiera.');
      return;
    }

    abortAudioRecording();
    setMicError(null);
    recordingDiscardRef.current = false;
    audioChunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isOpenRef.current || phaseRef.current !== 'call') {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      audioStreamRef.current = stream;
      const chosenMime = pickSupportedRecorderMimeType(
        typeof MediaRecorder.isTypeSupported === 'function'
          ? (mime) => MediaRecorder.isTypeSupported(mime)
          : undefined,
      );
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      const effectiveMime = normalizeAudioMimeType(recorder.mimeType || chosenMime || 'audio/mp4');
      recorderMimeRef.current = effectiveMime;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        clearTimers();
        stopAudioTracks();
        mediaRecorderRef.current = null;
        audioChunksRef.current = [];
        setIsRecordingAudio(false);
        setRecordingSeconds(0);
        setShowTextBar(true);
        setMicError('Errore durante la registrazione audio. Riprova o usa la tastiera.');
      };

      recorder.onstop = () => {
        const shouldDiscard = recordingDiscardRef.current;
        const mime = normalizeAudioMimeType(recorder.mimeType || recorderMimeRef.current);
        const chunks = audioChunksRef.current.slice();
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        stopAudioTracks();
        clearTimers();
        setIsRecordingAudio(false);
        setRecordingSeconds(0);

        if (shouldDiscard) return;
        const audioBlob = new Blob(chunks, { type: mime });
        if (audioBlob.size < 256) {
          setMicError('Audio troppo breve. Tocca per parlare e pronuncia la tua richiesta.');
          return;
        }

        void readBlobAsDataUrl(audioBlob)
          .then((dataUrl) => {
            const cleaned = stripAudioDataUrlPrefix(dataUrl, mime);
            if (!cleaned.base64) {
              setMicError('Registrazione audio vuota. Riprova.');
              return;
            }
            setMicError(null);
            void sendTurnRef.current?.('', {
              mode: 'voice_step',
              audioBase64: cleaned.base64,
              audioMimeType: cleaned.mimeType,
            });
          })
          .catch((err) => {
            setMicError(err instanceof Error ? err.message : 'Errore lettura audio.');
          });
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingAudio(true);
      setRecordingSeconds(0);
      clearTimers();
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      stopAudioTracks();
      clearTimers();
      setIsRecordingAudio(false);
      setRecordingSeconds(0);
      setShowTextBar(true);
      const errName = (err as { name?: string })?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setMicError('Permesso microfono negato su Safari. Concedilo nelle impostazioni oppure usa la tastiera.');
      } else {
        setMicError(err instanceof Error ? err.message : 'Impossibile avviare il microfono.');
      }
    }
  }, [abortAudioRecording, clearTimers, stopAudioTracks]);

  // 2nd tap: stops MediaRecorder and releases iOS mic immediately so onstop dispatches audio + HD frame
  const stopAndSendAudioRecording = useCallback(() => {
    clearTimers();
    recordingDiscardRef.current = false;
    setIsRecordingAudio(false);
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopAudioTracks();
        mediaRecorderRef.current = null;
        setMicError('Errore arresto registrazione.');
      }
    } else {
      stopAudioTracks();
      mediaRecorderRef.current = null;
    }
  }, [clearTimers, stopAudioTracks]);

  const handleToggleAudioRecording = useCallback(() => {
    // When bidirectional Gemini Live API is active, toggle live PCM microphone mute immediately
    if (liveClientRef.current && (liveStatusRef.current === 'live' || liveStatusRef.current === 'connecting')) {
      const nextMuted = !isMicMutedRef.current;
      isMicMutedRef.current = nextMuted;
      setIsMicMuted(nextMuted);
      liveClientRef.current.setMicMuted(nextMuted);
      if (!nextMuted && !isMicLive) {
        void liveClientRef.current.startMicrophone().then((ok) => setIsMicLive(ok));
      }
      return;
    }

    if (isRecordingAudio) {
      stopAndSendAudioRecording();
    } else {
      void startAudioRecording();
    }
  }, [isMicLive, isRecordingAudio, startAudioRecording, stopAndSendAudioRecording]);

  // Reset state cleanly on open -> ALWAYS show Briefing screen first (no auto hardware lock on iOS)
  useEffect(() => {
    if (!isOpen) {
      clearTimers();
      stopLiveSession();
      stopCameraStream();
      abortAudioRecording();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    const canRecord = hasMediaRecorderSupport();
    setPhase('briefing');
    phaseRef.current = 'briefing';
    setCompletedRooms([]);
    setCurrentRoomName('Soggiorno');
    currentRoomNameRef.current = 'Soggiorno';
    setRoomFrames([]);
    roomFramesRef.current = [];
    setCurrentHeadingDeg(0);
    setCurrentPitchDeg(0);
    headingRef.current = 0;
    pitchRef.current = 0;
    setSpatialAnchors([]);
    spatialAnchorsRef.current = [];
    setScannedElements({});
    scannedElementsRef.current = {};
    setIsProbingBackground(false);
    probeInFlightRef.current = false;
    lastKeyFrameRef.current = { heading: 0, ts: 0 };
    hasAbsoluteAlphaRef.current = false;
    lastMotionTsRef.current = 0;
    setGyroPermissionState('idle');
    initialAlphaRef.current = null;
    initialBetaRef.current = null;
    setCameraStatus('idle');
    setCameraError(null);
    setStaticPhoto(null);
    setAudioSupported(canRecord);
    setShowTextBar(!canRecord);
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
    setIsAiSpeaking(false);
    isAiSpeakingRef.current = false;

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
    setCommandInput('');
    setLastUserTranscript('');
    setFollowUpQuestions([]);
    setIsMicMuted(false);
    isMicMutedRef.current = false;
    setIsMicLive(false);
    setLiveStatus('idle');
    setSharpnessIssue('ok');
    setLiveToolToast(null);
    setLastAiReply(PRO_SCAN_GREETING_IT);

    return () => {
      clearTimers();
      stopLiveSession();
      stopCameraStream();
      abortAudioRecording();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsAiSpeaking(false);
    };
  }, [abortAudioRecording, clearTimers, isOpen, stopCameraStream, stopLiveSession]);

  // EXPLICIT iOS SAFARI USER GESTURE HANDLER:
  // 1. Unlock input (16kHz) & output (24kHz) AudioContexts synchronously inside click
  // 2. Request DeviceOrientation (+ DeviceMotion if supported)
  // 3. Initialize rear HD camera stream
  // 4. Connect bidirectional Gemini Multimodal Live API WebSocket (/api/live)
  const handleUnlockAndStartCall = () => {
    void requestDeviceOrientationPermission().then((status) => {
      setGyroPermissionState(status);
    });

    try {
      const dm = typeof DeviceMotionEvent !== 'undefined'
        ? (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> })
        : undefined;
      if (dm && typeof dm.requestPermission === 'function') {
        void dm.requestPermission().catch(() => {});
      }
    } catch {
      // Ignore unsupported DeviceMotionEvent permission API
    }

    stopLiveSession();

    setPhase('call');
    phaseRef.current = 'call';
    setErrorNotice(null);
    setMicError(null);
    setIsMicMuted(false);
    isMicMutedRef.current = false;
    setLastAiReply('Connessione vocale e video diretta in corso...');

    const canRecord = hasMediaRecorderSupport();
    setAudioSupported(canRecord);
    setShowTextBar(!canRecord);

    const activePresetLocal = getInterventionPreset(selectedIntervention);
    const liveClient = new GeminiLiveSessionClient({
      onStatusChange: (status) => {
        if (!isOpenRef.current) return;
        setLiveStatus(status);
        liveStatusRef.current = status;
      },
      onReady: () => {
        if (!isOpenRef.current) return;
        setErrorNotice(null);
        setLastAiReply('Direttore Tecnico connesso in diretta. Inquadra pure e parla liberamente.');
      },
      onSpeakingChange: (speaking) => {
        if (!isOpenRef.current) return;
        isAiSpeakingRef.current = speaking;
        setIsAiSpeaking(speaking);
      },
      onInterrupted: () => {
        if (!isOpenRef.current) return;
        liveOutBufferRef.current = '';
        setLastAiReply('Ti ascolto...');
      },
      onInputTranscript: (chunk) => {
        if (!isOpenRef.current) return;
        liveInBufferRef.current = (liveInBufferRef.current + chunk).trim();
        if (liveInBufferRef.current) {
          setLastUserTranscript(liveInBufferRef.current);
        }
      },
      onOutputTranscript: (chunk) => {
        if (!isOpenRef.current) return;
        liveOutBufferRef.current = liveOutBufferRef.current + chunk;
        const cleanOut = liveOutBufferRef.current.trim();
        if (cleanOut) {
          setLastAiReply(cleanOut);
        }
      },
      onTurnComplete: () => {
        if (!isOpenRef.current) return;
        const inDone = liveInBufferRef.current.trim();
        const outDone = liveOutBufferRef.current.trim();
        if (inDone) {
          setTranscriptHistory((prev) => [...prev, `Tu: ${inDone}`]);
          liveInBufferRef.current = '';
        }
        if (outDone) {
          setTranscriptHistory((prev) => [...prev, `Capo Cantiere: ${outDone}`]);
          liveOutBufferRef.current = '';
        }
      },
      onToolAddQuoteItem: (item) => {
        if (!isOpenRef.current) return;
        handleLiveToolQuoteItem(item);
      },
      onSharpnessChange: (issue) => {
        if (!isOpenRef.current) return;
        setSharpnessIssue(issue);
      },
      onFrameSent: (frame) => {
        if (!isOpenRef.current) return;
        // Save only crisp sharpness-gated frames into room memory & A4 PDF captures
        const now = Date.now();
        const heading = headingRef.current;
        const yawShift = Math.abs(shortestAngleDelta(lastKeyFrameRef.current.heading, heading));
        const elapsed = now - lastKeyFrameRef.current.ts;
        if (roomFramesRef.current.length === 0 || yawShift >= 18 || elapsed >= 4000) {
          const nextSeq = roomFramesRef.current.length + 1;
          const entry: Scan360CapturedFrame = {
            sectorIndex: nextSeq - 1,
            angleDeg: Math.round(heading),
            compassLabel: getCompassLabelForAngle(heading),
            dataUrl: frame.dataUrl,
            base64: frame.base64,
            roomName: currentRoomNameRef.current,
            seqIndex: nextSeq,
          };
          const updated = [...roomFramesRef.current, entry].slice(-8);
          roomFramesRef.current = updated;
          setRoomFrames(updated);
          lastKeyFrameRef.current = { heading, ts: now };
          setCapturedFrames((prev) => [
            { dataUrl: frame.dataUrl, base64: frame.base64 },
            ...prev.slice(0, 11),
          ]);
        }
      },
      onMicError: (message) => {
        if (!isOpenRef.current) return;
        setMicError(message);
        setShowTextBar(true);
      },
      onError: (message) => {
        if (!isOpenRef.current) return;
        setErrorNotice(message);
      },
    });

    // Synchronously unlock Web Audio API inside the explicit user click gesture
    liveClient.unlockAudioContexts();
    liveClient.setPlaybackEnabled(isAudioReplyOnRef.current);
    liveClientRef.current = liveClient;

    void startLiveCamera();

    liveClient.connect(
      {
        categoria: activePresetLocal.categoria || categoria,
        fornitorePreferito: preferredSupplier,
        tariffaOraria: hourlyRate,
        ricaricoPercentuale: markupPct,
        currentRoomName: currentRoomNameRef.current,
        tipoIntervento: selectedIntervention,
        existingItemNames: receiptItems.map((i) => i.nome),
        knownObjectsSummary:
          formatScannedElementsSummaryForAI(scannedElementsRef.current) ||
          formatSpatialMemorySummaryForAI(spatialAnchorsRef.current),
      },
      () => videoRef.current,
    );

    void liveClient.startMicrophone().then((ok) => {
      if (isOpenRef.current) setIsMicLive(ok);
    });
  };

  // Instant barge-in / silence button beside AI response bubble
  const handleReplayOrMuteAi = () => {
    if (liveClientRef.current && isAiSpeaking) {
      liveClientRef.current.interruptPlayback();
      return;
    }

    if (isAiSpeaking || (typeof window !== 'undefined' && window.speechSynthesis?.speaking)) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      isAiSpeakingRef.current = false;
      setIsAiSpeaking(false);
      return;
    }

    setIsAudioReplyOn(true);
    isAudioReplyOnRef.current = true;
    liveClientRef.current?.setPlaybackEnabled(true);
    const textToSpeak = errorNotice || lowVisibilityWarning || lastAiReply;
    if (liveClientRef.current && liveStatusRef.current === 'live') {
      liveClientRef.current.sendTextTurn(`Ripeti brevemente: ${textToSpeak}`);
    } else {
      speakItalian(textToSpeak, true);
    }
  };

  const handlePhotoFile = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorNotice(null);

    // If user picks/snaps a real photo from Briefing screen, transition cleanly into call phase
    if (phaseRef.current === 'briefing') {
      setPhase('call');
      phaseRef.current = 'call';
      if (isAudioReplyOnRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    }

    try {
      const prepared = await preparePhotoFromFile(fileList[0]);
      stopCameraStream();
      const photoObj = { dataUrl: prepared.previewUrl, base64: prepared.dataBase64 };
      const seq = ++requestSeqRef.current;
      flushSync(() => {
        setStaticPhoto(photoObj);
        setCameraStatus('photo');
        setCameraError(null);
        setArBoxes([]);
        setDetectedElementName('');
        setPendingTapMarker({ id: seq, xPct: 50, yPct: 50, label: 'Analisi...' });
      });
      void sendTurnToDirector('', {
        mode: 'inspect_tap',
        tapPoint: { xPct: 50, yPct: 50 },
        photoOverride: photoObj,
        requestId: seq,
      });
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Impossibile leggere la foto selezionata.',
      );
    }
  };

  // 0ms delay tap inspection: paints pulsing marker + "Analisi..." synchronously on pointerdown
  const handleViewportTap = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-hud-overlay="true"]')) return;
    if (phase !== 'call' || (cameraStatus !== 'live' && cameraStatus !== 'photo')) {
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.min(92, Math.max(8, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const yPct = Math.min(82, Math.max(12, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
    const seq = ++requestSeqRef.current;

    flushSync(() => {
      setPendingTapMarker({ id: seq, xPct, yPct, label: 'Analisi...' });
      setErrorNotice(null);
      setLowVisibilityWarning(null);
      setLastAiReply('Analisi...');
    });

    void sendTurnToDirector('', {
      mode: 'inspect_tap',
      tapPoint: { xPct, yPct },
      requestId: seq,
    });
  };

  const handleSubmitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd || isFinalizing) return;
    setCommandInput('');
    if (liveClientRef.current && liveStatusRef.current === 'live') {
      setLastUserTranscript(cmd);
      setTranscriptHistory((prev) => [...prev, `Tu: ${cmd}`]);
      liveOutBufferRef.current = '';
      liveClientRef.current.sendTextTurn(cmd);
      return;
    }
    void sendTurnToDirector(cmd, { mode: 'voice_step' });
  };

  const handleFinishCall = async () => {
    if (isFinalizing) return;
    stopLiveSession();
    abortAudioRecording();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setErrorNotice(null);
    const activePreset = getInterventionPreset(selectedIntervention);
    setIsFinalizing(true);
    try {
      const currentRoomOrdered = [...roomFramesRef.current]
        .sort((a, b) => (a.seqIndex ?? a.sectorIndex) - (b.seqIndex ?? b.sectorIndex))
        .map((f) => ({ ...f, roomName: currentRoomName }));

      const allRoomRecords: ScanRoomCapture[] = [
        ...completedRooms,
        ...(currentRoomOrdered.length > 0
          ? [{ id: `room-current-${Date.now()}`, name: currentRoomName, frames: currentRoomOrdered }]
          : []),
      ];

      const ordered360Frames = allRoomRecords.flatMap((r) => r.frames);

      let framesToUse: Array<{
        dataUrl: string;
        base64: string;
        angleDeg?: number;
        compassLabel?: string;
        roomName?: string;
      }> =
        ordered360Frames.length > 0
          ? ordered360Frames.slice(0, 12).map((f) => ({
              dataUrl: f.dataUrl,
              base64: f.base64,
              angleDeg: f.angleDeg,
              compassLabel: f.compassLabel,
              roomName: f.roomName,
            }))
          : capturedFrames.slice(0, 12).map((f) => ({ ...f, roomName: currentRoomName }));

      if (framesToUse.length === 0 && (cameraStatus === 'live' || cameraStatus === 'photo')) {
        const snap = await captureCompressedFrame();
        if (snap && snap.isUsable) {
          framesToUse = [
            {
              dataUrl: snap.dataUrl,
              base64: snap.base64,
              angleDeg: Math.round(headingRef.current),
              compassLabel: getCompassLabelForAngle(headingRef.current),
              roomName: currentRoomName,
            },
          ];
        }
      }

      const roomSummaries =
        allRoomRecords.length > 0
          ? allRoomRecords.map((r) => ({ name: r.name, frameCount: r.frames.length }))
          : [{ name: currentRoomName, frameCount: framesToUse.length }];

      const sectorsNote =
        allRoomRecords.length > 0
          ? `Rilievo spaziale multi-stanza (${allRoomRecords.length} ${allRoomRecords.length === 1 ? 'ambiente' : 'ambienti'}): ${allRoomRecords
              .map((r) => r.name)
              .join(', ')}. Filtro anti-specchio e fusione duplicati attivi.`
          : '';

      const scannedSummary = formatScannedElementsSummaryForAI(scannedElementsRef.current);
      const anchorsSummary = formatSpatialMemorySummaryForAI(spatialAnchorsRef.current);
      const spatialMemoryNote = [
        scannedSummary ? `Elementi AR univoci verificati (box_2d, anti-duplicazione): ${scannedSummary}.` : '',
        anchorsSummary ? `Ancore spaziali 3D: ${anchorsSummary}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const uniqueArTags = Array.from(
        new Set([
          ...Object.values(scannedElementsRef.current).map((e) => e.label),
          ...arBoxes.map((b) => b.label),
          ...spatialAnchorsRef.current.map((a) => a.label),
        ]),
      );

      await onCompleteCall({
        titolo:
          allRoomRecords.length > 1
            ? `Rilievo Multi-Stanza (${allRoomRecords.map((r) => r.name).join(', ')})`
            : detectedElementName || activePreset.label,
        categoria: activePreset.categoria || categoria,
        materiali: receiptItems,
        oreManodopera: totalLaborHours > 0 ? totalLaborHours : 0,
        capturedFrames: framesToUse,
        rooms: roomSummaries,
        transcriptSummary: [transcriptHistory.join('\n'), sectorsNote, spatialMemoryNote]
          .filter(Boolean)
          .join('\n'),
        arTags: uniqueArTags,
        tipoIntervento: selectedIntervention,
        isScan360: true,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Impossibile generare il preventivo tramite Gemini.';
      setErrorNotice(msg);
      setIsDrawerExpanded(true);
    } finally {
      setIsFinalizing(false);
    }
  };

  const activePreset = useMemo(
    () => getInterventionPreset(selectedIntervention),
    [selectedIntervention],
  );

  // Store a key frame silently in the active room memory (capped to keep payload fast)
  const recordRoomKeyFrame = useCallback(
    (frame: { dataUrl: string; base64: string }, force = false) => {
      const now = Date.now();
      const heading = headingRef.current;
      const yawShift = Math.abs(shortestAngleDelta(lastKeyFrameRef.current.heading, heading));
      const elapsed = now - lastKeyFrameRef.current.ts;

      if (!force && roomFramesRef.current.length > 0 && yawShift < 20 && elapsed < 4500) {
        return;
      }

      const nextSeq = roomFramesRef.current.length + 1;
      const entry: Scan360CapturedFrame = {
        sectorIndex: nextSeq - 1,
        angleDeg: Math.round(heading),
        compassLabel: getCompassLabelForAngle(heading),
        dataUrl: frame.dataUrl,
        base64: frame.base64,
        roomName: currentRoomNameRef.current,
        seqIndex: nextSeq,
      };
      const updated = [...roomFramesRef.current, entry].slice(-8);
      roomFramesRef.current = updated;
      setRoomFrames(updated);
      lastKeyFrameRef.current = { heading, ts: now };
      setCapturedFrames((prev) => [
        { dataUrl: frame.dataUrl, base64: frame.base64 },
        ...prev.slice(0, 11),
      ]);
    },
    [],
  );

  const handleAddRoom = useCallback(async () => {
    let currentFrames = [...roomFramesRef.current].map((f) => ({ ...f, roomName: currentRoomName }));

    if (currentFrames.length === 0 && (cameraStatus === 'live' || cameraStatus === 'photo')) {
      const snap = await captureCompressedFrame();
      if (snap && snap.isUsable) {
        currentFrames = [
          {
            sectorIndex: 0,
            angleDeg: Math.round(headingRef.current),
            compassLabel: getCompassLabelForAngle(headingRef.current),
            dataUrl: snap.dataUrl,
            base64: snap.base64,
            roomName: currentRoomName,
            seqIndex: 1,
          },
        ];
      }
    }

    const sealedRooms: ScanRoomCapture[] = [
      ...completedRooms,
      {
        id: `room-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: currentRoomName,
        frames: currentFrames,
      },
    ];
    setCompletedRooms(sealedRooms);
    const nextRoomName = getNextSuggestedRoomName(sealedRooms.map((r) => r.name));
    setCurrentRoomName(nextRoomName);
    currentRoomNameRef.current = nextRoomName;
    roomFramesRef.current = [];
    setRoomFrames([]);
    lastKeyFrameRef.current = { heading: 0, ts: 0 };
    initialAlphaRef.current = null;
    initialBetaRef.current = null;
    headingRef.current = 0;
    pitchRef.current = 0;
    setCurrentHeadingDeg(0);
    setCurrentPitchDeg(0);
    setLastAiReply(
      `Stanza "${currentRoomName}" salvata in memoria. Ora inquadra "${nextRoomName}" oppure premi "FINE SCANSIONE".`,
    );
    if (liveClientRef.current && liveStatusRef.current === 'live') {
      liveClientRef.current.sendContextUpdate(
        `L'utente ha salvato la stanza "${currentRoomName}" ed è appena entrato nella nuova stanza "${nextRoomName}". Aggiorna il contesto e non duplicare voci già registrate.`,
      );
    } else if (isAudioReplyOnRef.current) {
      speakItalian(`Stanza ${currentRoomName} salvata. Passa pure a ${nextRoomName}.`);
    }
  }, [cameraStatus, captureCompressedFrame, completedRooms, currentRoomName, speakItalian]);

  // Smooth gyro + pitch orientation tracking (zero speed warnings, zero lockouts)
  useEffect(() => {
    if (!isOpen || phase !== 'call') return;
    if (cameraStatus !== 'live' && cameraStatus !== 'photo') return;

    const onOrientation = (ev: DeviceOrientationEvent) => {
      if (typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
        hasAbsoluteAlphaRef.current = true;
        if (initialAlphaRef.current === null) {
          initialAlphaRef.current = ev.alpha;
          headingRef.current = 0;
          setCurrentHeadingDeg(0);
        } else {
          const relHeading = normalizeDegrees(initialAlphaRef.current - ev.alpha);
          headingRef.current = relHeading;
          setCurrentHeadingDeg(Math.round(relHeading));
        }
      }

      if (typeof ev.beta === 'number' && Number.isFinite(ev.beta)) {
        if (initialBetaRef.current === null) {
          initialBetaRef.current = ev.beta;
          pitchRef.current = 0;
          setCurrentPitchDeg(0);
        } else {
          const relPitch = Math.max(-65, Math.min(65, ev.beta - initialBetaRef.current));
          pitchRef.current = relPitch;
          setCurrentPitchDeg(Math.round(relPitch));
        }
      }
    };

    // Optional rotationRate fallback when alpha compass isn't emitted
    const onMotion = (ev: DeviceMotionEvent) => {
      if (hasAbsoluteAlphaRef.current) return;
      const rate = ev.rotationRate;
      if (!rate) return;
      const now = performance.now();
      if (lastMotionTsRef.current === 0) {
        lastMotionTsRef.current = now;
        return;
      }
      const dt = Math.min(0.15, (now - lastMotionTsRef.current) / 1000);
      lastMotionTsRef.current = now;

      const yawRate = typeof rate.alpha === 'number' && Number.isFinite(rate.alpha) ? rate.alpha : 0;
      const pitchRate = typeof rate.beta === 'number' && Number.isFinite(rate.beta) ? rate.beta : 0;
      if (Math.abs(yawRate) > 0.6) {
        const nextYaw = normalizeDegrees(headingRef.current - yawRate * dt);
        headingRef.current = nextYaw;
        setCurrentHeadingDeg(Math.round(nextYaw));
      }
      if (Math.abs(pitchRate) > 0.6) {
        const nextPitch = Math.max(-65, Math.min(65, pitchRef.current + pitchRate * dt));
        pitchRef.current = nextPitch;
        setCurrentPitchDeg(Math.round(nextPitch));
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('devicemotion', onMotion);
    };
  }, [cameraStatus, isOpen, phase]);

  // Live video frames (768x768 @ 1 FPS, Sharpness Gate filtered) and 16kHz PCM audio
  // are streamed continuously over WebSocket by GeminiLiveSessionClient.
  // Legacy 2.5s REST spatial_probe polling loop has been replaced completely.

  const liveTotalMaterials = useMemo(() => {
    const net = receiptItems.reduce((acc, i) => acc + i.quantita * i.prezzoUnitario, 0);
    return net * (1 + markupPct / 100);
  }, [receiptItems, markupPct]);

  const liveTotalEstimate = useMemo(
    () => liveTotalMaterials + totalLaborHours * hourlyRate,
    [liveTotalMaterials, totalLaborHours, hourlyRate],
  );

  if (!isOpen) return null;

  const isLiveWsActive = liveStatus === 'live';
  const voiceState: 'listening' | 'thinking' | 'speaking' | 'muted' = isAiSpeaking
    ? 'speaking'
    : isRecordingAudio || (isLiveWsActive && isMicLive && !isMicMuted)
      ? 'listening'
      : isProcessing || liveStatus === 'connecting'
        ? 'thinking'
        : 'muted';

  const voiceLabel =
    isAiSpeaking
      ? 'In risposta'
      : isRecordingAudio
        ? `REC ${formatRecordingTimer(recordingSeconds)}`
        : liveStatus === 'connecting'
          ? 'Connessione'
          : isLiveWsActive && isMicLive && !isMicMuted
            ? sharpnessIssue === 'motion_blur'
              ? 'Stabilizzo...'
              : 'Live PCM'
            : isLiveWsActive && isMicMuted
              ? 'Mic muto'
              : isLiveWsActive
                ? 'Live'
                : voiceState === 'thinking'
                  ? 'Analisi'
                  : !audioSupported
                    ? 'Usa tastiera'
                    : 'Pronto';

  const inIframe = isRunningInIframe();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PRO SCAN LIVE"
      data-testid="pro-scan-live-modal"
      className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-[#09090b] text-zinc-100"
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
          void handlePhotoFile(e.target.files);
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
          void handlePhotoFile(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* PHASE 1: GUIDED PRE-CALL BRIEFING (Explicit iOS Safari hardware unlock) */}
      {phase === 'briefing' && (
        <div
          data-testid="pro-scan-briefing"
          className="animate-pro-view-in flex h-full w-full flex-col justify-between overflow-y-auto px-5 py-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto flex w-full max-w-lg items-center justify-between">
            <span className="text-xs font-medium tracking-wide text-zinc-400">
              PRO SCAN LIVE · {categoria}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi PRO SCAN LIVE"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-zinc-900/80 text-zinc-300 backdrop-blur-xl transition-transform duration-75 hover:border-white/25 hover:text-zinc-100 active:scale-95"
            >
              <PhoneOff className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mx-auto my-auto w-full max-w-lg py-4">
            <div className="space-y-2 text-left">
              <p className="text-xs font-semibold text-amber-400">
                Scanner Spaziale LiDAR in Tempo Reale
              </p>
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-50 text-balance sm:text-3xl">
                Che intervento devi rilevare?
              </h1>
              <p className="text-xs leading-relaxed text-zinc-400 sm:text-sm">
                Seleziona il tipo di lavoro e cammina liberamente nella stanza: il laser legge i bordi e fissa gli impianti in diretta fino al tuo clic su FINE SCANSIONE.
              </p>
            </div>

            {/* Quick Intervention Picker Pills */}
            <div
              data-testid="scan-intervention-picker"
              className="mt-4 flex flex-wrap gap-2"
            >
              {SCAN_INTERVENTION_PRESETS.map((preset) => {
                const selected = preset.id === selectedIntervention;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`intervention-pill-${preset.id}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedIntervention(preset.id)}
                    className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-transform duration-75 active:scale-95 ${
                      selected
                        ? 'border-amber-400 bg-amber-500 text-zinc-950 shadow-sm'
                        : 'border-white/12 bg-zinc-900/80 text-zinc-200 hover:border-amber-500/50 hover:text-amber-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Clean spatial step overview (zero percentages, zero manual photos) */}
            <ol className="mt-5 divide-y divide-white/10 rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-xl">
              {activePreset.steps.map((step) => (
                <li key={step.step} className="flex items-center gap-3.5 px-4 py-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/35 bg-zinc-950 font-mono text-xs font-bold text-amber-400 tabular-nums">
                    {step.step}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-zinc-100">
                      {step.shortLabel}
                    </p>
                    <p className="truncate text-[11px] text-zinc-400">{step.instruction}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-400/90">
                    Zona {step.step}
                  </span>
                </li>
              ))}
            </ol>

            <div className="mt-5">
              <button
                type="button"
                data-testid="pro-scan-unlock-btn"
                onClick={handleUnlockAndStartCall}
                className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-amber-500 px-6 py-3 text-sm font-bold text-zinc-950 shadow-[0_0_0_1px_rgba(255,255,255,0.18)_inset] transition-transform duration-75 hover:bg-amber-400 active:scale-95"
              >
                <ScanLine className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                <span>AVVIA SCANSIONE SPAZIALE</span>
              </button>
            </div>
          </div>

          <p className="mx-auto max-w-lg text-center text-[11px] text-zinc-500">
            Flusso video continuo silenzioso con rilevamento bordi, memoria anti-specchio e ancore 3D in diretta.
          </p>
        </div>
      )}

      {/* PHASE 2: ACTIVE VIDEO & VOICE CALL */}
      {phase === 'call' && (
        <>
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
                alt="Foto acquisita in chiamata"
                data-testid="pro-scan-real-photo"
                className="h-full w-full object-contain pointer-events-none"
              />
            )}

            {cameraStatus === 'starting' && (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
                <Loader2 className="h-7 w-7 animate-spin text-amber-400" aria-hidden="true" />
                <p className="text-sm font-medium text-zinc-300">
                  Attivazione fotocamera posteriore...
                </p>
              </div>
            )}

            {cameraStatus === 'error' && (
              <div
                data-testid="pro-scan-camera-error"
                className="flex h-full w-full flex-col items-center justify-center px-5 pt-16 pb-32 text-center"
              >
                <div className="w-full max-w-md space-y-5 rounded-2xl border border-white/10 bg-zinc-900/85 p-6 backdrop-blur-xl">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-zinc-950 text-amber-400">
                    <Video className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="font-display text-lg font-semibold text-zinc-100">
                      Video live non disponibile
                    </h2>
                    <p className="text-xs leading-relaxed text-zinc-400">{cameraError}</p>
                    {inIframe && (
                      <p className="text-[11px] text-amber-300/90">
                        Se sei nell&apos;anteprima iframe, puoi usare subito la fotocamera nativa qui sotto.
                      </p>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      data-testid="pro-scan-fallback-camera-btn"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-zinc-950 transition-transform duration-75 hover:bg-amber-400 active:scale-95"
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      <span>Scatta foto con fotocamera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void startLiveCamera()}
                      className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-950/70 px-4 py-2 text-xs font-medium text-zinc-200 transition-transform duration-75 hover:border-white/25 active:scale-95"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                      <span>Riprova video live</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-950/70 px-4 py-2 text-xs font-medium text-zinc-300 transition-transform duration-75 hover:border-white/25 active:scale-95"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                      <span>Carica dalla galleria</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {(cameraStatus === 'live' || cameraStatus === 'photo') && (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 to-transparent" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/92 via-black/45 to-transparent" />

                <LaserScanOverlay
                  active={!isDrawerExpanded}
                  videoElement={videoRef.current}
                  staticPhotoUrl={cameraStatus === 'photo' ? staticPhoto?.dataUrl ?? null : null}
                  currentRoomName={currentRoomName}
                  totalRoomsCount={completedRooms.length + 1}
                  spatialAnchors={spatialAnchors}
                  scannedElements={scannedElements}
                  currentHeadingDeg={currentHeadingDeg}
                  currentPitchDeg={currentPitchDeg}
                  isProbingBackground={isProbingBackground}
                  gyroPermissionState={gyroPermissionState}
                />

                {pendingTapMarker && (
                  <div
                    key={pendingTapMarker.id}
                    data-testid="tap-inspect-marker"
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                    style={{ left: `${pendingTapMarker.xPct}%`, top: `${pendingTapMarker.yPct}%` }}
                  >
                    <span className="absolute inset-0 flex h-12 w-12 animate-ping items-center justify-center rounded-full border border-amber-400/70 bg-amber-500/15" />
                    <span className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-amber-400 bg-zinc-950/60 backdrop-blur-sm">
                      <Crosshair className="h-4 w-4 text-amber-400" aria-hidden="true" />
                    </span>
                    <span
                      data-testid="tap-inspect-label"
                      className="absolute left-1/2 top-14 -translate-x-1/2 whitespace-nowrap rounded-md border border-amber-400/60 bg-zinc-950/90 px-2 py-0.5 text-[11px] font-semibold text-amber-300 shadow-sm backdrop-blur-md"
                    >
                      {pendingTapMarker.label}
                    </span>
                  </div>
                )}

                {arBoxes.map((box, index) => (
                  <div
                    key={box.id ?? `ar-${index}`}
                    data-testid={index === arBoxes.length - 1 ? 'ar-highlight-box' : 'ar-highlight-secondary'}
                    className="pointer-events-none absolute rounded-xl border border-emerald-400/90 bg-emerald-500/10"
                    style={{
                      left: `${Math.min(76, Math.max(4, box.xPct))}%`,
                      top: `${Math.min(58, Math.max(14, box.yPct))}%`,
                      width: `${Math.min(88, Math.max(16, box.widthPct))}%`,
                      height: `${Math.min(48, Math.max(16, box.heightPct))}%`,
                    }}
                  >
                    <div className="absolute top-2 left-2 inline-flex max-w-[92%] items-center rounded-md bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-zinc-950 shadow-sm">
                      <span className="truncate">{box.label}</span>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          {/* TOP BAR WITH DYNAMIC ISLAND SOUNDWAVE */}
          <header
            data-hud-overlay="true"
            className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 px-3 py-2.5 pt-[max(0.6rem,env(safe-area-inset-top))]"
          >
            {/* Dynamic Island centered/left indicator */}
            <div
              data-testid="pro-scan-status-pill"
              className="inline-flex h-10 min-w-0 items-center gap-2.5 rounded-full border border-white/10 bg-zinc-950/85 px-3.5 backdrop-blur-xl"
            >
              <DynamicIslandWave state={voiceState} />
              <span
                data-testid="pro-scan-voice-status"
                className="truncate text-xs font-medium text-zinc-100 whitespace-nowrap"
              >
                {voiceLabel}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                data-testid="live-receipt-total"
                className="inline-flex h-10 items-center rounded-full border border-white/10 bg-zinc-950/85 px-3 font-mono text-xs font-semibold text-amber-400 tabular-nums backdrop-blur-xl"
              >
                {formatEuro(liveTotalEstimate)}
              </span>

              {cameraStatus === 'photo' && (
                <button
                  type="button"
                  onClick={() => void startLiveCamera()}
                  aria-label="Torna al video live"
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-emerald-500/40 bg-zinc-950/85 px-3 text-xs font-medium text-emerald-300 backdrop-blur-xl transition-transform duration-75 active:scale-95"
                >
                  <Video className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Live</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const next = !isAudioReplyOn;
                  liveClientRef.current?.setPlaybackEnabled(next);
                  if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                    isAiSpeakingRef.current = false;
                    setIsAiSpeaking(false);
                  }
                  setIsAudioReplyOn(next);
                }}
                aria-label={isAudioReplyOn ? 'Disattiva audio risposta' : 'Attiva audio risposta'}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-zinc-950/85 text-zinc-200 backdrop-blur-xl transition-transform duration-75 hover:border-white/25 active:scale-95"
              >
                {isAudioReplyOn ? (
                  <Volume2 className="h-4 w-4 text-amber-400" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Chiudi chiamata PRO SCAN LIVE"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-red-600 text-white transition-transform duration-75 hover:bg-red-500 active:scale-95"
              >
                <PhoneOff className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* NON-OVERLAPPING BOTTOM DOCK: Floating AI bubble + WhatsApp PTT & Quick-Reply Bar */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col justify-end">
            {(cameraStatus === 'live' || cameraStatus === 'photo') && !isDrawerExpanded && (
              <div
                data-hud-overlay="true"
                className="pointer-events-auto animate-pro-view-in mx-auto mb-2 w-full max-w-xl space-y-2 px-3"
              >
                {lastUserTranscript && (
                  <div
                    data-testid="pro-scan-user-transcript"
                    className="rounded-xl border border-amber-500/45 bg-zinc-950/90 px-3.5 py-2 text-xs text-amber-200 backdrop-blur-xl"
                  >
                    “{lastUserTranscript}”
                  </div>
                )}

                <div className="rounded-2xl border border-white/10 bg-zinc-900/82 px-3.5 py-2.5 backdrop-blur-xl">
                  <div className="flex items-start justify-between gap-2.5">
                    <p
                      data-testid="pro-scan-ai-reply"
                      className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-100"
                    >
                      <span className="mr-1.5 font-semibold text-amber-400">Capo Cantiere:</span>
                      {errorNotice || lowVisibilityWarning || lastAiReply}
                    </p>

                    <button
                      type="button"
                      data-testid="pro-scan-ai-replay-mute-btn"
                      onClick={handleReplayOrMuteAi}
                      aria-label={isAiSpeaking ? 'Silenzia risposta AI' : 'Riascolta risposta AI'}
                      className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-transform duration-75 active:scale-95 ${
                        isAiSpeaking
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/15 bg-zinc-950/80 text-zinc-200 hover:border-amber-500/50 hover:text-amber-300'
                      }`}
                    >
                      {isAiSpeaking ? (
                        <>
                          <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Muto</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                          <span>Riascolta</span>
                        </>
                      )}
                    </button>
                  </div>

                  {followUpQuestions.length > 0 && (
                    <div
                      data-testid="expert-followup-pills"
                      className="mt-2 flex flex-wrap gap-1.5"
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
                          className="min-h-[34px] rounded-lg border border-amber-500/35 bg-zinc-950/85 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition-transform duration-75 hover:border-amber-400 active:scale-95 disabled:opacity-50 disabled:active:scale-100"
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {showTextBar && (cameraStatus === 'live' || cameraStatus === 'photo') && (
                  <form onSubmit={handleSubmitCommand} className="flex items-center gap-2">
                    <input
                      type="text"
                      enterKeyHint="send"
                      value={commandInput}
                      onChange={(e) => setCommandInput(e.target.value)}
                      placeholder="Scrivi o detta con la tastiera..."
                      aria-label="Messaggio per il Capo Cantiere"
                      className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-white/15 bg-zinc-950/92 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 backdrop-blur-xl focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isProcessing || isFinalizing || !commandInput.trim()}
                      aria-label="Invia messaggio"
                      className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 transition-transform duration-75 active:scale-95 disabled:opacity-40 disabled:active:scale-100"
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

            {/* BOTTOM GLASS WALKIE-TALKIE BAR & LIVE RECEIPT DRAWER */}
            <section
              data-hud-overlay="true"
              data-testid="pro-scan-bottom-drawer"
              className={`pointer-events-auto flex w-full flex-col border-t border-white/10 bg-zinc-950/90 backdrop-blur-xl transition-all duration-200 pb-[max(0.6rem,env(safe-area-inset-bottom))] ${
                isDrawerExpanded ? 'max-h-[72dvh]' : ''
              }`}
            >
              {showTextBar && cameraStatus !== 'live' && cameraStatus !== 'photo' && (
                <form
                  onSubmit={handleSubmitCommand}
                  className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2 sm:px-5"
                >
                  <input
                    type="text"
                    enterKeyHint="send"
                    value={commandInput}
                    onChange={(e) => setCommandInput(e.target.value)}
                    placeholder="Scrivi al Capo Cantiere live..."
                    aria-label="Messaggio per il Capo Cantiere"
                    className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-white/15 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isProcessing || isFinalizing || !commandInput.trim()}
                    aria-label="Invia messaggio"
                    className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 transition-transform duration-75 active:scale-95 disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              )}
              <div className="flex items-center justify-between gap-2 px-3.5 pt-2 pb-1.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  {errorNotice ? (
                    <p
                      data-testid="pro-scan-real-error"
                      className="flex items-center gap-1.5 truncate text-xs font-medium text-red-300"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                      <span className="truncate">{errorNotice}</span>
                    </p>
                  ) : detectedElementName ? (
                    <p data-testid="detected-element-text" className="truncate text-xs text-emerald-300">
                      <span className="font-semibold">Rilevato:</span> {detectedElementName}
                    </p>
                  ) : micError ? (
                    <p className="truncate text-xs text-amber-300">{micError}</p>
                  ) : (
                    <p className="truncate text-[11px] text-zinc-400">
                      {receiptItems.length > 0
                        ? `${receiptItems.length} voci · ${formatEuro(liveTotalEstimate)}`
                        : 'Tocca per ancorare'}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="add-room-btn"
                    onClick={() => void handleAddRoom()}
                    disabled={isFinalizing || (cameraStatus !== 'live' && cameraStatus !== 'photo')}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-950/60 px-2.5 text-[11px] font-semibold text-emerald-300 transition-transform duration-75 hover:bg-emerald-900/60 active:scale-95 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Nuova Stanza</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsDrawerExpanded((v) => !v)}
                    aria-expanded={isDrawerExpanded}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-zinc-900/90 px-2.5 text-[11px] font-medium text-zinc-200 transition-transform duration-75 hover:border-white/25 active:scale-95"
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
              </div>

              {/* Multi-Room Memory Strip + Full-Width Primary Finish CTA */}
              <div className="space-y-1.5 px-3.5 pb-1.5 sm:px-5">
                <div
                  data-testid="multi-room-memory-strip"
                  className="no-scrollbar flex items-center gap-1.5 overflow-x-auto"
                >
                  {completedRooms.map((rm) => (
                    <span
                      key={rm.id}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-950/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 whitespace-nowrap"
                    >
                      <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      {rm.name}
                    </span>
                  ))}
                  <span className="inline-flex shrink-0 items-center rounded-md border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300 whitespace-nowrap">
                    ● {currentRoomName}
                    {Object.keys(scannedElements).length > 0
                      ? ` · ${Object.keys(scannedElements).length} rilevati`
                      : spatialAnchors.length > 0
                        ? ` · ${spatialAnchors.length} ancore`
                        : ''}
                  </span>
                  {liveToolToast && (
                    <span
                      data-testid="live-tool-toast"
                      className="inline-flex shrink-0 items-center rounded-md border border-emerald-400/55 bg-emerald-950/75 px-2 py-0.5 text-[10px] font-bold text-emerald-200 whitespace-nowrap"
                    >
                      {liveToolToast}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="finish-scan-generate-btn"
                  disabled={
                    isFinalizing ||
                    (capturedFrames.length === 0 &&
                      roomFrames.length === 0 &&
                      completedRooms.length === 0 &&
                      receiptItems.length === 0 &&
                      transcriptHistory.length === 0 &&
                      cameraStatus !== 'live' &&
                      cameraStatus !== 'photo')
                  }
                  onClick={() => void handleFinishCall()}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 text-xs font-extrabold text-zinc-950 transition-transform duration-75 hover:bg-amber-400 active:scale-95 disabled:opacity-40 disabled:active:scale-100 whitespace-nowrap"
                >
                  {isFinalizing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <>
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>FINE SCANSIONE</span>
                    </>
                  )}
                </button>
              </div>

              {/* Single-row swipeable quick-reply pills for noisy job sites */}
              <div
                data-testid="quick-reply-pills"
                className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3.5 pb-2 sm:px-5"
              >
                {QUICK_REPLY_PILLS.map((label) => (
                  <button
                    key={label}
                    type="button"
                    disabled={isProcessing || isFinalizing}
                    onClick={() => {
                      if (liveClientRef.current && liveStatusRef.current === 'live') {
                        setLastUserTranscript(label);
                        setTranscriptHistory((prev) => [...prev, `Tu: ${label}`]);
                        liveOutBufferRef.current = '';
                        liveClientRef.current.sendTextTurn(label);
                      } else {
                        void sendTurnToDirector(label, { mode: 'voice_step' });
                      }
                    }}
                    className="min-h-[34px] shrink-0 rounded-lg border border-white/12 bg-zinc-900/90 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition-transform duration-75 hover:border-amber-500/50 hover:text-amber-300 active:scale-95 disabled:opacity-45 disabled:active:scale-100 whitespace-nowrap"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Full-width Hands-Free Live PCM Mic Control (with automatic barge-in) */}
              <div className="flex items-center gap-2 px-3.5 pb-2 sm:px-5">
                <button
                  type="button"
                  data-testid="pro-scan-audio-toggle-btn"
                  disabled={isFinalizing}
                  aria-label={
                    liveStatus === 'live'
                      ? isMicMuted
                        ? 'Riattiva microfono live'
                        : 'Silenzia microfono live'
                      : isRecordingAudio
                        ? 'Invia messaggio vocale registrato'
                        : 'Tocca per parlare e registrare la voce'
                  }
                  aria-pressed={liveStatus === 'live' ? !isMicMuted : isRecordingAudio}
                  onClick={handleToggleAudioRecording}
                  className={`no-callout inline-flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-bold transition-transform duration-75 active:scale-95 disabled:opacity-45 disabled:active:scale-100 whitespace-nowrap ${
                    liveStatus === 'live' && !isMicMuted
                      ? 'border border-emerald-500/60 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                      : liveStatus === 'live' && isMicMuted
                        ? 'border border-white/15 bg-zinc-900 text-zinc-300 hover:border-amber-500/50 hover:text-amber-200'
                        : isRecordingAudio
                          ? 'bg-red-600 text-white ring-2 ring-red-400/70'
                          : 'border border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  }`}
                >
                  {liveStatus === 'live' && !isMicMuted ? (
                    <>
                      <span
                        data-testid="recording-pulse-dot"
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-emerald-400"
                      />
                      <Mic className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
                      <span>MIC LIVE · PARLA ORA</span>
                    </>
                  ) : liveStatus === 'live' && isMicMuted ? (
                    <>
                      <Mic className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                      <span>RIATTIVA MICROFONO</span>
                    </>
                  ) : isRecordingAudio ? (
                    <>
                      <span
                        data-testid="recording-pulse-dot"
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-white"
                      />
                      <span>INVIA VOCALE</span>
                      <span
                        data-testid="recording-timer"
                        className="font-mono text-xs font-semibold tabular-nums text-red-100"
                      >
                        {formatRecordingTimer(recordingSeconds)}
                      </span>
                      <Square className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                      <span>TOCCA PER PARLARE</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="pro-scan-keyboard-toggle-btn"
                  aria-label={showTextBar ? 'Nascondi tastiera' : 'Scrivi messaggio'}
                  aria-expanded={showTextBar}
                  onClick={() => setShowTextBar((v) => !v)}
                  className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-transform duration-75 active:scale-95 ${
                    showTextBar
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                      : 'border-white/12 bg-zinc-900 text-zinc-300 hover:border-white/25 hover:text-zinc-100'
                  }`}
                >
                  <Keyboard className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {isDrawerExpanded && (
                <div className="space-y-3 overflow-y-auto border-t border-white/10 px-3.5 py-3 sm:px-5">
                  {errorNotice && (
                    <div className="rounded-xl border border-red-500/35 bg-red-950/30 p-3 text-xs leading-relaxed text-red-200">
                      <strong className="font-semibold text-red-300">Errore API: </strong>
                      {errorNotice}
                    </div>
                  )}

                  <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-3.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-zinc-200">
                      <span>Voci rilevate ({receiptItems.length})</span>
                      <span className="font-mono text-amber-400 tabular-nums">
                        {formatEuro(liveTotalEstimate)}
                      </span>
                    </div>
                    {receiptItems.length === 0 ? (
                      <p className="mt-1.5 text-xs text-zinc-400">
                        Nessuna voce ancora inserita. Tocca per parlare o usa le risposte rapide.
                      </p>
                    ) : (
                      <div className="mt-2.5 divide-y divide-white/5 text-xs">
                        {receiptItems.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 py-2 text-zinc-200"
                          >
                            <span className="min-w-0 truncate">
                              {item.nome} ({item.quantita} {item.unita})
                            </span>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="font-mono text-zinc-300 tabular-nums">
                                {formatEuro(item.quantita * item.prezzoUnitario)}
                              </span>
                              <button
                                type="button"
                                aria-label={`Rimuovi ${item.nome}`}
                                onClick={() =>
                                  setReceiptItems((prev) => prev.filter((i) => i.id !== item.id))
                                }
                                className="rounded p-1 text-zinc-500 transition-transform duration-75 hover:bg-red-950/60 hover:text-red-400 active:scale-95"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        ))}
                        {totalLaborHours > 0 && (
                          <div className="flex items-center justify-between pt-2 text-zinc-400">
                            <span>Manodopera stimata ({totalLaborHours} h)</span>
                            <span className="font-mono tabular-nums">
                              {formatEuro(totalLaborHours * hourlyRate)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {transcriptHistory.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-white/10 bg-zinc-950/70 p-3.5 text-xs text-zinc-300">
                      <p className="text-[11px] font-semibold text-amber-400">
                        Trascrizione recente
                      </p>
                      {transcriptHistory.slice(-6).map((line, i) => (
                        <p key={i} className="leading-snug text-zinc-300">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
