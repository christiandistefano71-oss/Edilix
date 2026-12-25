import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Home, Percent, Store, Wrench, X } from 'lucide-react';
import type { AppUsageState, PreferredSupplier, TradeCategory, UserProfileType } from '../types';
import { calculateDiscountPreview, formatEuro } from '../utils/quoteMath';
import { SUPPLIERS } from '../utils/suppliers';
import { ForgeLogo } from './ForgeLogo';

interface OnboardingWizardProps {
  isOpen: boolean;
  initialState: AppUsageState;
  canDismiss: boolean;
  onClose: () => void;
  onComplete: (updates: {
    userType: UserProfileType;
    companyName: string;
    defaultCategory: TradeCategory;
    defaultHourlyRate: number;
    defaultMarkupPct: number;
    maxDiscountPct: number;
    preferredSupplier: PreferredSupplier;
    onboardingCompleted: boolean;
  }) => void;
}

const CATEGORIES: TradeCategory[] = ['Idraulica', 'Elettricità', 'Muratura', 'Manutenzione'];

const RATE_PRESETS = [
  { rate: 35, label: '35€/ora - Standard' },
  { rate: 45, label: '45€/ora - Specializzato' },
  { rate: 60, label: '60€/ora - Pronto Intervento' },
];

export function OnboardingWizard({
  isOpen,
  initialState,
  canDismiss,
  onClose,
  onComplete,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [userType, setUserType] = useState<UserProfileType>(
    initialState.userType ?? 'professionista',
  );
  const [companyName, setCompanyName] = useState(initialState.companyName);
  const [defaultCategory, setDefaultCategory] = useState<TradeCategory>(initialState.defaultCategory);
  const [defaultHourlyRate, setDefaultHourlyRate] = useState<number>(initialState.defaultHourlyRate);
  const [defaultMarkupPct, setDefaultMarkupPct] = useState<number>(initialState.defaultMarkupPct);
  const [maxDiscountPct, setMaxDiscountPct] = useState<number>(initialState.maxDiscountPct);
  const [preferredSupplier, setPreferredSupplier] = useState<PreferredSupplier>(
    initialState.preferredSupplier,
  );
  const [exampleQuoteBase, setExampleQuoteBase] = useState<number>(1000);

  if (!isOpen) return null;

  const discountPreview = calculateDiscountPreview(exampleQuoteBase, maxDiscountPct);

  const handleFinishPrivate = () => {
    onComplete({
      userType: 'privato',
      companyName: 'Casa Privata',
      defaultCategory: 'Muratura',
      defaultHourlyRate: 40,
      defaultMarkupPct: 0,
      maxDiscountPct: 0,
      preferredSupplier: 'Leroy Merlin',
      onboardingCompleted: true,
    });
  };

  const handleFinish = () => {
    onComplete({
      userType,
      companyName: companyName.trim() || 'Impresa Artigiana',
      defaultCategory,
      defaultHourlyRate: Math.max(15, Number(defaultHourlyRate) || 45),
      defaultMarkupPct: Math.max(0, Number(defaultMarkupPct) || 0),
      maxDiscountPct: Math.min(50, Math.max(0, Number(maxDiscountPct) || 0)),
      preferredSupplier,
      onboardingCompleted: true,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      data-testid="onboarding-wizard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm overflow-y-auto sm:p-4"
    >
      <div className="animate-pro-view-in my-auto max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-zinc-900/95 p-5 shadow-2xl backdrop-blur-xl md:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-4">
          <div className="space-y-2">
            <ForgeLogo size="sm" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-500">
                {step === 0
                  ? 'Benvenuto in EDILIX · Scegli il tuo profilo'
                  : `Configurazione Attività · Passo ${step} di 3`}
              </p>
              <h2 id="onboarding-title" className="mt-1 font-display text-xl font-bold text-zinc-100 md:text-2xl">
                {step === 0
                  ? 'Sei un Privato o un Professionista?'
                  : step === 1
                    ? 'Dati Ditta, Mestiere e Tariffa Oraria'
                    : step === 2
                      ? 'Margine Materiali e Sconto Massimo'
                      : 'Scegli il Tuo Fornitore Preferito'}
              </h2>
            </div>
          </div>
          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi configurazione guidata"
              className="rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Step 0: Dual Persona Selector (Privato vs Professionista) */}
        {step === 0 && (
          <div className="mt-5 grid gap-3.5 sm:grid-cols-2" data-testid="onboarding-profile-selector">
            <button
              type="button"
              data-testid="select-profile-privato"
              onClick={() => {
                setUserType('privato');
                handleFinishPrivate();
              }}
              className="group flex flex-col justify-between gap-4 rounded-2xl border border-emerald-500/40 bg-emerald-950/20 p-5 text-left transition-all duration-150 hover:border-emerald-400 hover:bg-emerald-950/35 active:scale-[0.98]"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-300">
                    <Home className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    19€ una tantum
                  </span>
                </div>
                <div>
                  <p className="font-display text-base font-bold text-zinc-50">
                    SONO UN PRIVATO
                  </p>
                  <p className="text-xs font-medium text-emerald-300">
                    Casa / Ristrutturazione
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-zinc-300">
                  Nessuna Partita IVA richiesta e nessuna tariffa oraria da impostare. Scansiona la casa, ottieni la Planimetria 2D con gli impianti (scatolette, punti acqua, pilastri) e una stima trasparente dei costi di mercato senza spendere 500€ di geometra.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 group-hover:translate-x-0.5 transition-transform">
                Inizia subito come Privato
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              data-testid="select-profile-professionista"
              onClick={() => {
                setUserType('professionista');
                setStep(1);
              }}
              className="group flex flex-col justify-between gap-4 rounded-2xl border border-amber-500/45 bg-amber-950/20 p-5 text-left transition-all duration-150 hover:border-amber-400 hover:bg-amber-950/35 active:scale-[0.98]"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15 text-amber-300">
                    <Wrench className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    Pro 39€/mese
                  </span>
                </div>
                <div>
                  <p className="font-display text-base font-bold text-zinc-50">
                    SONO UN PROFESSIONISTA
                  </p>
                  <p className="text-xs font-medium text-amber-300">
                    Artigiano / Impresa Edile
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-zinc-300">
                  Sblocca listini personali, margini di ricarico %, link diretti ai magazzini (Leroy Merlin, Tecnomat, Brico, Würth), logo aziendale sul PDF e firma digitale del cliente sul posto.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 group-hover:translate-x-0.5 transition-transform">
                Configura la tua impresa
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </button>
          </div>
        )}

        {/* 3-Step Progress Bar (Professionista flow only) */}
        {step > 0 && (
          <div className="mt-5 grid grid-cols-3 gap-2">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={`h-1.5 rounded-full transition-colors ${
                  idx <= step ? 'bg-amber-500' : 'bg-zinc-800'
                }`}
              />
            ))}
          </div>
        )}

        {/* Step 1: Company, Trade, Rate Pills */}
        {step === 1 && (
          <div className="mt-6 space-y-5">
            <div>
              <label htmlFor="onb-company-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Nome Ditta o Artigiano
              </label>
              <input
                id="onb-company-name"
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Es. Termoidraulica Rossi Srl"
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-4 py-3 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-2">
                <Wrench className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                Mestiere Principale
              </span>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDefaultCategory(cat)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      defaultCategory === cat
                        ? 'border-amber-500 bg-amber-500 text-zinc-950'
                        : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="onb-hourly-rate" className="block text-xs font-medium text-zinc-300 mb-2">
                Tariffa Oraria Manodopera (€/ora)
              </label>
              <div className="flex flex-wrap gap-2 mb-3">
                {RATE_PRESETS.map((preset) => (
                  <button
                    key={preset.rate}
                    type="button"
                    onClick={() => setDefaultHourlyRate(preset.rate)}
                    className={`min-h-[40px] rounded-full border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      defaultHourlyRate === preset.rate
                        ? 'border-amber-500 bg-amber-500/20 text-amber-400'
                        : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <input
                id="onb-hourly-rate"
                type="number"
                min={15}
                max={300}
                value={defaultHourlyRate}
                onChange={(e) => setDefaultHourlyRate(Math.max(0, Number(e.target.value) || 0))}
                className="w-40 rounded-xl border border-zinc-800 bg-[#09090b] px-4 py-2.5 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Step 2: Markup & Max Discount + Visual Euro Calculator */}
        {step === 2 && (
          <div className="mt-6 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="onb-markup" className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                    <Percent className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                    Margine sui Materiali (%)
                  </label>
                  <span className="font-mono text-sm font-bold text-amber-400 tabular-nums">
                    +{defaultMarkupPct}%
                  </span>
                </div>
                <input
                  id="onb-markup"
                  type="range"
                  min={0}
                  max={50}
                  step={1}
                  value={defaultMarkupPct}
                  onChange={(e) => setDefaultMarkupPct(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
                <div className="mt-1 flex justify-between text-[11px] font-mono text-zinc-500">
                  <span>0%</span>
                  <span>25%</span>
                  <span>50%</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="onb-discount" className="text-xs font-medium text-zinc-300">
                    Sconto Massimo Cliente (%)
                  </label>
                  <span className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                    -{maxDiscountPct}%
                  </span>
                </div>
                <input
                  id="onb-discount"
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  value={maxDiscountPct}
                  onChange={(e) => setMaxDiscountPct(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
                <div className="mt-1 flex justify-between text-[11px] font-mono text-zinc-500">
                  <span>0%</span>
                  <span>15%</span>
                  <span>30%</span>
                </div>
              </div>
            </div>

            {/* Instant Visual Euro Calculator */}
            <div className="rounded-xl border border-amber-500/40 bg-[#09090b] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-500">
                  Calcolatore Visivo Istantaneo
                </p>
                <div className="flex items-center gap-2">
                  <label htmlFor="calc-base-amount" className="text-xs text-zinc-400">
                    Simula preventivo da:
                  </label>
                  <select
                    id="calc-base-amount"
                    value={exampleQuoteBase}
                    onChange={(e) => setExampleQuoteBase(Number(e.target.value))}
                    className="rounded-md border border-zinc-800 bg-[#18181b] px-2.5 py-1 font-mono text-xs text-zinc-100"
                  >
                    <option value={500}>500 €</option>
                    <option value={1000}>1.000 €</option>
                    <option value={2500}>2.500 €</option>
                    <option value={5000}>5.000 €</option>
                  </select>
                </div>
              </div>

              <p data-testid="discount-calculator-text" className="text-sm leading-relaxed text-zinc-200">
                Con sconto max <strong className="font-mono text-amber-400">{maxDiscountPct}%</strong>, su un preventivo da{' '}
                <strong className="font-mono text-zinc-100">{formatEuro(exampleQuoteBase)}</strong>{' '}
                potrai concedere fino a{' '}
                <strong className="font-mono text-emerald-400">{formatEuro(discountPreview.discountEuro)}</strong>{' '}
                di sconto restando in profitto (totale cliente{' '}
                <strong className="font-mono text-zinc-100">{formatEuro(discountPreview.netAfterDiscount)}</strong>).
              </p>

              <div className="grid grid-cols-3 gap-3 border-t border-zinc-800 pt-3 text-center">
                <div>
                  <p className="text-[11px] text-zinc-500">Listino</p>
                  <p className="font-mono text-sm font-bold text-zinc-200 tabular-nums">
                    {formatEuro(exampleQuoteBase)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-500">Sconto Max</p>
                  <p className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                    -{formatEuro(discountPreview.discountEuro)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-500">Netto Minimo</p>
                  <p className="font-mono text-sm font-bold text-amber-400 tabular-nums">
                    {formatEuro(discountPreview.netAfterDiscount)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Preferred Supplier */}
        {step === 3 && (
          <div className="mt-6 space-y-4">
            <p className="text-xs text-zinc-400 flex items-center gap-2">
              <Store className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
              Useremo questo fornitore per allineare le stime prezzi e generare i link diretti ai prodotti nel preventivo.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {SUPPLIERS.map((sup) => {
                const selected = preferredSupplier === sup.id;
                return (
                  <button
                    key={sup.id}
                    type="button"
                    onClick={() => setPreferredSupplier(sup.id)}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                      selected
                        ? 'border-amber-500 bg-amber-500/10'
                        : 'border-zinc-800 bg-[#09090b] hover:border-zinc-700'
                    }`}
                  >
                    <div>
                      <p className={`font-display text-base font-bold ${selected ? 'text-amber-400' : 'text-zinc-100'}`}>
                        {sup.label}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-400">{sup.tagline}</p>
                      <p className="mt-1 font-mono text-[11px] text-zinc-500">{sup.domain}</p>
                    </div>
                    {selected && (
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-zinc-950">
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Navigation Footer (Professionista steps 1..3) */}
        {step > 0 && (
          <div className="mt-8 flex items-center justify-between gap-3 border-t border-zinc-800 pt-5">
            <button
              type="button"
              onClick={() => setStep((s) => (s === 3 ? 2 : s === 2 ? 1 : 0))}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-700 bg-[#09090b] px-4 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Indietro
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-400 whitespace-nowrap"
              >
                Continua
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-400 whitespace-nowrap"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Completa Configurazione
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
