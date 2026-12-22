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
  Send,
  Sparkles,
  Trash2,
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
import { preparePhotoFromFile, preparePhotoFromUrl } from '../utils/imagePrep';
import { LOW_VISIBILITY_MESSAGE, assessFrameQuality } from '../utils/visionQuality';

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

const SAMPLE_SCENES: Array<{
  id: string;
  label: string;
  categoria: TradeCategory;
  imageUrl: string;
}> = [
  {
    id: 'pipe',
    label: 'Sifone e Scarico',
    categoria: 'Idraulica',
    imageUrl: '/src/assets/images/sample_plumbing_leak_1797457497096.jpg',
  },
  {
    id: 'panel',
    label: 'Quadro Elettrico',
    categoria: 'Elettricità',
    imageUrl: '/src/assets/images/sample_electrical_panel_1797457497494.jpg',
  },
  {
    id: 'wall',
    label: 'Parete da Rasare',
    categoria: 'Muratura',
    imageUrl: '/src/assets/images/sample_masonry_crack_1797457495346.jpg',
  },
];

const AR_PRESET_TAGS: Array<{ label: string; tone: 'amber' | 'emerald' }> = [
  { label: 'ZONA INTERVENTO', tone: 'amber' },
  { label: 'IMPIANTO RILEVATO', tone: 'emerald' },
  { label: 'QUADRO ELETTRICO', tone: 'amber' },
  { label: 'SCARICO / TUBAZIONE', tone: 'emerald' },
];

const QUICK_TECHNICAL_REPLIES = [
  'Confermo misure standard',
  'Tubo da 40mm',
  'Parete in mattoni',
  'Quadro 16A',
  'Sostituzione completa',
];

function getDefaultArTag(category: TradeCategory): { label: string; tone: 'amber' | 'emerald' } {
  switch (category) {
    case 'Muratura':
      return { label: 'PARETE SELEZIONATA', tone: 'amber' };
    case 'Idraulica':
      return { label: 'IMPIANTO IDRAULICO', tone: 'emerald' };
    case 'Elettricità':
      return { label: 'IMPIANTO ELETTRICO', tone: 'emerald' };
    default:
      return { label: 'ZONA INTERVENTO', tone: 'amber' };
  }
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
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
    setTimeout(() => void ctx.close().catch(() => {}), 260);
  } catch {
    // Ignore audio restrictions
  }
}

function triggerHapticPulse() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([24, 16, 32]);
    }
  } catch {
    // Ignore vibrate restrictions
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
  const [stage, setStage] = useState<'capture' | 'photo'>('capture');
  const [activePhoto, setActivePhoto] = useState<{ dataUrl: string; base64: string } | null>(null);
  const [activeCategory, setActiveCategory] = useState<TradeCategory>(categoria);
  const [isAudioReplyOn, setIsAudioReplyOn] = useState(true);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [isDrawerExpanded, setIsDrawerExpanded] = useState(false);

  const [commandInput, setCommandInput] = useState('');
  const [lastAiReply, setLastAiReply] = useState<string>(
    'Tocca un punto sulla foto per evidenziarlo e farlo analizzare dall\'AI.',
  );
  const [detectedElementName, setDetectedElementName] = useState<string>('');
  const [lowVisibilityWarning, setLowVisibilityWarning] = useState<string | null>(null);
  const [pendingTapMarker, setPendingTapMarker] = useState<{ xPct: number; yPct: number } | null>(null);
  const [followUpQuestions, setFollowUpQuestions] = useState<TechnicalFollowUpQuestion[]>([]);
  const [transcriptHistory, setTranscriptHistory] = useState<string[]>([]);
  const [arBoxes, setArBoxes] = useState<ArHighlightBox[]>([]);
  const [selectedTagPreset, setSelectedTagPreset] = useState<{
    label: string;
    tone: 'amber' | 'emerald';
  } | null>(null);
  const [capturedFrames, setCapturedFrames] = useState<Array<{ dataUrl: string; base64: string }>>(
    [],
  );
  const [receiptItems, setReceiptItems] = useState<MaterialItem[]>([]);
  const [totalLaborHours, setTotalLaborHours] = useState<number>(0);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ xPct: number; yPct: number; id: string } | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const voiceInputRef = useRef<HTMLInputElement | null>(null);

  // Reset modal state on open
  useEffect(() => {
    if (!isOpen) return;
    setStage('capture');
    setActivePhoto(null);
    setActiveCategory(categoria);
    setArBoxes([]);
    setCapturedFrames([]);
    setTranscriptHistory([]);
    setReceiptItems([]);
    setTotalLaborHours(0);
    setIsProcessing(false);
    setIsFinalizing(false);
    setIsDrawerExpanded(false);
    setErrorNotice(null);
    setSelectedTagPreset(null);
    setDetectedElementName('');
    setLowVisibilityWarning(null);
    setPendingTapMarker(null);
    setFollowUpQuestions([]);
    setCommandInput('');
    setLastAiReply('Tocca un punto sulla foto per evidenziarlo e farlo analizzare dall\'AI.');
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsAiSpeaking(false);
    };
  }, [isOpen, categoria]);

  const speakItalian = useCallback(
    (text: string) => {
      if (!isAudioReplyOn) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'it-IT';
        utterance.rate = 1.05;
        utterance.onstart = () => setIsAiSpeaking(true);
        utterance.onend = () => setIsAiSpeaking(false);
        utterance.onerror = () => setIsAiSpeaking(false);
        window.speechSynthesis.speak(utterance);
      } catch {
        setIsAiSpeaking(false);
      }
    },
    [isAudioReplyOn],
  );

  const exportPhotoWithCrosshairAndQuality = useCallback(
    async (
      sourceDataUrl: string,
      tapPoint?: { xPct: number; yPct: number },
    ): Promise<{
      base64: string;
      dataUrl: string;
      isUsable: boolean;
      qualityMessage: string;
    } | null> => {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const maxW = 960;
          const naturalW = img.naturalWidth || img.width;
          const naturalH = img.naturalHeight || img.height;
          const scale = Math.min(1, maxW / Math.max(1, naturalW));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(naturalW * scale));
          canvas.height = Math.max(1, Math.round(naturalH * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }

          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const report = assessFrameQuality(imgData.data, canvas.width, canvas.height);

          let outDataUrl = canvas.toDataURL('image/jpeg', 0.8);
          if (tapPoint && report.isUsable) {
            const cx = (tapPoint.xPct / 100) * canvas.width;
            const cy = (tapPoint.yPct / 100) * canvas.height;
            ctx.save();
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(cx, cy, Math.max(16, Math.min(canvas.width, canvas.height) * 0.055), 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx - 12, cy);
            ctx.lineTo(cx + 12, cy);
            ctx.moveTo(cx, cy - 12);
            ctx.lineTo(cx, cy + 12);
            ctx.stroke();
            ctx.restore();
            outDataUrl = canvas.toDataURL('image/jpeg', 0.8);
          }

          resolve({
            dataUrl: outDataUrl,
            base64: outDataUrl.split(',')[1] ?? '',
            isUsable: report.isUsable,
            qualityMessage: report.message,
          });
        };
        img.onerror = () => resolve(null);
        img.src = sourceDataUrl;
      });
    },
    [],
  );

  const sendAnalysisStep = useCallback(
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
      const targetPhoto = opts?.photoOverride ?? activePhoto;
      if (!targetPhoto) {
        setErrorNotice('Scatta prima una foto con la fotocamera iPhone.');
        return;
      }
      if (scanMode === 'voice_step' && !clean) return;

      setIsProcessing(true);
      setErrorNotice(null);
      setLowVisibilityWarning(null);
      if (clean) {
        setTranscriptHistory((prev) => [...prev, clean]);
      }

      try {
        const evaluated = await exportPhotoWithCrosshairAndQuality(
          targetPhoto.dataUrl,
          opts?.tapPoint,
        );

        // Hard zero-hallucination gate: dark/covered/blank photos never invent items
        if (!evaluated || !evaluated.isUsable) {
          setLowVisibilityWarning(LOW_VISIBILITY_MESSAGE);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(LOW_VISIBILITY_MESSAGE);
          speakItalian(LOW_VISIBILITY_MESSAGE);
          return;
        }

        const res = await fetch('/api/pro-scan-step', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: scanMode,
            tapPoint: opts?.tapPoint,
            transcript: clean,
            categoria: activeCategory,
            fornitorePreferito: preferredSupplier,
            tariffaOraria: hourlyRate,
            ricaricoPercentuale: markupPct,
            imageBase64: evaluated.base64,
            imageMimeType: 'image/jpeg',
            existingItemNames: receiptItems.map((i) => i.nome),
            conversationHistory: transcriptHistory.slice(-6),
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Errore connessione analisi AI.');
        }

        const stepRes = data as ProScanStepResponse;

        if (stepRes.visibilityStatus && stepRes.visibilityStatus !== 'clear') {
          setLowVisibilityWarning(LOW_VISIBILITY_MESSAGE);
          setDetectedElementName('');
          setFollowUpQuestions([]);
          setLastAiReply(LOW_VISIBILITY_MESSAGE);
          speakItalian(LOW_VISIBILITY_MESSAGE);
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
              (stepRes.detectedElement ? `Rilevato: ${stepRes.detectedElement}` : 'Area rilevata'),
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
          const newItems: MaterialItem[] = stepRes.addedItems.map((item, idx) => ({
            id: `ps-${Date.now()}-${idx}`,
            nome: item.nome,
            quantita: Number(item.quantita) || 1,
            unita: item.unita || 'pz',
            prezzoUnitario: Number(item.prezzoUnitario) || 0,
          }));
          const addedHours = stepRes.addedItems.reduce(
            (sum, item) => sum + (Number(item.oreManodopera) || 0),
            0,
          );
          setReceiptItems((prev) => [...prev, ...newItems]);
          setTotalLaborHours((prev) => Math.round((prev + addedHours) * 10) / 10);
        }

        if (stepRes.spokenReply) {
          setLastAiReply(stepRes.spokenReply);
          speakItalian(stepRes.spokenReply);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Errore analisi immagine AI.';
        setErrorNotice(msg);
      } finally {
        setIsProcessing(false);
        setPendingTapMarker(null);
      }
    },
    [
      activeCategory,
      activePhoto,
      exportPhotoWithCrosshairAndQuality,
      hourlyRate,
      markupPct,
      preferredSupplier,
      receiptItems,
      speakItalian,
      transcriptHistory,
    ],
  );

  const openPhotoInAr = useCallback(
    (frameObj: { dataUrl: string; base64: string }, nextCategory?: TradeCategory) => {
      if (nextCategory) setActiveCategory(nextCategory);
      setActivePhoto(frameObj);
      setStage('photo');
      setArBoxes([]);
      setLowVisibilityWarning(null);
      setErrorNotice(null);
      setDetectedElementName('');
      setCapturedFrames((prev) => [frameObj, ...prev.slice(0, 2)]);
      setLastAiReply('Foto acquisita! Analisi visiva in corso...');
      setPendingTapMarker({ xPct: 50, yPct: 50 });
      void sendAnalysisStep('', {
        mode: 'inspect_tap',
        tapPoint: { xPct: 50, yPct: 50 },
        photoOverride: frameObj,
      });
    },
    [sendAnalysisStep],
  );

  const handleFileSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorNotice(null);
    try {
      const prepared = await preparePhotoFromFile(fileList[0]);
      openPhotoInAr({ dataUrl: prepared.previewUrl, base64: prepared.dataBase64 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile leggere la foto selezionata.';
      setErrorNotice(msg);
    }
  };

  const handleLoadSampleScene = async (scene: (typeof SAMPLE_SCENES)[number]) => {
    setErrorNotice(null);
    setIsLoadingSample(true);
    try {
      const prepared = await preparePhotoFromUrl(scene.imageUrl, `${scene.id}.jpg`);
      openPhotoInAr(
        { dataUrl: prepared.previewUrl, base64: prepared.dataBase64 },
        scene.categoria,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Errore caricamento scena di esempio.';
      setErrorNotice(msg);
    } finally {
      setIsLoadingSample(false);
    }
  };

  const liveTotalMaterials = useMemo(() => {
    const net = receiptItems.reduce((acc, i) => acc + i.quantita * i.prezzoUnitario, 0);
    return net * (1 + markupPct / 100);
  }, [receiptItems, markupPct]);

  const liveTotalEstimate = useMemo(() => {
    return liveTotalMaterials + totalLaborHours * hourlyRate;
  }, [liveTotalMaterials, totalLaborHours, hourlyRate]);

  const latestAddedItem =
    receiptItems.length > 0 ? receiptItems[receiptItems.length - 1] : null;

  const getViewportPct = (clientX: number, clientY: number) => {
    const el = viewportRef.current;
    if (!el) return { xPct: 50, yPct: 50 };
    const rect = el.getBoundingClientRect();
    const xPct = Math.min(92, Math.max(4, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const yPct = Math.min(82, Math.max(8, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));
    return { xPct, yPct };
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-hud-overlay="true"]')) return;
    if (stage !== 'photo' || !activePhoto) return;
    const { xPct, yPct } = getViewportPct(e.clientX, e.clientY);
    dragStartRef.current = { xPct, yPct, id: `tap-${Date.now()}` };
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const start = dragStartRef.current;
    const curr = getViewportPct(e.clientX, e.clientY);
    const dx = Math.abs(curr.xPct - start.xPct);
    const dy = Math.abs(curr.yPct - start.yPct);
    if (dx > 3 || dy > 3) {
      const tag = selectedTagPreset ?? getDefaultArTag(activeCategory);
      const draftBox: ArHighlightBox = {
        id: start.id,
        label: tag.label,
        tone: tag.tone,
        xPct: Math.min(start.xPct, curr.xPct),
        yPct: Math.min(start.yPct, curr.yPct),
        widthPct: Math.max(16, dx),
        heightPct: Math.max(16, dy),
      };
      setArBoxes((prev) => [...prev.filter((b) => b.id !== start.id).slice(-3), draftBox]);
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || isProcessing || stage !== 'photo' || !activePhoto) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    const curr = getViewportPct(e.clientX, e.clientY);
    const dx = Math.abs(curr.xPct - start.xPct);
    const dy = Math.abs(curr.yPct - start.yPct);

    triggerHapticPulse();
    if (isAudioReplyOn) playArLockChime();

    const targetPoint =
      dx > 3 || dy > 3
        ? {
            xPct: Math.min(start.xPct, curr.xPct) + dx / 2,
            yPct: Math.min(start.yPct, curr.yPct) + dy / 2,
          }
        : { xPct: curr.xPct, yPct: curr.yPct };

    setPendingTapMarker(targetPoint);
    setLastAiReply('Analisi del punto selezionato sulla foto...');
    void sendAnalysisStep('', { mode: 'inspect_tap', tapPoint: targetPoint });
  };

  const handleAnswerFollowUp = (question: string, option: string) => {
    void sendAnalysisStep(`${question} → ${option}`, { mode: 'voice_step' });
  };

  const handleSubmitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd || isProcessing || isFinalizing) return;
    setCommandInput('');
    void sendAnalysisStep(cmd, { mode: 'voice_step' });
  };

  const handleFinishCall = async () => {
    if (isFinalizing) return;
    setIsFinalizing(true);
    try {
      const framesToUse =
        capturedFrames.length > 0
          ? capturedFrames.slice(0, 3)
          : activePhoto
            ? [activePhoto]
            : [];
      const primaryTitle =
        detectedElementName ||
        (arBoxes.length > 0
          ? arBoxes[arBoxes.length - 1].label.replace(/^Rilevato:\s*/i, '')
          : `Intervento ${activeCategory}`);

      await onCompleteCall({
        titolo: primaryTitle,
        categoria: activeCategory,
        materiali: receiptItems,
        oreManodopera: totalLaborHours > 0 ? totalLaborHours : 2,
        capturedFrames: framesToUse,
        transcriptSummary:
          transcriptHistory.length > 0
            ? `Indicazioni PRO SCAN:\n- ${transcriptHistory.join('\n- ')}`
            : detectedElementName
              ? `Elemento rilevato da foto PRO SCAN: ${detectedElementName}.`
              : 'Preventivo generato tramite scansione fotografica PRO SCAN.',
        arTags: arBoxes.map((b) => b.label),
      });
    } finally {
      setIsFinalizing(false);
    }
  };

  if (!isOpen) return null;

  const statusBadge = isFinalizing
    ? { label: 'CREAZIONE...', dot: 'bg-amber-400', text: 'text-amber-300' }
    : isAiSpeaking
      ? { label: 'AI PARLA', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' }
      : isProcessing
        ? { label: 'ANALISI AR...', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' }
        : stage === 'photo'
          ? { label: 'FOTO IPHONE', dot: 'bg-emerald-400', text: 'text-emerald-300' }
          : { label: 'PRO SCAN', dot: 'bg-amber-400', text: 'text-amber-200' };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PRO SCAN AR Fotografico"
      data-testid="pro-scan-live-modal"
      className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-[#050507] text-zinc-100"
    >
      {/* Native iPhone Camera Input (opens Apple Camera directly with zero browser permission popups) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Scatta foto con fotocamera iPhone"
        data-testid="native-iphone-camera-input"
        onChange={(e) => {
          void handleFileSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      {/* Optional Gallery Picker Input */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        aria-label="Carica foto dalla galleria"
        onChange={(e) => {
          void handleFileSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* STAGE 1: ZERO-ERROR CENTRAL iPHONE CAMERA HERO */}
      {stage === 'capture' && (
        <div
          data-testid="pro-scan-capture-hero"
          className="relative flex h-full w-full flex-col items-center justify-center px-5 pt-16 pb-10 text-center"
        >
          {/* Subtle industrial amber glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(245,158,11,0.16),transparent_60%)]"
          />

          <div className="relative z-10 w-full max-w-md space-y-6">
            <div className="space-y-2.5">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-500/40 bg-amber-500/15 shadow-[0_0_32px_rgba(245,158,11,0.28)]">
                <Camera className="h-8 w-8 text-amber-400" aria-hidden="true" />
              </div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-amber-400">
                EDILIX PRO SCAN AR
              </p>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-zinc-100 sm:text-3xl text-balance">
                Scatta il lavoro e analizzalo al tocco
              </h2>
              <p className="text-sm leading-relaxed text-zinc-400">
                Apre direttamente la fotocamera del tuo iPhone senza permessi bloccati né schermate nere.
              </p>
            </div>

            {errorNotice && (
              <div className="rounded-xl border border-red-500/40 bg-red-950/35 p-3 text-xs text-red-200">
                {errorNotice}
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                data-testid="native-iphone-camera-btn"
                onClick={() => cameraInputRef.current?.click()}
                className="flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl bg-amber-500 px-5 py-4 text-sm font-extrabold uppercase tracking-wide text-zinc-950 shadow-[0_10px_34px_rgba(245,158,11,0.38)] transition-transform hover:bg-amber-400 active:scale-[0.98]"
              >
                📸 SCATTA FOTO CON FOTOCAMERA IPHONE
              </button>

              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-[#18181b] px-4 py-2.5 text-xs font-semibold text-zinc-200 hover:border-amber-500/60 hover:text-amber-300"
              >
                <ImagePlus className="h-4 w-4 text-amber-400" aria-hidden="true" />
                Oppure carica una foto dalla Galleria
              </button>
            </div>

            <div className="border-t border-zinc-800 pt-4">
              <p className="mb-2.5 text-[11px] font-medium text-zinc-500">
                Non hai una foto sottomano? Prova un caso reale:
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {SAMPLE_SCENES.map((scene) => (
                  <button
                    key={scene.id}
                    type="button"
                    disabled={isLoadingSample}
                    onClick={() => void handleLoadSampleScene(scene)}
                    className="rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-1.5 text-[11px] font-semibold text-zinc-300 hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-50"
                  >
                    {scene.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 2: FULL-SCREEN INTERACTIVE AR PHOTO VIEWPORT */}
      {stage === 'photo' && activePhoto && (
        <div
          ref={viewportRef}
          data-testid="pro-scan-viewport"
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          className="absolute inset-0 h-full w-full cursor-crosshair select-none touch-none bg-black"
        >
          <img
            src={activePhoto.dataUrl}
            alt="Foto lavoro inquadrata in modalità AR"
            data-testid="native-iphone-photo-preview"
            className="h-full w-full object-contain pointer-events-none"
          />

          {/* Light edge vignettes for readable HUD without darkening the photo */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/65 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/85 to-transparent" />

          {/* Clean AR corner brackets & scan line while processing */}
          <div
            data-testid="pro-scan-hud"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-14 bottom-[32dvh]"
          >
            <div className="absolute left-0 top-0 h-6 w-6 border-l-2 border-t-2 border-amber-400/75" />
            <div className="absolute right-0 top-0 h-6 w-6 border-r-2 border-t-2 border-amber-400/75" />
            <div className="absolute bottom-0 left-0 h-6 w-6 border-b-2 border-l-2 border-amber-400/75" />
            <div className="absolute bottom-0 right-0 h-6 w-6 border-b-2 border-r-2 border-amber-400/75" />
            {isProcessing && (
              <div className="animate-forge-laser absolute inset-x-2 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-400 to-transparent" />
            )}
          </div>

          {/* Pulsing amber reticle on tapped point */}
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

          {/* AR Highlight Boxes (user-drawn or returned by Gemini Vision) */}
          {arBoxes.map((box, index) => {
            const isEmerald = box.tone === 'emerald';
            const isLatest = index === arBoxes.length - 1;
            return (
              <div
                key={box.id ?? `ar-${index}`}
                data-testid={isLatest ? 'ar-highlight-box' : 'ar-highlight-secondary'}
                className={`pointer-events-none absolute rounded-xl border-2 transition-all duration-300 ${
                  isEmerald
                    ? 'border-emerald-400 bg-emerald-500/18 shadow-[0_0_24px_rgba(16,185,129,0.4)]'
                    : 'border-amber-400 bg-amber-500/18 shadow-[0_0_28px_rgba(245,158,11,0.45)]'
                }`}
                style={{
                  left: `${Math.min(76, Math.max(4, box.xPct))}%`,
                  top: `${Math.min(58, Math.max(12, box.yPct))}%`,
                  width: `${Math.min(88, Math.max(16, box.widthPct))}%`,
                  height: `${Math.min(50, Math.max(16, box.heightPct))}%`,
                }}
              >
                <div
                  className={`absolute bottom-2 left-2 inline-flex max-w-[92%] items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold text-zinc-950 shadow ${
                    isEmerald ? 'bg-emerald-400' : 'bg-amber-500'
                  }`}
                >
                  <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{box.label}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ULTRA-CLEAN TOP BAR (always zero overlap on 390px iPhone) */}
      <header
        data-hud-overlay="true"
        className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-black/50 px-3 py-2 backdrop-blur-md pt-[max(0.5rem,env(safe-area-inset-top))]"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            data-testid="pro-scan-status-pill"
            className={`inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-bold tracking-wide whitespace-nowrap ${statusBadge.text}`}
          >
            <span className={`h-2 w-2 rounded-full ${statusBadge.dot}`} aria-hidden="true" />
            {statusBadge.label}
          </span>
          {stage === 'photo' && (
            <button
              type="button"
              data-testid="retake-photo-top-btn"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-300 hover:bg-amber-500/25 whitespace-nowrap"
            >
              <Camera className="h-3 w-3 shrink-0" aria-hidden="true" />
              Nuova Foto
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {stage === 'photo' && (
            <span
              data-testid="live-receipt-total"
              className="rounded-full bg-black/60 px-2.5 py-1 font-mono text-sm font-bold text-amber-400 tabular-nums"
            >
              {formatEuro(liveTotalEstimate)}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsAudioReplyOn((v) => !v)}
            aria-label={isAudioReplyOn ? 'Disattiva voce AI' : 'Attiva voce AI'}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-zinc-200 hover:text-amber-400"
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
            aria-label="Chiudi PRO SCAN"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-zinc-200 hover:text-red-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* STAGE 2 FLOATING DOCK: CAPO CANTIERE QUESTION + SMART iOS KEYBOARD VOICE BAR */}
      {stage === 'photo' && !isDrawerExpanded && (
        <div
          data-hud-overlay="true"
          className="absolute inset-x-3 bottom-[calc(min(20dvh,100px)+0.5rem)] z-20 mx-auto max-w-2xl space-y-1.5"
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
                    {followUpQuestions.length > 1 && (
                      <span className="mr-1.5 inline-flex rounded bg-amber-500/20 px-1 py-0.5 align-middle font-mono text-[9px] text-amber-200">
                        1/{followUpQuestions.length}
                      </span>
                    )}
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
                      onClick={() => handleAnswerFollowUp(activeFq.question, opt)}
                      className="shrink-0 whitespace-nowrap rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-100 transition-colors hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-50"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* SMART iOS KEYBOARD VOICE BAR (always works inside Safari & Google AI Studio) */}
          <div
            data-testid="ios-native-dictation-bar"
            className="space-y-1.5 rounded-2xl border border-emerald-500/45 bg-black/82 px-3 py-2 backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => voiceInputRef.current?.focus()}
              className="flex w-full items-center gap-1.5 text-left text-[11px] font-semibold leading-snug text-emerald-200"
            >
              <Mic className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>Tocca il campo e usa il microfono 🎙️ della tastiera iOS per parlare</span>
            </button>
            <form onSubmit={handleSubmitCommand} className="flex items-center gap-1.5">
              <input
                ref={voiceInputRef}
                type="text"
                enterKeyHint="send"
                inputMode="text"
                autoComplete="off"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Scrivi o detta con il 🎙️ della tastiera..."
                aria-label="Campo dettatura con tastiera iOS"
                className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-white/20 bg-zinc-950/90 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isProcessing || isFinalizing || !commandInput.trim()}
                aria-label="Invia messaggio all'AI"
                className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 disabled:opacity-40"
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </form>
            <div
              data-testid="ios-quick-replies"
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            >
              {QUICK_TECHNICAL_REPLIES.map((reply) => (
                <button
                  key={reply}
                  type="button"
                  disabled={isProcessing || isFinalizing}
                  onClick={() => void sendAnalysisStep(reply, { mode: 'voice_step' })}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-100 hover:border-amber-400 hover:text-amber-300 disabled:opacity-50"
                >
                  {reply}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STAGE 2 COMPACT BOTTOM DRAWER */}
      {stage === 'photo' && (
        <section
          data-hud-overlay="true"
          data-testid="pro-scan-bottom-drawer"
          className={`absolute inset-x-0 bottom-0 z-20 flex flex-col border-t border-white/15 bg-black/75 backdrop-blur-lg transition-all duration-300 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${
            isDrawerExpanded ? 'max-h-[72dvh]' : 'max-h-[20dvh]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1.5 sm:px-5">
            <div className="min-w-0 flex-1">
              {lowVisibilityWarning ? (
                <p
                  data-testid="low-visibility-warning"
                  className="flex items-center gap-1.5 truncate text-xs font-semibold text-amber-300"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                  <span className="truncate">{lowVisibilityWarning}</span>
                </p>
              ) : errorNotice ? (
                <p className="truncate text-xs font-medium text-red-300">{errorNotice}</p>
              ) : latestAddedItem ? (
                <p className="truncate text-xs text-zinc-100">
                  <span className="font-semibold text-amber-400">Ultima voce:</span>{' '}
                  {latestAddedItem.nome} ({latestAddedItem.quantita} {latestAddedItem.unita}) ·{' '}
                  <span className="font-mono font-bold tabular-nums">
                    {formatEuro(latestAddedItem.quantita * latestAddedItem.prezzoUnitario)}
                  </span>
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
                  Dettagli ({receiptItems.length})
                </>
              )}
            </button>
          </div>

          {/* Primary Actions Row */}
          <div className="flex items-center gap-2 px-3 pb-2 sm:px-5">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3 text-[11px] font-bold uppercase tracking-wide text-amber-300 hover:bg-amber-500/25 whitespace-nowrap sm:text-xs"
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Scatta Nuova Foto</span>
            </button>

            <button
              type="button"
              disabled={isFinalizing}
              onClick={() => void handleFinishCall()}
              className="inline-flex h-11 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-[11px] font-extrabold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-70 whitespace-nowrap sm:text-xs"
            >
              {isFinalizing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Creazione...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="sm:hidden">Genera Preventivo</span>
                  <span className="hidden sm:inline">TERMINA E GENERA PREVENTIVO</span>
                </>
              )}
            </button>
          </div>

          {isDrawerExpanded && (
            <div className="space-y-3 overflow-y-auto border-t border-white/10 px-3 py-3 sm:px-5">
              <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                  <span>Scontrino Provvisorio ({receiptItems.length} voci)</span>
                  <span className="font-mono text-amber-400">{formatEuro(liveTotalEstimate)}</span>
                </div>
                {receiptItems.length === 0 ? (
                  <p className="mt-1.5 text-xs text-zinc-400">
                    Tocca un punto della foto o invia un comando vocale con la tastiera iOS.
                  </p>
                ) : (
                  <div className="mt-2 space-y-1 text-xs">
                    {receiptItems.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-zinc-200">
                        <span className="truncate">
                          {item.nome} ({item.quantita} {item.unita})
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-zinc-300">
                          {formatEuro(item.quantita * item.prezzoUnitario)}
                        </span>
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

              <div className="flex flex-wrap items-center gap-1.5">
                {AR_PRESET_TAGS.map((tag) => {
                  const active = selectedTagPreset?.label === tag.label;
                  return (
                    <button
                      key={tag.label}
                      type="button"
                      onClick={() => setSelectedTagPreset(active ? null : tag)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        active
                          ? tag.tone === 'emerald'
                            ? 'bg-emerald-400 text-zinc-950'
                            : 'bg-amber-500 text-zinc-950'
                          : 'border border-white/15 bg-black/50 text-zinc-200'
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
                {arBoxes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setArBoxes([])}
                    className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-950/40 px-2.5 py-1 text-[11px] font-semibold text-red-200"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Pulisci AR ({arBoxes.length})
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
