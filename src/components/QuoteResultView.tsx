import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  Loader2,
  Mail,
  MessageCircle,
  PackageCheck,
  PlayCircle,
  Plus,
  ShieldAlert,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FiscalRegime,
  MaterialItem,
  PreferredSupplier,
  QuoteRecord,
  QuoteStatus,
} from '../types';
import {
  calculateMaterialLineTotal,
  calculateQuoteTotals,
  formatEuro,
  formatSupplierOrderMessage,
  formatWhatsAppMessage,
  getEffectiveQuoteStatus,
  getFiscalRegimeLegalNotice,
} from '../utils/quoteMath';
import {
  SUPPLIERS,
  buildSupplierSearchUrl,
  buildYouTubeTutorialUrl,
  getSupplierDisplayLabel,
  getSupplierMeta,
} from '../utils/suppliers';
import { generateQuotePdfBlob } from '../utils/pdfExport';
import { rescaleMaterialsToFloorPlan } from '../utils/floorPlan';
import { FloorPlanCard } from './FloorPlanCard';
import { SignaturePad } from './SignaturePad';
import { DigitalPassportModal } from './DigitalPassportModal';

interface QuoteResultViewProps {
  quote: QuoteRecord;
  companyName: string;
  companyVat: string;
  companyAddress?: string;
  companyPhone?: string;
  companyIban?: string;
  companyLogoDataUrl?: string;
  companySignatureDataUrl?: string;
  fiscalRegime?: FiscalRegime;
  preferredSupplier: PreferredSupplier;
  customSupplierName?: string;
  customSupplierUrlTemplate?: string;
  maxDiscountPct: number;
  onUpdateQuote: (updated: QuoteRecord) => void;
  onBackToNew: () => void;
  onPdfExported?: () => void;
  isPro?: boolean;
  onRequestUpgrade?: (reason: 'pdf_hd' | 'scan_360' | 'upgrade') => void;
}

const UNIT_OPTIONS = ['pz', 'm', 'mq', 'kg', 'kit', 'rotolo', 'L'];
const VAT_OPTIONS = [
  { value: 22, label: 'IVA 22% (Ordinaria)' },
  { value: 10, label: 'IVA 10% (Ristrutturazione/Manut.)' },
  { value: 0, label: 'IVA 0% (Esente / Forfettario)' },
];

export function QuoteResultView({
  quote,
  companyName,
  companyVat,
  companyAddress,
  companyPhone,
  companyIban,
  companyLogoDataUrl,
  companySignatureDataUrl,
  fiscalRegime,
  preferredSupplier,
  customSupplierName,
  customSupplierUrlTemplate,
  maxDiscountPct,
  onUpdateQuote,
  onBackToNew,
  onPdfExported,
  isPro = false,
  onRequestUpgrade,
}: QuoteResultViewProps) {
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);
  const [copiedOrder, setCopiedOrder] = useState(false);
  const [isSupplierOrderOpen, setIsSupplierOrderOpen] = useState(false);
  const [isPassportOpen, setIsPassportOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportedPdf, setExportedPdf] = useState<{ url: string; filename: string } | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const effectiveStatus = getEffectiveQuoteStatus(quote);
  const activeSupplier = quote.fornitorePreferito ?? preferredSupplier;
  const activeSupplierMeta = useMemo(() => getSupplierMeta(activeSupplier), [activeSupplier]);
  const activeSupplierLabel = useMemo(
    () => getSupplierDisplayLabel(activeSupplier, customSupplierName),
    [activeSupplier, customSupplierName],
  );
  const totals = useMemo(() => calculateQuoteTotals(quote), [quote]);
  const netMarginAfterDiscount = useMemo(
    () =>
      Math.round(
        (totals.importoRicarico + totals.subtotaleManodopera - totals.importoSconto) * 100,
      ) / 100,
    [totals],
  );
  const legalNotice = useMemo(
    () => getFiscalRegimeLegalNotice(quote.aliquotaIva, fiscalRegime),
    [quote.aliquotaIva, fiscalRegime],
  );
  const whatsappText = useMemo(
    () => formatWhatsAppMessage(quote, companyName),
    [quote, companyName],
  );
  const supplierOrderText = useMemo(
    () => formatSupplierOrderMessage(quote, activeSupplierLabel, companyName, companyVat),
    [quote, activeSupplierLabel, companyName, companyVat],
  );

  useEffect(() => {
    return () => {
      if (exportedPdf?.url) {
        URL.revokeObjectURL(exportedPdf.url);
      }
    };
  }, [exportedPdf]);
  const whatsappHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(whatsappText)}`,
    [whatsappText],
  );
  const youtubeUrl = useMemo(
    () => buildYouTubeTutorialUrl(quote.titolo, quote.categoria),
    [quote.titolo, quote.categoria],
  );

  const patchQuote = (partial: Partial<QuoteRecord>) => {
    onUpdateQuote({
      ...quote,
      ...partial,
      aggiornatoIl: new Date().toISOString(),
    });
  };

  const handleMaterialChange = (
    itemId: string,
    field: keyof MaterialItem,
    value: string | number,
  ) => {
    const updatedItems = quote.materiali.map((item) => {
      if (item.id !== itemId) return item;
      return { ...item, [field]: value };
    });
    patchQuote({ materiali: updatedItems });
  };

  const handleAddMaterial = () => {
    const newItem: MaterialItem = {
      id: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nome: 'Nuovo materiale / ricambio',
      quantita: 1,
      unita: 'pz',
      prezzoUnitario: 0,
    };
    patchQuote({ materiali: [...quote.materiali, newItem] });
  };

  const handleRemoveMaterial = (itemId: string) => {
    patchQuote({
      materiali: quote.materiali.filter((item) => item.id !== itemId),
    });
  };

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2500);
    } catch {
      // Clipboard fallback ignored when permissions unavailable
    }
  };

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    setPdfError(null);
    try {
      if (exportedPdf?.url) {
        URL.revokeObjectURL(exportedPdf.url);
      }
      const { blob, filename } = await generateQuotePdfBlob({
        quote,
        companyName,
        companyVat,
        companyAddress,
        companyPhone,
        companyIban,
        companyLogoDataUrl,
        companySignatureDataUrl,
        fiscalRegime,
        customSupplierName,
        watermarkFloorPlan: !isPro,
      });
      const blobUrl = URL.createObjectURL(blob);
      setExportedPdf({ url: blobUrl, filename });

      // Trigger true .pdf download (works inside sandboxed iframes and iPhone Safari)
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onPdfExported?.();
    } catch (err) {
      setPdfError(
        err instanceof Error ? err.message : 'Errore nella generazione del file PDF. Riprova.',
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const urgencyClass =
    quote.diagnosi?.livelloUrgenza === 'Critica'
      ? 'text-red-400'
      : quote.diagnosi?.livelloUrgenza === 'Alta'
        ? 'text-amber-400'
        : quote.diagnosi?.livelloUrgenza === 'Media'
          ? 'text-yellow-300'
          : 'text-emerald-400';

  const modeLabel =
    quote.mode === 'diagnostica'
      ? 'Dottore dei Guasti'
      : quote.mode === 'pro_scan'
        ? 'PRO SCAN LIVE'
        : 'Preventivo Sopralluogo';

  return (
    <>
      {/* Interactive Screen Editor */}
      <div className="animate-pro-view-in space-y-6 no-print">
        {/* Top Action Strip */}
        <div className="flex flex-col gap-4 border-b border-white/10 pb-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onBackToNew}
              className="inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-zinc-900/75 px-3.5 py-2 text-xs font-medium text-zinc-200 backdrop-blur-xl transition-transform duration-75 hover:border-white/25 hover:text-zinc-50 active:scale-95"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Nuovo sopralluogo
            </button>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <span className="font-mono font-semibold text-amber-400 tabular-nums">
                {quote.numeroPreventivo}
              </span>
              <span aria-hidden="true">·</span>
              <span>{modeLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{quote.categoria}</span>
            </div>
            <select
              value={effectiveStatus}
              aria-label="Stato preventivo"
              onChange={(e) => patchQuote({ status: e.target.value as QuoteStatus })}
              className={`min-h-[38px] rounded-xl border px-2.5 py-1 text-xs font-semibold focus:outline-none ${
                effectiveStatus === 'completato'
                  ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                  : effectiveStatus === 'approvato'
                    ? 'border-amber-500/40 bg-amber-950/35 text-amber-300'
                    : 'border-white/10 bg-zinc-900/80 text-zinc-300'
              }`}
            >
              <option value="in_attesa">In Attesa</option>
              <option value="approvato">Approvato</option>
              <option value="completato">Lavoro Completato</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-zinc-700 bg-[#18181b] px-3 py-2 text-xs font-semibold text-zinc-200 transition-transform duration-75 hover:border-zinc-500 active:scale-95 whitespace-nowrap"
            >
              {copiedWhatsApp ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  Copiato
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copia Testo
                </>
              )}
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-emerald-600/60 bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-300 transition-transform duration-75 hover:bg-emerald-900/50 active:scale-95 whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Invia Preventivo al Cliente
            </a>
            <button
              type="button"
              data-testid="supplier-order-btn"
              onClick={() => setIsSupplierOrderOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-amber-500/50 bg-[#18181b] px-3 py-2 text-xs font-semibold text-amber-400 transition-transform duration-75 hover:bg-amber-500/10 active:scale-95 whitespace-nowrap"
            >
              <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Invia Ordine Materiali al Fornitore
            </button>
            <button
              type="button"
              data-testid="open-passport-btn"
              onClick={() => setIsPassportOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-zinc-700 bg-[#18181b] px-3 py-2 text-xs font-semibold text-zinc-200 transition-transform duration-75 hover:border-amber-500/70 hover:text-amber-300 active:scale-95 whitespace-nowrap"
            >
              <Award className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              Passaporto QR
            </button>
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => void handleExportPdf()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 transition-transform duration-75 hover:bg-amber-400 active:scale-95 disabled:opacity-60 disabled:active:scale-100 whitespace-nowrap"
            >
              {isExportingPdf ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Generazione PDF...
                </>
              ) : (
                <>
                  <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                  Esporta / Stampa PDF
                </>
              )}
            </button>
          </div>
        </div>

        {/* True PDF Export Download Confirmation Banner */}
        {exportedPdf && (
          <div
            data-testid="pdf-export-success"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200"
          >
            <div className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                PDF <strong className="font-mono">{exportedPdf.filename}</strong> generato e pronto per il salvataggio.
              </span>
            </div>
            <a
              href={exportedPdf.url}
              download={exportedPdf.filename}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-zinc-950 transition-transform duration-75 hover:bg-emerald-400 active:scale-95 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Scarica file .PDF
            </a>
          </div>
        )}

        {pdfError && (
          <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-xs text-red-300">
            {pdfError}
          </div>
        )}

        {/* Diagnostic Card if Dottore dei Guasti */}
        {quote.mode === 'diagnostica' && quote.diagnosi && (
          <section className="rounded-xl border border-amber-500/40 bg-[#18181b] p-5 md:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
              <div className="flex items-center gap-2.5">
                <Stethoscope className="h-5 w-5 text-amber-500" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-zinc-100">
                  Referto Diagnostico Guasto
                </h2>
              </div>
              <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${urgencyClass}`}>
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                Urgenza: {quote.diagnosi.livelloUrgenza}
              </div>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Causa Probabile Rilevata
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">
                  {quote.diagnosi.causaProbabile}
                </p>
              </div>
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  Sicurezza Immediata
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">
                  {quote.diagnosi.sicurezza}
                </p>
              </div>
            </div>

            {quote.diagnosi.verificheConsigliate.length > 0 && (
              <div className="border-t border-zinc-800 pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Verifiche Strumentali Consigliate
                </h3>
                <ul className="mt-2 grid gap-1.5 text-sm text-zinc-300 sm:grid-cols-2">
                  {quote.diagnosi.verificheConsigliate.map((check, idx) => (
                    <li key={idx}>• {check}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {/* Editable Header Metadata & Photos */}
        <section className="space-y-5 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl md:p-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-3">
              <label htmlFor="quote-title" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Titolo Intervento / Preventivo
              </label>
              <input
                id="quote-title"
                type="text"
                value={quote.titolo}
                onChange={(e) => patchQuote({ titolo: e.target.value })}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-display text-lg font-bold text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="quote-client" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Cliente
              </label>
              <input
                id="quote-client"
                type="text"
                value={quote.clienteNome}
                onChange={(e) => patchQuote({ clienteNome: e.target.value })}
                placeholder="Nome cliente o condominio"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="quote-address" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Indirizzo Cantiere
              </label>
              <input
                id="quote-address"
                type="text"
                value={quote.clienteIndirizzo}
                onChange={(e) => patchQuote({ clienteIndirizzo: e.target.value })}
                placeholder="Via, numero civico, città"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {quote.fotoUrls.length > 0 && (
            <div className="border-t border-zinc-800 pt-4">
              <p className="text-xs font-medium text-zinc-400 mb-2.5">
                Foto Analizzate ({quote.fotoUrls.length})
              </p>
              <div className="grid grid-cols-3 gap-3 max-w-lg">
                {quote.fotoUrls.map((url, idx) => (
                  <div
                    key={idx}
                    className="aspect-[4/3] overflow-hidden rounded-lg border border-zinc-800 bg-[#09090b]"
                  >
                    <img
                      src={url}
                      alt={`Rilievo fotografico ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Interactive 2D CAD Floor Plan (when generated by PRO SCAN) */}
        {quote.planimetria && (
          <FloorPlanCard
            key={quote.id}
            plan={quote.planimetria}
            isPro={isPro}
            onChangePlan={(nextPlan) => patchQuote({ planimetria: nextPlan })}
            onRescaleMaterials={(prevAreaMq, nextAreaMq) =>
              patchQuote({
                materiali: rescaleMaterialsToFloorPlan(
                  quote.materiali,
                  prevAreaMq,
                  nextAreaMq,
                ),
              })
            }
            onRequestUpgrade={() => onRequestUpgrade?.('pdf_hd')}
          />
        )}

        {/* Editable Materials Table + Direct Supplier Links */}
        <section className="space-y-4 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl md:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-50">
                Lista materiali e ricambi
              </h2>
              <p className="text-xs text-zinc-400">
                Verifica prezzi e disponibilità direttamente su <strong className="text-amber-400">{activeSupplierLabel}</strong>, poi raccogli la firma in basso.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={activeSupplier}
                aria-label="Fornitore per link diretti"
                onChange={(e) => patchQuote({ fornitorePreferito: e.target.value as PreferredSupplier })}
                className="min-h-[40px] rounded-lg border border-zinc-700 bg-[#09090b] px-3 py-2 text-xs font-medium text-zinc-200 focus:border-amber-500 focus:outline-none"
              >
                {SUPPLIERS.map((s) => (
                  <option key={s.id} value={s.id}>
                    Fornitore: {s.label}
                  </option>
                ))}
                <option value="Personalizzato">
                  Fornitore: {customSupplierName?.trim() || 'Personalizzato'}
                </option>
              </select>
              <button
                type="button"
                onClick={handleAddMaterial}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090b] px-3 py-2 text-xs font-semibold text-amber-400 transition-transform duration-75 hover:border-amber-500 active:scale-95 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Aggiungi Materiale
              </button>
            </div>
          </div>

          {/* Mobile Card List (iPhone friendly, zero cramped horizontal scroll) */}
          <div className="space-y-3 md:hidden">
            {quote.materiali.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">
                Nessun materiale inserito. Tocca &quot;Aggiungi Materiale&quot; per inserirne uno.
              </p>
            ) : (
              quote.materiali.map((item) => {
                const lineTotal = calculateMaterialLineTotal(item);
                const supplierUrl = buildSupplierSearchUrl(
                  activeSupplier,
                  item.nome,
                  customSupplierUrlTemplate,
                );
                return (
                  <div
                    key={item.id}
                    className="space-y-3 rounded-xl border border-zinc-800 bg-[#09090b] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <input
                        type="text"
                        value={item.nome}
                        aria-label={`Nome materiale ${item.nome}`}
                        onChange={(e) => handleMaterialChange(item.id, 'nome', e.target.value)}
                        className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2 text-sm font-medium text-zinc-100 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveMaterial(item.id)}
                        aria-label={`Elimina ${item.nome}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 transition-transform duration-75 hover:text-red-400 active:scale-95"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <span className="block text-[11px] text-zinc-500 mb-1">Q.tà</span>
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          value={item.quantita}
                          aria-label={`Quantità per ${item.nome}`}
                          onChange={(e) =>
                            handleMaterialChange(item.id, 'quantita', Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-2.5 py-2 font-mono text-sm text-zinc-100 tabular-nums"
                        />
                      </div>
                      <div>
                        <span className="block text-[11px] text-zinc-500 mb-1">Unità</span>
                        <select
                          value={UNIT_OPTIONS.includes(item.unita) ? item.unita : 'pz'}
                          aria-label={`Unità per ${item.nome}`}
                          onChange={(e) => handleMaterialChange(item.id, 'unita', e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-2 py-2 text-sm text-zinc-200"
                        >
                          {UNIT_OPTIONS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <span className="block text-[11px] text-zinc-500 mb-1">Prezzo (€)</span>
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          value={item.prezzoUnitario}
                          aria-label={`Prezzo unitario per ${item.nome}`}
                          onChange={(e) =>
                            handleMaterialChange(
                              item.id,
                              'prezzoUnitario',
                              Math.max(0, Number(e.target.value) || 0),
                            )
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-2.5 py-2 font-mono text-sm text-zinc-100 tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
                      <a
                        href={supplierUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="supplier-catalog-link-mobile"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300"
                      >
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[9px] font-extrabold ${
                            activeSupplierMeta?.badgeTone ?? 'bg-zinc-600 text-white'
                          }`}
                          aria-hidden="true"
                        >
                          {activeSupplierMeta?.badgeCode ?? 'FS'}
                        </span>
                        <span>{activeSupplierLabel}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      </a>
                      <span className="font-mono text-sm font-bold text-zinc-100 tabular-nums">
                        {formatEuro(lineTotal)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop High-Density Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs font-medium text-zinc-400">
                  <th className="pb-2.5 pr-3">Materiale / Componente</th>
                  <th className="pb-2.5 px-2 w-20">Q.tà</th>
                  <th className="pb-2.5 px-2 w-20">Unità</th>
                  <th className="pb-2.5 px-2 w-28 text-right">Prezzo (€)</th>
                  <th className="pb-2.5 px-2 w-28 text-right">Subtotale</th>
                  <th className="pb-2.5 px-2 w-44 text-right">Ricerca Fornitore</th>
                  <th className="pb-2.5 pl-2 w-10 text-right">
                    <span className="sr-only">Elimina</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {quote.materiali.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-xs text-zinc-500">
                      Nessun materiale inserito. Clicca su &quot;Aggiungi Materiale&quot; per inserirne uno.
                    </td>
                  </tr>
                ) : (
                  quote.materiali.map((item) => {
                    const lineTotal = calculateMaterialLineTotal(item);
                    const supplierUrl = buildSupplierSearchUrl(
                      activeSupplier,
                      item.nome,
                      customSupplierUrlTemplate,
                    );
                    return (
                      <tr key={item.id}>
                        <td className="py-2.5 pr-3">
                          <input
                            type="text"
                            value={item.nome}
                            aria-label={`Nome materiale ${item.nome}`}
                            onChange={(e) => handleMaterialChange(item.id, 'nome', e.target.value)}
                            className="w-full min-w-[180px] rounded-md border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-2">
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={item.quantita}
                            aria-label={`Quantità per ${item.nome}`}
                            onChange={(e) =>
                              handleMaterialChange(
                                item.id,
                                'quantita',
                                Math.max(0, Number(e.target.value) || 0),
                              )
                            }
                            className="w-20 rounded-md border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-2">
                          <select
                            value={UNIT_OPTIONS.includes(item.unita) ? item.unita : 'pz'}
                            aria-label={`Unità di misura per ${item.nome}`}
                            onChange={(e) => handleMaterialChange(item.id, 'unita', e.target.value)}
                            className="w-20 rounded-md border border-zinc-800 bg-[#09090b] px-2 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
                          >
                            {UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-2 text-right">
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={item.prezzoUnitario}
                            aria-label={`Prezzo unitario per ${item.nome}`}
                            onChange={(e) =>
                              handleMaterialChange(
                                item.id,
                                'prezzoUnitario',
                                Math.max(0, Number(e.target.value) || 0),
                              )
                            }
                            className="w-24 rounded-md border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-right font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-sm font-semibold text-zinc-100 tabular-nums whitespace-nowrap">
                          {formatEuro(lineTotal)}
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <a
                            href={supplierUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="supplier-catalog-link"
                            className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-[#09090b] px-2.5 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:border-amber-400 hover:bg-amber-500/10"
                          >
                            <span
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[8px] font-extrabold ${
                                activeSupplierMeta?.badgeTone ?? 'bg-zinc-600 text-white'
                              }`}
                              aria-hidden="true"
                            >
                              {activeSupplierMeta?.badgeCode ?? 'FS'}
                            </span>
                            <span>{activeSupplierLabel}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveMaterial(item.id)}
                            aria-label={`Elimina ${item.nome}`}
                            className="rounded-md p-1.5 text-zinc-500 transition-transform duration-75 hover:bg-red-950/50 hover:text-red-400 active:scale-95"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Video Guide Tecniche YouTube */}
        <section className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between md:p-6">
          <div className="flex items-start gap-3">
            <PlayCircle className="mt-0.5 h-6 w-6 shrink-0 text-red-500" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-100">
                Video Guide Tecniche
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Rivedi procedure di posa, schemi e normative italiane per: <strong className="text-zinc-200">{quote.titolo}</strong>
              </p>
            </div>
          </div>

          <a
            href={youtubeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-red-500 whitespace-nowrap shrink-0"
          >
            <PlayCircle className="h-4 w-4" aria-hidden="true" />
            Guarda Tutorial su YouTube
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </section>

        {/* Labor, Markup, Discount, VAT & Totals Grid */}
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-5 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl md:p-6 lg:col-span-7">
            <h2 className="font-display text-base font-semibold text-zinc-100">
              Manodopera, Ricarico, Sconto e Note
            </h2>

            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
              <div>
                <label htmlFor="ore-manodopera" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Ore Manodopera
                </label>
                <input
                  id="ore-manodopera"
                  type="number"
                  min={0}
                  step="0.5"
                  value={quote.oreManodopera}
                  onChange={(e) =>
                    patchQuote({ oreManodopera: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="edit-tariffa-oraria" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Tariffa (€/h)
                </label>
                <input
                  id="edit-tariffa-oraria"
                  type="number"
                  min={0}
                  step="1"
                  value={quote.tariffaOraria}
                  onChange={(e) =>
                    patchQuote({ tariffaOraria: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="edit-ricarico" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Ricarico (%)
                </label>
                <input
                  id="edit-ricarico"
                  type="number"
                  min={0}
                  max={200}
                  step="1"
                  value={quote.ricaricoPercentuale}
                  onChange={(e) =>
                    patchQuote({ ricaricoPercentuale: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="edit-sconto" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Sconto (max {maxDiscountPct}%)
                </label>
                <input
                  id="edit-sconto"
                  type="number"
                  min={0}
                  max={50}
                  step="1"
                  value={quote.scontoPercentuale ?? 0}
                  onChange={(e) =>
                    patchQuote({
                      scontoPercentuale: Math.min(50, Math.max(0, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-sm text-emerald-400 tabular-nums focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            {(quote.scontoPercentuale ?? 0) > maxDiscountPct && (
              <p className="text-xs text-amber-400">
                Attenzione: lo sconto inserito ({quote.scontoPercentuale}%) supera la soglia di sicurezza configurata ({maxDiscountPct}%).
              </p>
            )}

            <div>
              <label htmlFor="aliquota-iva" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Regime IVA Applicato
              </label>
              <select
                id="aliquota-iva"
                value={quote.aliquotaIva}
                onChange={(e) => patchQuote({ aliquotaIva: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                {VAT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="note-tecniche" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Note Tecniche e Condizioni
              </label>
              <textarea
                id="note-tecniche"
                rows={4}
                value={quote.noteTecniche}
                onChange={(e) => patchQuote({ noteTecniche: e.target.value })}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] p-3 text-sm leading-relaxed text-zinc-200 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </section>

          <section className="flex flex-col justify-between rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl md:p-6 lg:col-span-5">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-100">
                Riepilogo Economico
              </h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between text-zinc-300">
                  <dt>Materiali netti</dt>
                  <dd className="font-mono tabular-nums">{formatEuro(totals.subtotaleMateriali)}</dd>
                </div>
                <div className="flex items-center justify-between text-zinc-300">
                  <dt>Ricarico materiali ({quote.ricaricoPercentuale}%)</dt>
                  <dd className="font-mono tabular-nums">{formatEuro(totals.importoRicarico)}</dd>
                </div>
                <div className="flex items-center justify-between text-zinc-300">
                  <dt>
                    Manodopera ({quote.oreManodopera}h × {formatEuro(quote.tariffaOraria)})
                  </dt>
                  <dd className="font-mono tabular-nums">{formatEuro(totals.subtotaleManodopera)}</dd>
                </div>
                {totals.importoSconto > 0 && (
                  <div className="flex items-center justify-between text-emerald-400">
                    <dt>Sconto cliente ({quote.scontoPercentuale}%)</dt>
                    <dd className="font-mono tabular-nums">-{formatEuro(totals.importoSconto)}</dd>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-zinc-800 pt-3 font-medium text-zinc-200">
                  <dt>Totale Imponibile</dt>
                  <dd className="font-mono tabular-nums">{formatEuro(totals.imponibile)}</dd>
                </div>
                <div className="flex items-center justify-between text-zinc-400">
                  <dt>IVA ({quote.aliquotaIva}%)</dt>
                  <dd className="font-mono tabular-nums">{formatEuro(totals.importoIva)}</dd>
                </div>
              </dl>
            </div>

            <div className="mt-6 border-t border-zinc-800 pt-5">
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-display text-base font-semibold text-zinc-200">
                  Totale Preventivo
                </span>
                <span
                  data-testid="grand-total"
                  className="font-mono text-3xl font-bold text-amber-400 tabular-nums"
                >
                  {formatEuro(totals.totaleFinale)}
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs">
                <span className="text-emerald-300 font-medium">Margine netto (dopo sconto)</span>
                <span
                  data-testid="quote-net-margin"
                  className="font-mono font-bold text-emerald-400 tabular-nums"
                >
                  {formatEuro(netMarginAfterDiscount)}
                </span>
              </div>
              <p className="mt-2 text-xs text-zinc-500">
                Ogni modifica viene salvata automaticamente nello storico locale.
              </p>
              {legalNotice && (
                <p className="mt-2 text-[11px] italic text-zinc-400">{legalNotice}</p>
              )}
            </div>
          </section>
        </div>

        {/* Client Digital Signature Section */}
        <section
          id="sezione-firma-cliente"
          className="scroll-mt-20 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 backdrop-blur-xl md:p-6"
        >
          <SignaturePad
            value={quote.firmaDataUrl}
            signerName={quote.firmaClienteNome ?? quote.clienteNome}
            signedAt={quote.firmatoIl}
            onSignerNameChange={(name) => patchQuote({ firmaClienteNome: name })}
            onChange={(dataUrl) =>
              patchQuote({
                firmaDataUrl: dataUrl,
                firmatoIl: dataUrl ? new Date().toISOString() : undefined,
                status: dataUrl && (!quote.status || quote.status === 'in_attesa') ? 'approvato' : quote.status,
              })
            }
          />
        </section>
      </div>

      {/* B2B Supplier Warehouse Order Modal (Zero selling prices) */}
      {isSupplierOrderOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="supplier-order-title"
          data-testid="supplier-order-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm no-print"
        >
          <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-[#18181b] p-5 shadow-2xl md:p-7">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-4">
              <div>
                <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-400">
                  Ordine Rapido Magazzino · {activeSupplierLabel}
                </p>
                <h2 id="supplier-order-title" className="font-display text-lg font-bold text-zinc-100">
                  Distinta Tecnica Materiali (Senza Prezzi Cliente)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsSupplierOrderOpen(false)}
                aria-label="Chiudi ordine fornitore"
                className="rounded-lg border border-zinc-800 p-2 text-zinc-400 transition-transform duration-75 hover:text-zinc-100 active:scale-95"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <pre
              data-testid="supplier-order-preview"
              className="mt-4 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-zinc-800 bg-[#09090b] p-4 font-mono text-xs leading-relaxed text-zinc-200"
            >
              {supplierOrderText}
            </pre>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(supplierOrderText);
                    setCopiedOrder(true);
                    setTimeout(() => setCopiedOrder(false), 2000);
                  } catch {
                    // Ignore clipboard fallback
                  }
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090b] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-transform duration-75 hover:border-zinc-500 active:scale-95"
              >
                {copiedOrder ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    Ordine Copiato
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copia Lista Tecnica
                  </>
                )}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`mailto:?subject=${encodeURIComponent(
                    `Ordine Materiali ${quote.numeroPreventivo} - ${companyName}`,
                  )}&body=${encodeURIComponent(supplierOrderText)}`}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090b] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-amber-500"
                >
                  <Mail className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  Invia Email
                </a>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(supplierOrderText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Invia su WhatsApp al Banco
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      <DigitalPassportModal
        isOpen={isPassportOpen}
        quote={quote}
        companyName={companyName}
        companyVat={companyVat}
        companyAddress={companyAddress}
        companyPhone={companyPhone}
        companyLogoDataUrl={companyLogoDataUrl}
        companySignatureDataUrl={companySignatureDataUrl}
        onUpdateQuote={onUpdateQuote}
        onClose={() => setIsPassportOpen(false)}
      />

      {/* Clean A4 Printable PDF Sheet (hidden on screen, shown on window.print) */}
      <div className="hidden print-only bg-white text-zinc-950 p-2 text-sm">
        <div className="flex items-start justify-between border-b-2 border-zinc-900 pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-950">{companyName}</h1>
            {companyVat && <p className="text-xs text-zinc-600 mt-0.5">{companyVat}</p>}
            <p className="text-xs text-zinc-500 mt-1">Documento elaborato con EDILIX</p>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
              {quote.mode === 'diagnostica'
                ? 'Referto Diagnostico & Preventivo'
                : quote.mode === 'pro_scan'
                  ? 'Preventivo PRO Scan Live'
                  : 'Preventivo Lavori'}
            </p>
            <p className="font-mono text-base font-bold text-zinc-950 tabular-nums">
              {quote.numeroPreventivo}
            </p>
            <p className="text-xs text-zinc-600 tabular-nums">
              Data: {new Date(quote.creatoIl).toLocaleDateString('it-IT')}
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-6 border-b border-zinc-200 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase text-zinc-500">Spett.le Cliente</p>
            <p className="mt-1 font-semibold text-zinc-950">
              {quote.clienteNome || 'Cliente privato / da indicare'}
            </p>
            {quote.clienteIndirizzo && <p className="text-xs text-zinc-700">{quote.clienteIndirizzo}</p>}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase text-zinc-500">Oggetto Intervento</p>
            <p className="mt-1 font-semibold text-zinc-950">{quote.titolo}</p>
            <p className="text-xs text-zinc-700">
              Settore: {quote.categoria} · Fornitore rif.: {activeSupplier}
            </p>
          </div>
        </div>

        {quote.mode === 'diagnostica' && quote.diagnosi && (
          <div className="mt-5 rounded border border-zinc-300 bg-zinc-50 p-3.5">
            <p className="text-xs font-bold uppercase text-zinc-800">
              Diagnostica Tecnica — Urgenza {quote.diagnosi.livelloUrgenza}
            </p>
            <p className="mt-1 text-xs text-zinc-800">
              <strong>Causa probabile:</strong> {quote.diagnosi.causaProbabile}
            </p>
            <p className="mt-1 text-xs text-zinc-800">
              <strong>Sicurezza:</strong> {quote.diagnosi.sicurezza}
            </p>
          </div>
        )}

        <table className="mt-6 w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-900 text-left font-semibold text-zinc-800">
              <th className="py-2">Descrizione Materiali / Ricambi</th>
              <th className="py-2 text-right">Q.tà</th>
              <th className="py-2 text-center">Unità</th>
              <th className="py-2 text-right">Prezzo Unit.</th>
              <th className="py-2 text-right">Importo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {quote.materiali.map((item) => (
              <tr key={item.id}>
                <td className="py-2 text-zinc-900">{item.nome}</td>
                <td className="py-2 text-right font-mono tabular-nums">{item.quantita}</td>
                <td className="py-2 text-center">{item.unita}</td>
                <td className="py-2 text-right font-mono tabular-nums">{formatEuro(item.prezzoUnitario)}</td>
                <td className="py-2 text-right font-mono tabular-nums">
                  {formatEuro(calculateMaterialLineTotal(item))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-6 flex justify-end">
          <dl className="w-72 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-zinc-600">Materiali (incl. ricarico {quote.ricaricoPercentuale}%)</dt>
              <dd className="font-mono tabular-nums">{formatEuro(totals.materialiConRicarico)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-600">
                Manodopera ({quote.oreManodopera}h × {formatEuro(quote.tariffaOraria)})
              </dt>
              <dd className="font-mono tabular-nums">{formatEuro(totals.subtotaleManodopera)}</dd>
            </div>
            {totals.importoSconto > 0 && (
              <div className="flex justify-between text-emerald-700">
                <dt>Sconto applicato ({quote.scontoPercentuale}%)</dt>
                <dd className="font-mono tabular-nums">-{formatEuro(totals.importoSconto)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-zinc-300 pt-1.5 font-medium">
              <dt>Imponibile</dt>
              <dd className="font-mono tabular-nums">{formatEuro(totals.imponibile)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-600">IVA ({quote.aliquotaIva}%)</dt>
              <dd className="font-mono tabular-nums">{formatEuro(totals.importoIva)}</dd>
            </div>
            <div className="flex justify-between border-t-2 border-zinc-900 pt-2 text-sm font-bold">
              <dt>TOTALE PREVENTIVO</dt>
              <dd className="font-mono tabular-nums">{formatEuro(totals.totaleFinale)}</dd>
            </div>
          </dl>
        </div>

        {quote.noteTecniche.trim() && (
          <div className="mt-6 border-t border-zinc-200 pt-3">
            <p className="text-xs font-semibold uppercase text-zinc-600">Note Tecniche e Condizioni</p>
            <p className="mt-1 whitespace-pre-wrap text-xs text-zinc-800">{quote.noteTecniche}</p>
          </div>
        )}

        <div className="mt-8 grid grid-cols-2 gap-8 border-t border-zinc-300 pt-5">
          <div>
            <p className="text-xs text-zinc-600">Timbro / Firma Esecutore</p>
            <p className="mt-8 border-t border-zinc-400 pt-1 text-xs font-medium text-zinc-800">
              {companyName}
            </p>
          </div>
          <div>
            <p className="text-xs text-zinc-600">Firma per Accettazione Cliente</p>
            {quote.firmaDataUrl ? (
              <div className="mt-1">
                <img
                  src={quote.firmaDataUrl}
                  alt="Firma digitale del cliente"
                  className="h-16 w-auto object-contain"
                />
                <p className="border-t border-zinc-400 pt-1 text-xs font-medium text-zinc-800">
                  {quote.firmaClienteNome || quote.clienteNome || 'Firmato digitalmente'}
                  {quote.firmatoIl ? ` · ${new Date(quote.firmatoIl).toLocaleDateString('it-IT')}` : ''}
                </p>
              </div>
            ) : (
              <p className="mt-8 border-t border-zinc-400 pt-1 text-xs text-zinc-500">
                Data e firma cliente
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
