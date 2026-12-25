import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Briefcase,
  Check,
  CreditCard,
  Home,
  ShieldCheck,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import type { UserProfileType } from '../types';
import {
  FREE_QUOTE_LIMIT,
  GEOMETRA_REFERENCE_PRICE_EUR,
  PRIVATE_SINGLE_SCAN_PRICE_EUR,
  PRO_PRICE_EUR_MONTH,
  PRO_SCAN_FREE_TRIALS,
  SCAN_360_FREE_TRIALS,
} from '../utils/quoteMath';

export type PaywallReason = 'quotes' | 'pro_scan' | 'scan_360' | 'pdf_hd' | 'upgrade';

interface PaywallModalProps {
  isOpen: boolean;
  reason: PaywallReason;
  freeQuotesGenerated: number;
  userType?: UserProfileType;
  stripePaymentLink?: string;
  onClose: () => void;
  onActivatePro: () => void;
  onBuyPrivateSingleScan?: () => void;
}

const PRO_COMPARISON_ROWS = [
  {
    feature: 'Rilievo stanza & Planimetria CAD',
    without: '45 min con metro e fogli volanti',
    withPro: 'Planimetria multi-stanza con impianti',
  },
  {
    feature: 'Listini, margini & fornitori',
    without: 'Ricerche manuali tra cataloghi',
    withPro: 'Leroy Merlin, Tecnomat, Brico e Würth',
  },
  {
    feature: 'Esportazione PDF A4 al cliente',
    without: 'Bozza con filigrana anteprima',
    withPro: 'PDF HD con logo aziendale e firma',
  },
  {
    feature: 'Preventivo + Ordine fornitore',
    without: 'Ore perse la sera al PC',
    withPro: 'Pronto in cantiere in pochi minuti',
  },
];

const PRIVATE_COMPARISON_ROWS = [
  {
    feature: 'Costo del rilievo',
    without: `~€${GEOMETRA_REFERENCE_PRICE_EUR} da geometra`,
    withEdilix: `€${PRIVATE_SINGLE_SCAN_PRICE_EUR} una tantum`,
  },
  {
    feature: 'Tempo di attesa',
    without: '2 settimane per la consegna',
    withEdilix: '2 minuti direttamente da iPhone',
  },
  {
    feature: 'Abbonamenti o vincoli',
    without: 'Spese ricorrenti o preventivi opachi',
    withEdilix: 'Zero abbonamenti, paghi solo 1 volta',
  },
  {
    feature: 'Cosa ottieni subito',
    without: 'Piantina base senza stima costi',
    withEdilix: 'Planimetria 2D + Impianti + PDF costi',
  },
];

export function PaywallModal({
  isOpen,
  reason,
  freeQuotesGenerated,
  userType = 'professionista',
  stripePaymentLink,
  onClose,
  onActivatePro,
  onBuyPrivateSingleScan,
}: PaywallModalProps) {
  const [selectedPlan, setSelectedPlan] = useState<UserProfileType>(userType);

  useEffect(() => {
    if (isOpen) {
      setSelectedPlan(userType);
    }
  }, [isOpen, userType]);

  if (!isOpen) return null;

  const isPrivateView = selectedPlan === 'privato';
  const hasStripeLink = Boolean(stripePaymentLink && /^https?:\/\//i.test(stripePaymentLink.trim()));

  const headline = isPrivateView
    ? 'Sblocca Scansione Completa + PDF Planimetria'
    : reason === 'scan_360'
      ? 'Sblocca Rilievi Multi-Stanza Illimitati'
      : reason === 'pdf_hd'
        ? 'Esporta la Planimetria PDF HD senza filigrana'
        : 'Passa a EDILIX PRO per Chiudere Più Cantieri';

  const descriptionText = isPrivateView
    ? 'Ottieni la Planimetria 2D della tua casa con la mappa degli impianti (scatolette, punti acqua, pilastri) e la stima trasparente dei costi di mercato, senza abbonamento.'
    : reason === 'scan_360'
      ? `Hai completato la tua ${SCAN_360_FREE_TRIALS}ª scansione gratuita con planimetria architettonica. Con EDILIX PRO hai rilievi multi-stanza illimitati e PDF HD senza filigrana.`
      : reason === 'pdf_hd'
        ? 'Presenta ai tuoi clienti una planimetria da studio tecnico in alta risoluzione senza filigrana, pronta da firmare sul posto e inviare su WhatsApp.'
        : reason === 'pro_scan'
          ? `Hai utilizzato tutte le ${PRO_SCAN_FREE_TRIALS} prove gratuite della modalità PRO SCAN LIVE. Attiva EDILIX PRO per usarla senza limiti in cantiere.`
          : reason === 'quotes'
            ? `Hai raggiunto la soglia di ${FREE_QUOTE_LIMIT} preventivi gratuiti (${freeQuotesGenerated}/${FREE_QUOTE_LIMIT} utilizzati). Passa al piano PRO per lavorare senza interruzioni.`
            : 'Rilievi multi-stanza illimitati, listini personali, ricarico %, link diretti ai magazzini, logo PDF e firma digitale.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      data-testid="paywall-modal"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/82 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="animate-pro-view-in my-auto max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-amber-500/35 bg-zinc-900/95 p-4 shadow-2xl backdrop-blur-xl sm:p-6">
        {/* Top Plan Switcher */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-zinc-800 bg-[#09090b] p-1">
            <button
              type="button"
              data-testid="paywall-tab-privato"
              onClick={() => setSelectedPlan('privato')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                isPrivateView
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              Privato · €{PRIVATE_SINGLE_SCAN_PRICE_EUR}
            </button>
            <button
              type="button"
              data-testid="paywall-tab-professionista"
              onClick={() => setSelectedPlan('professionista')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                !isPrivateView
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
              Pro · €{PRO_PRICE_EUR_MONTH}/m
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra piani"
            className="rounded-lg border border-zinc-800 p-2 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div>
          <p
            className={`text-[10.5px] font-bold uppercase tracking-wider ${
              isPrivateView ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {isPrivateView
              ? `SCANSIONE SINGOLA · €${PRIVATE_SINGLE_SCAN_PRICE_EUR} UNA TANTUM`
              : `EDILIX PRO · €${PRO_PRICE_EUR_MONTH}/mese`}
          </p>
          <h2
            id="paywall-title"
            className="mt-0.5 font-display text-lg font-bold leading-tight text-zinc-50 sm:text-xl md:text-2xl"
          >
            {headline}
          </h2>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-zinc-300 sm:text-sm">{descriptionText}</p>

        {/* Highlight Banner */}
        <div
          data-testid="paywall-roi-banner"
          className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-500/45 bg-emerald-950/30 p-3"
        >
          <TrendingUp
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400 sm:h-5 sm:w-5"
            aria-hidden="true"
          />
          {isPrivateView ? (
            <p className="text-[11.5px] leading-snug text-emerald-100 sm:text-xs sm:leading-relaxed">
              <strong className="font-bold text-emerald-300">
                Rilievo tradizionale da geometra: ~{GEOMETRA_REFERENCE_PRICE_EUR}€ e 2 settimane di attesa
              </strong>{' '}
              vs <strong className="font-bold text-white">EDILIX: {PRIVATE_SINGLE_SCAN_PRICE_EUR}€ una tantum in 2 minuti</strong>, zero abbonamenti.
            </p>
          ) : (
            <p className="text-[11.5px] leading-snug text-emerald-100 sm:text-xs sm:leading-relaxed">
              <strong className="font-bold text-emerald-300">
                Ti ripaghi l&apos;abbonamento con 1 solo preventivo chiuso.
              </strong>{' '}
              Listini personalizzati, margine ricarico %, link diretti ai magazzini e PDF HD con il tuo logo.
            </p>
          )}
        </div>

        {/* Comparison Table */}
        <div
          data-testid="paywall-comparison-table"
          className="mt-3 overflow-hidden rounded-xl border border-zinc-800 bg-[#09090b]"
        >
          <div className="grid grid-cols-2 border-b border-zinc-800 text-[10.5px] font-bold uppercase tracking-wider sm:text-[11px]">
            <div className="flex items-center gap-1.5 bg-zinc-950 px-3 py-2 text-zinc-400">
              <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
              <span>{isPrivateView ? 'Geometra' : 'Senza EDILIX'}</span>
            </div>
            <div
              className={`flex items-center gap-1.5 px-3 py-2 ${
                isPrivateView
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/12 text-amber-300'
              }`}
            >
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>{isPrivateView ? `EDILIX €${PRIVATE_SINGLE_SCAN_PRICE_EUR}` : 'Con EDILIX PRO'}</span>
            </div>
          </div>

          <div className="divide-y divide-zinc-800/80">
            {isPrivateView
              ? PRIVATE_COMPARISON_ROWS.map((row) => (
                  <div key={row.feature} className="grid grid-cols-2 text-[11px] sm:text-[11.5px]">
                    <div className="px-2.5 py-2 leading-snug text-zinc-400 sm:px-3">
                      <span className="mb-0.5 block text-[9.5px] font-semibold uppercase tracking-wide text-zinc-500 sm:text-[10px]">
                        {row.feature}
                      </span>
                      {row.without}
                    </div>
                    <div className="bg-emerald-950/20 px-2.5 py-2 font-medium leading-snug text-zinc-100 sm:px-3">
                      <span className="mb-0.5 block text-[9.5px] font-semibold uppercase tracking-wide text-emerald-400/90 sm:text-[10px]">
                        Incluso
                      </span>
                      {row.withEdilix}
                    </div>
                  </div>
                ))
              : PRO_COMPARISON_ROWS.map((row) => (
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

        {/* Actions */}
        <div className="mt-3.5 flex flex-col-reverse gap-2 sm:mt-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 sm:min-h-[44px]"
          >
            Continua con anteprima
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {!isPrivateView && hasStripeLink && (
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

            {isPrivateView ? (
              <button
                type="button"
                data-testid="buy-private-single-cta"
                onClick={() => {
                  if (onBuyPrivateSingleScan) {
                    onBuyPrivateSingleScan();
                  } else {
                    onActivatePro();
                  }
                }}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-zinc-950 shadow-[0_0_24px_rgba(16,185,129,0.28)] transition-all duration-150 hover:bg-emerald-400 active:scale-[0.98] sm:w-auto"
              >
                <span>Acquista Scansione + PDF — €{PRIVATE_SINGLE_SCAN_PRICE_EUR}</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                data-testid="activate-pro-cta"
                onClick={onActivatePro}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-zinc-950 shadow-[0_0_24px_rgba(245,158,11,0.3)] transition-all duration-150 hover:bg-amber-400 active:scale-[0.98] sm:w-auto"
              >
                <span>Attiva EDILIX PRO — €{PRO_PRICE_EUR_MONTH}/mese</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-2 text-[10.5px] leading-tight text-zinc-400 sm:text-[11px]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>
            {isPrivateView
              ? 'Pagamento unico senza rinnovo automatico · Stima tecnico-estimativa digitale'
              : 'Disdici quando vuoi · Nessun vincolo annuale · Predisposto per Stripe Payment Links'}
          </span>
        </div>
      </div>
    </div>
  );
}
