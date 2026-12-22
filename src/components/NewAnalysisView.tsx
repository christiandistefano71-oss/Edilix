import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  ClipboardList,
  ExternalLink,
  ImagePlus,
  Loader2,
  MapPin,
  Mic,
  Percent,
  PlayCircle,
  Radio,
  Stethoscope,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { PreferredSupplier, TradeCategory } from '../types';
import { preparePhotoFromFile, type PreparedPhoto } from '../utils/imagePrep';
import {
  PRO_SCAN_FREE_TRIALS,
  calculateDiscountPreview,
  formatEuro,
  getProScanTrialsRemaining,
} from '../utils/quoteMath';
import { SUPPLIERS, buildForgeIntroYouTubeUrl, getSupplierDisplayLabel } from '../utils/suppliers';
import { SurfaceCalculator } from './SurfaceCalculator';

interface NewAnalysisViewProps {
  defaultCategory: TradeCategory;
  defaultHourlyRate: number;
  emergencyHourlyRate: number;
  defaultMarkupPct: number;
  maxDiscountPct: number;
  preferredSupplier: PreferredSupplier;
  customSupplierName?: string;
  proScanTrialsUsed: number;
  isPro: boolean;
  isAnalyzing: boolean;
  errorMessage: string | null;
  onChangePreferredSupplier: (supplier: PreferredSupplier) => void;
  onChangeMaxDiscountPct: (discountPct: number) => void;
  onOpenProScan: (category: TradeCategory, markupPct: number, hourlyRate: number) => void;
  onSubmitAnalysis: (payload: {
    mode: 'preventivo' | 'diagnostica';
    categoria: TradeCategory;
    clienteNome: string;
    clienteIndirizzo: string;
    descrizione: string;
    ricaricoPercentuale: number;
    tariffaOraria: number;
    photos: PreparedPhoto[];
  }) => void;
}

const CATEGORIES: TradeCategory[] = ['Idraulica', 'Elettricità', 'Muratura', 'Manutenzione'];
const MARKUP_PRESETS = [0, 10, 15, 20, 30];
const QUICK_REPLY_CHIPS = [
  'Confermo misure standard',
  'Tubo da 40mm',
  'Parete in mattoni',
  'Quadro 16A',
  'Sostituzione completa',
];

export function NewAnalysisView({
  defaultCategory,
  defaultHourlyRate,
  emergencyHourlyRate,
  defaultMarkupPct,
  maxDiscountPct,
  preferredSupplier,
  customSupplierName,
  proScanTrialsUsed,
  isPro,
  isAnalyzing,
  errorMessage,
  onChangePreferredSupplier,
  onChangeMaxDiscountPct,
  onOpenProScan,
  onSubmitAnalysis,
}: NewAnalysisViewProps) {
  const [mode, setMode] = useState<'preventivo' | 'diagnostica'>('preventivo');
  const [categoria, setCategoria] = useState<TradeCategory>(defaultCategory);
  const [clienteNome, setClienteNome] = useState('');
  const [clienteIndirizzo, setClienteIndirizzo] = useState('');
  const [descrizione, setDescrizione] = useState('');
  const [ricaricoPercentuale, setRicaricoPercentuale] = useState<number>(defaultMarkupPct);
  const [tariffaOraria, setTariffaOraria] = useState<number>(defaultHourlyRate);
  const [scontoMaxLocale, setScontoMaxLocale] = useState<number>(maxDiscountPct);
  const [simBaseEuro, setSimBaseEuro] = useState<number>(1000);
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showIntroGuide, setShowIntroGuide] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const descriptionTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setTariffaOraria(defaultHourlyRate);
  }, [defaultHourlyRate]);

  useEffect(() => {
    setCategoria(defaultCategory);
  }, [defaultCategory]);

  useEffect(() => {
    setRicaricoPercentuale(defaultMarkupPct);
  }, [defaultMarkupPct]);

  useEffect(() => {
    setScontoMaxLocale(maxDiscountPct);
  }, [maxDiscountPct]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setLocalError(null);

    const remainingSlots = 3 - photos.length;
    if (remainingSlots <= 0) {
      setLocalError('Puoi allegare al massimo 3 foto per ciascuna analisi.');
      return;
    }

    const selected = Array.from(fileList).slice(0, remainingSlots);
    try {
      const prepared = await Promise.all(selected.map((file) => preparePhotoFromFile(file)));
      setPhotos((prev) => [...prev, ...prepared].slice(0, 3));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Errore nel caricamento delle foto.';
      setLocalError(msg);
    }
  };

  const handleRemovePhoto = (photoId: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!descrizione.trim() && photos.length === 0) {
      setLocalError('Carica almeno una foto del lavoro o inserisci una descrizione prima di proseguire.');
      return;
    }

    onSubmitAnalysis({
      mode,
      categoria,
      clienteNome: clienteNome.trim(),
      clienteIndirizzo: clienteIndirizzo.trim(),
      descrizione: descrizione.trim(),
      ricaricoPercentuale,
      tariffaOraria,
      photos,
    });
  };

  const discountPreview = useMemo(
    () => calculateDiscountPreview(simBaseEuro, scontoMaxLocale),
    [simBaseEuro, scontoMaxLocale],
  );

  const displayError = localError || errorMessage;
  const proScanRemaining = getProScanTrialsRemaining(proScanTrialsUsed, isPro);

  return (
    <form onSubmit={handleSubmit} className="animate-pro-view-in space-y-5">
      {/* Compact Header & 3-Mode Selector */}
      <div className="space-y-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-50 md:text-3xl text-balance">
            Nuovo Sopralluogo
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Imposta mestiere e fornitore, acquisisci 1–3 foto o avvia PRO SCAN LIVE, poi chiudi con firma e PDF A4.
          </p>
        </div>

        <div className="grid gap-2.5 md:grid-cols-3">
          <button
            type="button"
            onClick={() => setMode('preventivo')}
            aria-pressed={mode === 'preventivo'}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
              mode === 'preventivo'
                ? 'border-amber-500 bg-amber-500 text-zinc-950'
                : 'border-white/10 bg-zinc-900/70 text-zinc-200 backdrop-blur-xl hover:border-white/25'
            }`}
          >
            <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
            Preventivo Sopralluogo
          </button>

          <button
            type="button"
            onClick={() => setMode('diagnostica')}
            aria-pressed={mode === 'diagnostica'}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
              mode === 'diagnostica'
                ? 'border-amber-500 bg-amber-500 text-zinc-950'
                : 'border-white/10 bg-zinc-900/70 text-zinc-200 backdrop-blur-xl hover:border-white/25'
            }`}
          >
            <Stethoscope className="h-4 w-4 shrink-0" aria-hidden="true" />
            Dottore dei Guasti
          </button>

          <button
            type="button"
            data-testid="pro-scan-launch-btn"
            onClick={() => onOpenProScan(categoria, ricaricoPercentuale, tariffaOraria)}
            className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/10 px-4 py-2.5 text-left backdrop-blur-xl transition-all duration-150 hover:border-amber-400 hover:bg-amber-500/15 active:scale-[0.98]"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-amber-300 whitespace-nowrap">
              <Radio className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              PRO SCAN LIVE
            </span>
            <span className="font-mono text-xs font-medium text-amber-200/80 tabular-nums whitespace-nowrap">
              {isPro
                ? 'PRO'
                : proScanRemaining > 0
                  ? `${proScanRemaining}/${PRO_SCAN_FREE_TRIALS}`
                  : 'PRO'}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <p className="flex items-center gap-1.5 text-xs text-zinc-500">
            <Wrench className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
            Listini di riferimento e cataloghi reali, nessuna voce simulata.
          </p>

          <button
            type="button"
            onClick={() => setShowIntroGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 transition-colors hover:text-amber-300"
          >
            <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
            {showIntroGuide ? 'Chiudi guida' : 'Guida rapida (30s)'}
          </button>
        </div>

        {showIntroGuide && (
          <div className="rounded-xl border border-amber-500/35 bg-[#18181b] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-300">
            <p className="max-w-xl">
              <strong>1.</strong> Scegli mestiere, cliente e fornitore. <strong>2.</strong> Scatta foto o tieni premuto per parlare dal cantiere. <strong>3.</strong> Verifica i prezzi, fai firmare il cliente e invia su WhatsApp o PDF.
            </p>
            <a
              href={buildForgeIntroYouTubeUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-bold text-white hover:bg-red-500 whitespace-nowrap"
            >
              Video-Guida YouTube
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        )}
      </div>

      {displayError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
          <span>{displayError}</span>
        </div>
      )}

      {/* SEZIONE 1: SETUP LAVORO & FORNITORE */}
      <section
        id="sezione-1-setup"
        data-testid="block-1-who-where"
        className="scroll-mt-20 space-y-5 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl"
      >
        <div className="flex items-center gap-3 border-b border-white/10 pb-3.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500 font-mono text-xs font-bold text-zinc-950 tabular-nums">
            1
          </span>
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-50">
              Setup lavoro e fornitore
            </h2>
            <p className="text-xs text-zinc-400">
              Scegli mestiere, catalogo reale, tariffa oraria e margine sui materiali.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-12">
          {/* Categoria lavoro */}
          <div className="md:col-span-5">
            <span className="block text-xs font-semibold text-zinc-200 mb-1.5">
              Mestiere / Categoria
            </span>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoria(cat)}
                  className={`min-h-[40px] rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    categoria === cat
                      ? 'border-amber-500 bg-amber-500/15 text-amber-400'
                      : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Calibra normative UNI/CEI e nomi tecnici reali di catalogo.
            </p>
          </div>

          {/* Nome Cliente + Indirizzo */}
          <div className="grid gap-3 sm:grid-cols-2 md:col-span-4 md:grid-cols-1">
            <div>
              <label htmlFor="cliente-nome" className="block text-xs font-semibold text-zinc-200 mb-1.5">
                Nome Cliente (opzionale)
              </label>
              <input
                id="cliente-nome"
                type="text"
                value={clienteNome}
                onChange={(e) => setClienteNome(e.target.value)}
                placeholder="Es. Mario Rossi / Condominio Verdi"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="cliente-indirizzo" className="flex items-center gap-1 text-xs font-semibold text-zinc-200 mb-1.5">
                <MapPin className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                Indirizzo Cantiere (opzionale)
              </label>
              <input
                id="cliente-indirizzo"
                type="text"
                value={clienteIndirizzo}
                onChange={(e) => setClienteIndirizzo(e.target.value)}
                placeholder="Es. Via Garibaldi 18, Milano"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Fornitore Preferito */}
          <div className="md:col-span-3">
            <label htmlFor="fornitore-preferito-step1" className="block text-xs font-semibold text-zinc-200 mb-1.5">
              Fornitore Preferito
            </label>
            <select
              id="fornitore-preferito-step1"
              value={preferredSupplier}
              onChange={(e) => onChangePreferredSupplier(e.target.value as PreferredSupplier)}
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
            >
              {SUPPLIERS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
              <option value="Personalizzato">
                {customSupplierName?.trim() || 'Fornitore Personalizzato'}
              </option>
            </select>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Link diretti reali ai cataloghi{' '}
              <strong className="text-zinc-300">
                {getSupplierDisplayLabel(preferredSupplier, customSupplierName)}
              </strong>
              .
            </p>
          </div>
        </div>

        {/* Tariffa, Margine e Sconto Massimo raggruppati nella Sezione 1 */}
        <div
          data-testid="block-3-economics"
          className="border-t border-zinc-800 pt-4 space-y-4"
        >
          <div className="grid gap-5 md:grid-cols-3">
            {/* Tariffa Oraria */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="tariffa-oraria" className="text-xs font-semibold text-zinc-200">
                  Tariffa Oraria (€/ora)
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTariffaOraria(defaultHourlyRate)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      tariffaOraria === defaultHourlyRate
                        ? 'bg-amber-500 text-zinc-950 font-bold'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Std {defaultHourlyRate}€
                  </button>
                  <button
                    type="button"
                    onClick={() => setTariffaOraria(emergencyHourlyRate)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      tariffaOraria === emergencyHourlyRate
                        ? 'bg-amber-500 text-zinc-950 font-bold'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Urg. {emergencyHourlyRate}€
                  </button>
                </div>
              </div>
              <input
                id="tariffa-oraria"
                type="number"
                min={10}
                max={500}
                step={1}
                value={tariffaOraria}
                onChange={(e) => setTariffaOraria(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>

            {/* Margine Ricarico % */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="ricarico-input" className="text-xs font-semibold text-zinc-200 flex items-center gap-1">
                  <Percent className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  Margine Materiali (%)
                </label>
                <span className="font-mono text-xs font-bold text-amber-400 tabular-nums">
                  +{ricaricoPercentuale}%
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {MARKUP_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setRicaricoPercentuale(pct)}
                    className={`min-h-[38px] rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums ${
                      ricaricoPercentuale === pct
                        ? 'border-amber-500 bg-amber-500 text-zinc-950'
                        : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
                <input
                  id="ricarico-input"
                  type="number"
                  min={0}
                  max={200}
                  value={ricaricoPercentuale}
                  onChange={(e) => setRicaricoPercentuale(Math.max(0, Number(e.target.value) || 0))}
                  aria-label="Ricarico personalizzato in percentuale"
                  className="w-16 rounded-md border border-zinc-800 bg-[#09090b] px-2 py-1 font-mono text-xs text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Sconto Massimo % */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="sconto-max-step3" className="text-xs font-semibold text-zinc-200">
                  Sconto Massimo Cliente (%)
                </label>
                <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                  max {scontoMaxLocale}%
                </span>
              </div>
              <input
                id="sconto-max-step3"
                type="number"
                min={0}
                max={50}
                value={scontoMaxLocale}
                onChange={(e) => {
                  const val = Math.min(50, Math.max(0, Number(e.target.value) || 0));
                  setScontoMaxLocale(val);
                  onChangeMaxDiscountPct(val);
                }}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 font-mono text-sm text-emerald-400 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Live Euro Simulator */}
          <div
            data-testid="step3-discount-simulator"
            className="flex flex-col gap-2.5 rounded-lg border border-zinc-800 bg-[#09090b] p-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-xs leading-relaxed text-zinc-300">
              Simulatore margine: su <strong className="font-mono text-zinc-100">{formatEuro(simBaseEuro)}</strong> puoi concedere fino a{' '}
              <strong className="font-mono text-emerald-400">{formatEuro(discountPreview.discountEuro)}</strong> di sconto
              (incasso netto <strong className="font-mono text-amber-400">{formatEuro(discountPreview.netAfterDiscount)}</strong>).
            </p>
            <select
              aria-label="Importo di esempio simulatore sconto"
              value={simBaseEuro}
              onChange={(e) => setSimBaseEuro(Number(e.target.value))}
              className="rounded-md border border-zinc-800 bg-[#18181b] px-2.5 py-1.5 font-mono text-xs text-zinc-200 self-start sm:self-auto"
            >
              <option value={500}>Test 500 €</option>
              <option value={1000}>Test 1.000 €</option>
              <option value={2500}>Test 2.500 €</option>
            </select>
          </div>
        </div>
      </section>

      {/* SEZIONE 2: RILIEVO & PRO SCAN */}
      <section
        id="sezione-2-acquisizione"
        data-testid="block-2-capture"
        className="scroll-mt-20 space-y-5 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl"
      >
        <div className="flex flex-col gap-3 border-b border-white/10 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500 font-mono text-xs font-bold text-zinc-950 tabular-nums">
              2
            </span>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-50">
                Rilievo fotografico e vocale
              </h2>
              <p className="text-xs text-zinc-400">
                Scatta 1–3 foto nitide del dettaglio oppure apri la chiamata guidata PRO SCAN LIVE.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenProScan(categoria, ricaricoPercentuale, tariffaOraria)}
            className="inline-flex min-h-[40px] items-center gap-2 self-start whitespace-nowrap rounded-xl border border-amber-500/45 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300 transition-all duration-150 hover:border-amber-400 hover:bg-amber-500/15 active:scale-[0.98] sm:self-auto"
          >
            <Radio className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            Briefing PRO SCAN LIVE
          </button>
        </div>

        {/* 2A: Foto */}
        <div>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Foto del lavoro ({photos.length}/3)
              </h3>
              <p className="text-xs text-zinc-400">
                Scatta 1–3 foto nitide del dettaglio. Tieni il telefono a 1 metro dalla parete o dall&apos;impianto.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                aria-label="Carica foto dalla galleria"
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
                aria-label="Scatta foto con fotocamera"
              />
              <button
                type="button"
                data-testid="new-analysis-native-camera-btn"
                disabled={photos.length >= 3}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition-all duration-150 hover:bg-amber-400 active:scale-[0.98] disabled:opacity-40 sm:w-auto sm:whitespace-nowrap"
              >
                <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Scatta foto con fotocamera</span>
              </button>
              <button
                type="button"
                disabled={photos.length >= 3}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-zinc-950/70 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-all duration-150 hover:border-white/25 active:scale-[0.98] disabled:opacity-40 sm:w-auto"
              >
                <ImagePlus className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                Galleria
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2.5 sm:gap-3">
            {[0, 1, 2].map((slotIndex) => {
              const photo = photos[slotIndex];
              if (photo) {
                return (
                  <div
                    key={photo.id}
                    className="group relative aspect-square sm:aspect-[16/9] overflow-hidden rounded-lg border border-zinc-700 bg-[#09090b]"
                  >
                    <img
                      src={photo.previewUrl}
                      alt={`Foto sopralluogo ${slotIndex + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(photo.id)}
                      aria-label={`Rimuovi foto ${slotIndex + 1}`}
                      className="absolute right-1.5 top-1.5 rounded-md bg-black/80 p-1.5 text-zinc-200 hover:bg-red-600 hover:text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              }
              return (
                <button
                  key={slotIndex}
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex aspect-square sm:aspect-[16/9] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-700 bg-[#09090b] p-2 text-center hover:border-amber-500/60"
                >
                  <ImagePlus className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                  <span className="text-[11px] font-medium text-zinc-400">
                    Foto {slotIndex + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2B: Barra Vocale Intelligente iOS + Descrizione + Risposte Rapide */}
        <div className="border-t border-zinc-800 pt-4 space-y-2.5">
          <div>
            <label htmlFor="descrizione-lavoro" className="text-sm font-semibold text-zinc-100">
              {mode === 'diagnostica' ? 'Descrizione Sintomi e Guasto' : 'Descrizione Intervento & Misure'}
            </label>
          </div>

          <div
            data-testid="new-analysis-ios-dictation-hint"
            className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-3"
          >
            <button
              type="button"
              onClick={() => descriptionTextareaRef.current?.focus()}
              className="flex w-full items-center gap-2 text-left text-xs font-medium text-emerald-200"
            >
              <Mic className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>
                Tocca il campo qui sotto e usa il microfono della tastiera per dettare misure e dettagli
              </span>
            </button>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REPLY_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() =>
                    setDescrizione((prev) => {
                      const trimmed = prev.trim();
                      return trimmed ? `${trimmed}, ${chip}` : chip;
                    })
                  }
                  className="rounded-lg border border-white/10 bg-zinc-950/75 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition-all duration-150 hover:border-amber-500/50 hover:text-amber-300 active:scale-95"
                >
                  + {chip}
                </button>
              ))}
            </div>
          </div>

          <textarea
            ref={descriptionTextareaRef}
            id="descrizione-lavoro"
            rows={4}
            value={descrizione}
            onChange={(e) => setDescrizione(e.target.value)}
            placeholder={
              mode === 'diagnostica'
                ? 'Es. Perdita continua dal sifone in PVC diametro 40 mm sotto lavabo, attacco 1 pollice e 1/4...'
                : 'Es. Sostituzione 2 interruttori magnetotermici 16A nel quadro garage e posa di 15 metri di cavo FS17 2,5 mm²...'
            }
            className="w-full rounded-lg border border-zinc-800 bg-[#09090b] p-3.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
          />
        </div>

        {/* 2C: Calcolatore Misure & Superfici integrato nella Sezione 2 */}
        <div className="border-t border-zinc-800 pt-4">
          <SurfaceCalculator
            embedded
            onInsertSnippet={(snippet) =>
              setDescrizione((prev) => {
                const trimmed = prev.trim();
                return trimmed ? `${trimmed}\n${snippet}` : snippet;
              })
            }
          />
        </div>

        <button
          type="submit"
          disabled={isAnalyzing}
          className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 py-3.5 text-center text-sm font-semibold text-zinc-950 transition-all duration-150 hover:bg-amber-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 sm:whitespace-nowrap"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Analisi tecnica in corso...
            </>
          ) : (
            <>
              <span>
                {mode === 'diagnostica'
                  ? 'Avvia diagnostica e genera referto'
                  : 'Genera preventivo e vai a firma'}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </>
          )}
        </button>
      </section>
    </form>
  );
}
