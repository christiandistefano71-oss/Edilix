import { ArrowUpRight, Check, CreditCard, ShieldCheck, TrendingUp, X } from 'lucide-react';
import { FREE_QUOTE_LIMIT, PRO_PRICE_EUR_MONTH, PRO_SCAN_FREE_TRIALS } from '../utils/quoteMath';

interface PaywallModalProps {
  isOpen: boolean;
  reason: 'quotes' | 'pro_scan' | 'upgrade';
  freeQuotesGenerated: number;
  stripePaymentLink?: string;
  onClose: () => void;
  onActivatePro: () => void;
}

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

  const descriptionText =
    reason === 'pro_scan'
      ? `Hai utilizzato tutte le ${PRO_SCAN_FREE_TRIALS} prove gratuite della modalità PRO SCAN LIVE (chiamata vocale AI + visione AR). Attiva EDILIX PRO per usarla senza limiti in cantiere.`
      : reason === 'quotes'
        ? `Hai raggiunto la soglia di ${FREE_QUOTE_LIMIT} preventivi gratuiti (${freeQuotesGenerated}/${FREE_QUOTE_LIMIT} utilizzati). Passa al piano PRO per generare preventivi e scansioni senza interruzioni.`
        : 'Passa a EDILIX PRO per sbloccare chiamate PRO SCAN LIVE illimitate con visione AR, preventivi infiniti, Passaporti QR ed ordini magazzino.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto"
    >
      <div className="animate-pro-view-in my-auto w-full max-w-xl rounded-2xl border border-white/10 bg-zinc-900/90 p-6 backdrop-blur-xl shadow-2xl md:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-500">
              EDILIX PRO · B2B Cantiere
            </p>
            <h2 id="paywall-title" className="mt-1 font-display text-2xl font-bold text-zinc-100">
              Sblocca Preventivi, Diagnostica e PRO Scan Live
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

        <p className="mt-3 text-sm leading-relaxed text-zinc-300">{descriptionText}</p>

        {/* ROI Comparison Banner */}
        <div
          data-testid="paywall-roi-banner"
          className="mt-4 flex items-start gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-3.5"
        >
          <TrendingUp className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
          <div className="text-xs leading-relaxed text-emerald-200">
            <strong className="font-semibold text-emerald-300">ROI Immediato sul Cantiere:</strong>{' '}
            Ti basta <strong>1 solo lavoro chiuso</strong> per ripagarti l&apos;abbonamento per 10 anni
            (€{PRO_PRICE_EUR_MONTH}/mese contro oltre 2 ore risparmiate a preventivo e zero errori sui materiali).
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-zinc-800 bg-[#09090b] p-4">
            <p className="text-xs font-medium text-zinc-400">Piano Free</p>
            <p className="mt-1 font-display text-2xl font-bold text-zinc-200 tabular-nums">
              €0 <span className="text-xs font-normal text-zinc-500">/ mese</span>
            </p>
            <ul className="mt-4 space-y-2 text-xs text-zinc-400">
              <li>• Massimo {FREE_QUOTE_LIMIT} preventivi AI</li>
              <li>• {PRO_SCAN_FREE_TRIALS} prove PRO SCAN LIVE</li>
              <li>• Storico locale sul dispositivo</li>
            </ul>
          </div>

          <div className="rounded-lg border border-amber-500/60 bg-[#09090b] p-4">
            <p className="text-xs font-semibold text-amber-500">Per Artigiani e Imprese</p>
            <p className="mt-1 font-display text-2xl font-bold text-zinc-100 tabular-nums">
              €{PRO_PRICE_EUR_MONTH} <span className="text-xs font-normal text-zinc-400">/ mese</span>
            </p>
            <ul className="mt-4 space-y-2 text-xs text-zinc-200">
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                PRO SCAN LIVE AR + Voce illimitato
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                Ordine Fornitore, Passaporto QR &amp; CRM
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                Firma digitale, PDF A4 &amp; WhatsApp
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-zinc-800 px-4 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800"
          >
            Consulta Storico Esistente
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {hasStripeLink && (
              <a
                href={stripePaymentLink!.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-amber-500/60 bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-300 transition-colors hover:bg-amber-500/20 whitespace-nowrap"
              >
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                Checkout Stripe (€{PRO_PRICE_EUR_MONTH}/m)
              </a>
            )}
            <button
              type="button"
              onClick={onActivatePro}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-all duration-150 hover:bg-amber-400 active:scale-[0.98]"
            >
              <span>Attiva EDILIX PRO — €{PRO_PRICE_EUR_MONTH}/mese</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 text-xs text-zinc-500">
          <ShieldCheck className="h-4 w-4 text-zinc-400" aria-hidden="true" />
          Disdici quando vuoi · Nessun vincolo annuale · Predisposto per Stripe Payment Links
        </div>
      </div>
    </div>
  );
}
