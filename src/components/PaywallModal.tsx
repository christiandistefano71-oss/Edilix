import { ArrowUpRight, Check, CreditCard, ShieldCheck, TrendingUp, X, XCircle } from 'lucide-react';
import {
  FREE_QUOTE_LIMIT,
  PRO_PRICE_EUR_MONTH,
  PRO_SCAN_FREE_TRIALS,
  SCAN_360_FREE_TRIALS,
} from '../utils/quoteMath';

export type PaywallReason = 'quotes' | 'pro_scan' | 'scan_360' | 'pdf_hd' | 'upgrade';

interface PaywallModalProps {
  isOpen: boolean;
  reason: PaywallReason;
  freeQuotesGenerated: number;
  stripePaymentLink?: string;
  onClose: () => void;
  onActivatePro: () => void;
}

const COMPARISON_ROWS = [
  {
    feature: 'Rilievo stanza & Planimetria CAD',
    without: '45 min con metro e fogli volanti',
    withPro: '60 sec a 360° con SVG architettonico',
  },
  {
    feature: 'Errori su porte, finestre e m²',
    without: 'Doppioni e materiale ordinato in difetto',
    withPro: 'Anti-duplicazione AI + quote editabili',
  },
  {
    feature: 'Esportazione PDF A4 al cliente',
    without: 'Bozza con filigrana anteprima',
    withPro: 'PDF HD studio tecnico senza filigrana',
  },
  {
    feature: 'Preventivo + Ordine fornitore',
    without: 'Ore perse la sera al PC',
    withPro: 'Pronto in cantiere + link reali fornitore',
  },
];

export function PaywallModal({
  isOpen,
  reason,
  freeQuotesGenerated,
  stripePaymentLink,
  onClose,
  onActivatePro,
}: PaywallModalProps) {
  if (!isOpen) return null;

  const hasStripeLink = Boolean(stripePaymentLink && /^https?:\/\//i.test(stripePaymentLink.trim()));

  const headline =
    reason === 'scan_360'
      ? 'Sblocca Rilievi Laser 360° Illimitati'
      : reason === 'pdf_hd'
        ? 'Esporta la Planimetria PDF HD senza filigrana'
        : 'Passa a EDILIX PRO per Chiudere Più Cantieri';

  const descriptionText =
    reason === 'scan_360'
      ? `Hai completato la tua ${SCAN_360_FREE_TRIALS}ª Scansione 360° gratuita con planimetria architettonica automatica. Con EDILIX PRO hai rilievi 360° illimitati e PDF HD senza filigrana per ogni cliente.`
      : reason === 'pdf_hd'
        ? 'Presenta ai tuoi clienti una planimetria da studio tecnico in alta risoluzione senza filigrana, pronta da firmare sul posto e inviare su WhatsApp.'
        : reason === 'pro_scan'
          ? `Hai utilizzato tutte le ${PRO_SCAN_FREE_TRIALS} prove gratuite della modalità PRO SCAN LIVE. Attiva EDILIX PRO per usarla senza limiti in cantiere.`
          : reason === 'quotes'
            ? `Hai raggiunto la soglia di ${FREE_QUOTE_LIMIT} preventivi gratuiti (${freeQuotesGenerated}/${FREE_QUOTE_LIMIT} utilizzati). Passa al piano PRO per lavorare senza interruzioni.`
            : 'Rilievo 360° automatico, planimetrie CAD senza filigrana, preventivi infiniti, ordini fornitore e firma digitale.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      data-testid="paywall-modal"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/82 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="animate-pro-view-in my-auto max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-amber-500/35 bg-zinc-900/95 p-4 shadow-2xl backdrop-blur-xl sm:p-6 md:p-7">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-amber-400">
              EDILIX PRO · €{PRO_PRICE_EUR_MONTH}/mese
            </p>
            <h2 id="paywall-title" className="mt-0.5 font-display text-lg font-bold leading-tight text-zinc-50 sm:text-xl md:text-2xl">
              {headline}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra abbonamento Pro"
            className="rounded-lg border border-zinc-800 p-2 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-zinc-300 sm:text-sm">{descriptionText}</p>

        {/* Guarantee Banner */}
        <div
          data-testid="paywall-roi-banner"
          className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-500/45 bg-emerald-950/30 p-3"
        >
          <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400 sm:h-5 sm:w-5" aria-hidden="true" />
          <p className="text-[11.5px] leading-snug text-emerald-100 sm:text-xs sm:leading-relaxed">
            <strong className="font-bold text-emerald-300">
              Ti ripaghi l&apos;abbonamento con 1 solo preventivo chiuso.
            </strong>{' '}
            Oltre 45 minuti risparmiati a rilievo, zero errori sui materiali e una presentazione che ti distingue subito dalla concorrenza.
          </p>
        </div>

        {/* Direct Comparison Table: Senza EDILIX vs Con EDILIX PRO */}
        <div
          data-testid="paywall-comparison-table"
          className="mt-3 overflow-hidden rounded-xl border border-zinc-800 bg-[#09090b]"
        >
          <div className="grid grid-cols-2 border-b border-zinc-800 text-[10.5px] font-bold uppercase tracking-wider sm:text-[11px]">
            <div className="flex items-center gap-1.5 bg-zinc-950 px-3 py-2 text-zinc-400">
              <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
              <span>Senza EDILIX</span>
            </div>
            <div className="flex items-center gap-1.5 bg-amber-500/12 px-3 py-2 text-amber-300">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>Con EDILIX PRO</span>
            </div>
          </div>
          <div className="divide-y divide-zinc-800/80">
            {COMPARISON_ROWS.map((row) => (
              <div key={row.feature} className="grid grid-cols-2 text-[11px] sm:text-[11.5px]">
                <div className="px-2.5 py-2 leading-snug text-zinc-400 sm:px-3">
                  <span className="mb-0.5 block text-[9.5px] font-semibold uppercase tracking-wide text-zinc-500 sm:text-[10px]">
                    {row.feature}
                  </span>
                  {row.without}
                </div>
                <div className="bg-emerald-950/15 px-2.5 py-2 font-medium leading-snug text-zinc-100 sm:px-3">
                  <span className="mb-0.5 block text-[9.5px] font-semibold uppercase tracking-wide text-emerald-400/90 sm:text-[10px]">
                    Incluso PRO
                  </span>
                  {row.withPro}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-3.5 flex flex-col-reverse gap-2 sm:mt-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 sm:min-h-[44px]"
          >
            Continua con anteprima
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {hasStripeLink && (
              <a
                href={stripePaymentLink!.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-amber-500/60 bg-amber-500/10 px-4 py-2 text-xs font-bold text-amber-300 transition-colors hover:bg-amber-500/20 sm:min-h-[44px]"
              >
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                Checkout Stripe (€{PRO_PRICE_EUR_MONTH}/m)
              </a>
            )}
            <button
              type="button"
              data-testid="activate-pro-cta"
              onClick={onActivatePro}
              className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-zinc-950 shadow-[0_0_24px_rgba(245,158,11,0.3)] transition-all duration-150 hover:bg-amber-400 active:scale-[0.98] sm:w-auto"
            >
              <span>Attiva EDILIX PRO — €{PRO_PRICE_EUR_MONTH}/mese</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-2 text-[10.5px] leading-tight text-zinc-400 sm:text-[11px]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>Disdici quando vuoi · Nessun vincolo annuale · Predisposto per Stripe Payment Links</span>
        </div>
      </div>
    </div>
  );
}
