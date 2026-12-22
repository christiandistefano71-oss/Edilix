import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  CheckCircle2,
  Copy,
  FileDown,
  FileText,
  FolderOpen,
  PenTool,
  Percent,
  Search,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { AnalysisMode, FiscalRegime, QuoteRecord, QuoteStatus } from '../types';
import {
  PRO_PRICE_EUR_MONTH,
  PRO_SCAN_FREE_TRIALS,
  calculateCrmStats,
  calculateExecutiveMetrics,
  calculateQuoteTotals,
  formatEuro,
  getEffectiveQuoteStatus,
  getProScanTrialsRemaining,
} from '../utils/quoteMath';
import { generateQuotePdfBlob } from '../utils/pdfExport';
import { DigitalPassportModal } from './DigitalPassportModal';

interface HistoryViewProps {
  quotes: QuoteRecord[];
  companyName: string;
  companyVat?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyIban?: string;
  companyLogoDataUrl?: string;
  companySignatureDataUrl?: string;
  fiscalRegime?: FiscalRegime;
  customSupplierName?: string;
  isPro?: boolean;
  proScanTrialsUsed?: number;
  pdfsExportedCount?: number;
  onOpenQuote: (quoteId: string) => void;
  onUpdateQuote: (updated: QuoteRecord) => void;
  onDuplicateQuote: (quoteId: string) => void;
  onDeleteQuote: (quoteId: string) => void;
  onCreateNew: () => void;
  onOpenPaywall?: () => void;
  onPdfExported?: () => void;
}

const STATUS_STYLE: Record<QuoteStatus, string> = {
  in_attesa: 'border-zinc-700 bg-zinc-900 text-zinc-300',
  approvato: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  completato: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

export function HistoryView({
  quotes,
  companyName,
  companyVat,
  companyAddress,
  companyPhone,
  companyIban,
  companyLogoDataUrl,
  companySignatureDataUrl,
  fiscalRegime,
  customSupplierName,
  isPro = false,
  proScanTrialsUsed = 0,
  pdfsExportedCount = 0,
  onOpenQuote,
  onUpdateQuote,
  onDuplicateQuote,
  onDeleteQuote,
  onCreateNew,
  onOpenPaywall,
  onPdfExported,
}: HistoryViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | AnalysisMode>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | QuoteStatus>('all');
  const [passportQuoteId, setPassportQuoteId] = useState<string | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
  const [exportedPdfNotice, setExportedPdfNotice] = useState<{
    filename: string;
    url: string;
  } | null>(null);

  const crmStats = useMemo(() => calculateCrmStats(quotes), [quotes]);
  const execMetrics = useMemo(() => calculateExecutiveMetrics(quotes), [quotes]);
  const proScanRemaining = getProScanTrialsRemaining(proScanTrialsUsed, isPro);

  const passportQuote = useMemo(
    () => quotes.find((q) => q.id === passportQuoteId) ?? null,
    [quotes, passportQuoteId],
  );

  const filteredQuotes = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return quotes.filter((q) => {
      if (modeFilter !== 'all' && q.mode !== modeFilter) return false;
      const effStatus = getEffectiveQuoteStatus(q);
      if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
      if (!query) return true;
      return (
        q.titolo.toLowerCase().includes(query) ||
        q.clienteNome.toLowerCase().includes(query) ||
        q.numeroPreventivo.toLowerCase().includes(query) ||
        q.categoria.toLowerCase().includes(query)
      );
    });
  }, [quotes, searchTerm, modeFilter, statusFilter]);

  const handleStatusChange = (quote: QuoteRecord, nextStatus: QuoteStatus) => {
    onUpdateQuote({
      ...quote,
      status: nextStatus,
      aggiornatoIl: new Date().toISOString(),
    });
  };

  const handleQuickPdfExport = async (quote: QuoteRecord) => {
    setExportingPdfId(quote.id);
    try {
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
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportedPdfNotice({ filename, url });
      onPdfExported?.();
    } finally {
      setExportingPdfId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-zinc-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-500">
            CRM Clienti &amp; Storico Cantieri
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-100 md:text-3xl">
            Cantieri, Fatturato &amp; Passaporti
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Traccia lo stato di ogni preventivo, monitora il fatturato mensile ed emetti PDF A4 o Passaporti QR.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
        >
          Nuovo Sopralluogo
        </button>
      </div>

      {/* DASHBOARD EXECUTIVE: Valore Generato, Margine Netto al Netto Sconti, Piano PRO SaaS */}
      <section
        data-testid="executive-dashboard"
        aria-label="Dashboard Executive"
        className="animate-pro-view-in grid gap-3 md:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-2xl border border-white/10 bg-zinc-900/75 p-4 backdrop-blur-xl">
          <div className="flex items-center justify-between text-xs font-medium text-amber-400">
            <span>Valore Economico Generato</span>
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
          </div>
          <p
            data-testid="exec-generated-value"
            className="mt-2 font-mono text-2xl font-semibold text-zinc-50 tabular-nums"
          >
            {formatEuro(execMetrics.totalGeneratedValue)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
            Mese: <span className="font-mono text-zinc-200">{formatEuro(crmStats.monthlyRevenue)}</span> · Conv. {crmStats.conversionPct}%
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-zinc-900/75 p-4 backdrop-blur-xl">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-400">
            <span>Margine Netto (dopo sconti)</span>
            <Percent className="h-4 w-4" aria-hidden="true" />
          </div>
          <p
            data-testid="exec-net-margin"
            className="mt-2 font-mono text-2xl font-semibold text-emerald-300 tabular-nums"
          >
            {formatEuro(execMetrics.netMarginAfterDiscount)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
            Margine <strong className="font-mono text-emerald-300">{execMetrics.netMarginPct}%</strong> · Sconti -{formatEuro(execMetrics.totalDiscountGiven)}
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-zinc-900/75 p-4 backdrop-blur-xl">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
            <span>Portafoglio Confermato</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </div>
          <p
            data-testid="crm-confirmed-revenue"
            className="mt-2 font-mono text-2xl font-semibold text-zinc-50 tabular-nums"
          >
            {formatEuro(crmStats.confirmedTotalRevenue)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
            {crmStats.approvedCount} approvati · {crmStats.completedCount} completati · {crmStats.pendingCount} in attesa
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-amber-500/35 bg-zinc-900/80 p-4 backdrop-blur-xl">
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-amber-400">
              <span>{isPro ? 'Piano PRO attivo' : `Piano PRO · €${PRO_PRICE_EUR_MONTH}/m`}</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </div>
            <p
              data-testid="exec-pro-counters"
              className="mt-2 font-mono text-xs text-zinc-200 tabular-nums"
            >
              PRO SCAN: <strong className="text-amber-300">{isPro ? 'Illimitato' : `${proScanRemaining}/${PRO_SCAN_FREE_TRIALS}`}</strong> · PDF A4: <strong className="text-amber-300">{pdfsExportedCount}</strong>
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">
              {isPro
                ? 'Sblocco illimitato PRO SCAN LIVE e PDF A4 attivo.'
                : 'Sblocca PRO SCAN LIVE e PDF A4 illimitati.'}
            </p>
          </div>
          {!isPro && onOpenPaywall && (
            <button
              type="button"
              onClick={onOpenPaywall}
              className="mt-3 inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 transition-all duration-150 hover:bg-amber-400 active:scale-[0.98]"
            >
              Attiva PRO (€{PRO_PRICE_EUR_MONTH}/mese)
            </button>
          )}
        </div>
      </section>

      {exportedPdfNotice && (
        <div
          data-testid="history-pdf-success"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-300"
        >
          <span>
            PDF A4 generato: <strong className="font-mono">{exportedPdfNotice.filename}</strong>
          </span>
          <a
            href={exportedPdfNotice.url}
            download={exportedPdfNotice.filename}
            className="font-semibold underline hover:text-emerald-200"
          >
            Scarica di nuovo
          </a>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cerca per titolo, cliente, numero..."
              aria-label="Cerca nello storico preventivi"
              className="w-full rounded-lg border border-zinc-800 bg-[#18181b] py-2.5 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="inline-flex flex-wrap rounded-lg border border-zinc-800 bg-[#18181b] p-1 self-start">
            {(
              [
                { id: 'all', label: 'Tutti' },
                { id: 'preventivo', label: 'Sopralluogo' },
                { id: 'diagnostica', label: 'Dottore Guasti' },
                { id: 'pro_scan', label: 'PRO Scan' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setModeFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  modeFilter === tab.id
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-300 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-500">Stato cantiere:</span>
          {(
            [
              { id: 'all', label: 'Tutti gli stati' },
              { id: 'in_attesa', label: 'In Attesa' },
              { id: 'approvato', label: 'Approvato ✓' },
              { id: 'completato', label: 'Lavoro Completato' },
            ] as const
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStatusFilter(st.id)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                statusFilter === st.id
                  ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                  : 'border-zinc-800 bg-[#18181b] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {quotes.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-[#18181b] p-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-zinc-600" aria-hidden="true" />
          <h2 className="mt-3 font-display text-lg font-semibold text-zinc-200">
            Nessun preventivo salvato in archivio
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-zinc-400">
            Genera il tuo primo preventivo da sopralluogo o avvia una diagnostica guasti per salvarlo automaticamente qui.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            Crea Primo Preventivo
          </button>
        </div>
      ) : filteredQuotes.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-[#18181b] p-8 text-center">
          <p className="text-sm text-zinc-400">
            Nessun risultato trovato per i filtri selezionati.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-[#18181b]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-xs font-medium text-zinc-400">
                <th className="px-4 py-3">Codice</th>
                <th className="px-4 py-3">Intervento e Cliente</th>
                <th className="px-4 py-3">Stato Cantiere</th>
                <th className="px-4 py-3">Firma</th>
                <th className="px-4 py-3 text-right">Totale</th>
                <th className="px-4 py-3 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {filteredQuotes.map((quote) => {
                const totals = calculateQuoteTotals(quote);
                const effStatus = getEffectiveQuoteStatus(quote);
                return (
                  <tr
                    key={quote.id}
                    className="transition-colors hover:bg-zinc-900/60"
                  >
                    <td className="px-4 py-3.5 font-mono text-xs text-zinc-300 tabular-nums whitespace-nowrap">
                      {quote.numeroPreventivo}
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => onOpenQuote(quote.id)}
                        className="text-left font-medium text-zinc-100 hover:text-amber-400 transition-colors"
                      >
                        {quote.titolo}
                      </button>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                        <span>{quote.clienteNome || 'Cliente da definire'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{quote.categoria}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {new Date(quote.creatoIl).toLocaleDateString('it-IT')}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <select
                        aria-label={`Stato preventivo ${quote.numeroPreventivo}`}
                        value={effStatus}
                        onChange={(e) => handleStatusChange(quote, e.target.value as QuoteStatus)}
                        className={`rounded-md border px-2 py-1 text-xs font-semibold focus:border-amber-500 focus:outline-none ${STATUS_STYLE[effStatus]}`}
                      >
                        <option value="in_attesa" className="bg-zinc-950 text-zinc-200">
                          In Attesa
                        </option>
                        <option value="approvato" className="bg-zinc-950 text-amber-300">
                          Approvato ✓
                        </option>
                        <option value="completato" className="bg-zinc-950 text-emerald-300">
                          Lavoro Completato
                        </option>
                      </select>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      {quote.firmaDataUrl ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Firmato
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-zinc-400">
                          <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                          Da firmare
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-semibold text-zinc-100 tabular-nums whitespace-nowrap">
                      {formatEuro(totals.totaleFinale)}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenQuote(quote.id)}
                          aria-label={`Apri ${quote.titolo}`}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-[#09090b] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500 hover:text-amber-400"
                        >
                          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          Apri
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickPdfExport(quote)}
                          disabled={exportingPdfId === quote.id}
                          aria-label={`Scarica PDF ${quote.numeroPreventivo}`}
                          title="Scarica PDF A4"
                          className="rounded-md border border-zinc-800 bg-[#09090b] p-1.5 text-zinc-300 hover:border-amber-500 hover:text-amber-400 disabled:opacity-50"
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPassportQuoteId(quote.id)}
                          aria-label={`Passaporto QR ${quote.numeroPreventivo}`}
                          title="Apri Passaporto Digitale QR"
                          className="rounded-md border border-zinc-800 bg-[#09090b] p-1.5 text-emerald-400 hover:border-emerald-500"
                        >
                          <Award className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateQuote(quote.id)}
                          aria-label={`Duplica ${quote.titolo}`}
                          className="rounded-md border border-zinc-800 bg-[#09090b] p-1.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteQuote(quote.id)}
                          aria-label={`Elimina ${quote.titolo}`}
                          className="rounded-md border border-zinc-800 bg-[#09090b] p-1.5 text-zinc-400 hover:border-red-500/50 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <DigitalPassportModal
        isOpen={Boolean(passportQuote)}
        quote={passportQuote}
        companyName={companyName}
        companyVat={companyVat}
        companyAddress={companyAddress}
        companyPhone={companyPhone}
        companyLogoDataUrl={companyLogoDataUrl}
        companySignatureDataUrl={companySignatureDataUrl}
        onUpdateQuote={onUpdateQuote}
        onClose={() => setPassportQuoteId(null)}
      />
    </div>
  );
}
