import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Compass,
  CreditCard,
  Crown,
  Home,
  KeyRound,
  Receipt,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppUsageState,
  FiscalRegime,
  PreferredSupplier,
  TradeCategory,
  UserProfileType,
} from '../types';
import {
  FREE_QUOTE_LIMIT,
  PRO_PRICE_EUR_MONTH,
  PRO_SCAN_FREE_TRIALS,
  calculateDiscountPreview,
  formatEuro,
  getDefaultVatForRegime,
  getFiscalRegimeLegalNotice,
  getProScanTrialsRemaining,
  validateProActivationCode,
} from '../utils/quoteMath';
import { SUPPLIERS } from '../utils/suppliers';
import { SignaturePad } from './SignaturePad';

interface SettingsViewProps {
  usageState: AppUsageState;
  onSaveSettings: (updates: Partial<AppUsageState>) => void;
  onReopenOnboarding: () => void;
  onActivatePro: () => void;
  onOpenPaywall: () => void;
}

type SettingsTab = 'profilo' | 'listini' | 'abbonamento';

const CATEGORIES: TradeCategory[] = ['Idraulica', 'Elettricità', 'Muratura', 'Manutenzione'];

const FISCAL_OPTIONS: Array<{
  id: FiscalRegime;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'ordinario_22',
    title: 'Regime Ordinario',
    badge: 'IVA 22%',
    desc: 'Aliquota ordinaria standard per imprese e SRL.',
  },
  {
    id: 'agevolato_10',
    title: 'Ristrutturazione / Manut.',
    badge: 'IVA 10%',
    desc: 'Manutenzione ordinaria/straordinaria su edifici abitativi.',
  },
  {
    id: 'forfettario_0',
    title: 'Regime Forfettario',
    badge: 'IVA 0%',
    desc: 'Esente IVA con dicitura automatica L. 190/2014 nei PDF.',
  },
];

async function resizeLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossibile leggere il file del logo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato immagine non valido.'));
      img.onload = () => {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Errore elaborazione logo.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function SettingsView({
  usageState,
  onSaveSettings,
  onReopenOnboarding,
  onActivatePro,
  onOpenPaywall,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('profilo');

  // Tab 1: Brand & Profile
  const [userType, setUserType] = useState<UserProfileType>(usageState.userType ?? 'professionista');
  const [companyName, setCompanyName] = useState(usageState.companyName);
  const [companyVat, setCompanyVat] = useState(usageState.companyVat);
  const [companyAddress, setCompanyAddress] = useState(usageState.companyAddress);
  const [companyPhone, setCompanyPhone] = useState(usageState.companyPhone);
  const [companyIban, setCompanyIban] = useState(usageState.companyIban);
  const [companyLogoDataUrl, setCompanyLogoDataUrl] = useState<string | undefined>(
    usageState.companyLogoDataUrl,
  );
  const [companySignatureDataUrl, setCompanySignatureDataUrl] = useState<string | undefined>(
    usageState.companySignatureDataUrl,
  );
  const [logoError, setLogoError] = useState<string | null>(null);

  // Tab 2: Rates, Fiscal, Suppliers
  const [defaultCategory, setDefaultCategory] = useState<TradeCategory>(usageState.defaultCategory);
  const [defaultHourlyRate, setDefaultHourlyRate] = useState(usageState.defaultHourlyRate);
  const [emergencyHourlyRate, setEmergencyHourlyRate] = useState(usageState.emergencyHourlyRate);
  const [defaultMarkupPct, setDefaultMarkupPct] = useState(usageState.defaultMarkupPct);
  const [maxDiscountPct, setMaxDiscountPct] = useState(usageState.maxDiscountPct);
  const [fiscalRegime, setFiscalRegime] = useState<FiscalRegime>(usageState.fiscalRegime);
  const [preferredSupplier, setPreferredSupplier] = useState<PreferredSupplier>(
    usageState.preferredSupplier,
  );
  const [customSupplierName, setCustomSupplierName] = useState(usageState.customSupplierName);
  const [customSupplierUrlTemplate, setCustomSupplierUrlTemplate] = useState(
    usageState.customSupplierUrlTemplate,
  );
  const [simBaseEuro, setSimBaseEuro] = useState(1000);

  // Tab 3: Subscription, Activation Code & Stripe Link
  const [promoCode, setPromoCode] = useState('');
  const [promoStatus, setPromoStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [stripePaymentLink, setStripePaymentLink] = useState(usageState.stripePaymentLink || '');
  const [stripeSavedNotice, setStripeSavedNotice] = useState(false);

  const [savedNotice, setSavedNotice] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setUserType(usageState.userType ?? 'professionista');
    setCompanyName(usageState.companyName);
    setCompanyVat(usageState.companyVat);
    setCompanyAddress(usageState.companyAddress);
    setCompanyPhone(usageState.companyPhone);
    setCompanyIban(usageState.companyIban);
    setCompanyLogoDataUrl(usageState.companyLogoDataUrl);
    setCompanySignatureDataUrl(usageState.companySignatureDataUrl);
    setDefaultCategory(usageState.defaultCategory);
    setDefaultHourlyRate(usageState.defaultHourlyRate);
    setEmergencyHourlyRate(usageState.emergencyHourlyRate);
    setDefaultMarkupPct(usageState.defaultMarkupPct);
    setMaxDiscountPct(usageState.maxDiscountPct);
    setFiscalRegime(usageState.fiscalRegime);
    setPreferredSupplier(usageState.preferredSupplier);
    setCustomSupplierName(usageState.customSupplierName);
    setCustomSupplierUrlTemplate(usageState.customSupplierUrlTemplate);
    setStripePaymentLink(usageState.stripePaymentLink || '');
  }, [usageState]);

  const discountPreview = useMemo(
    () => calculateDiscountPreview(simBaseEuro, maxDiscountPct),
    [simBaseEuro, maxDiscountPct],
  );

  const legalNotice = useMemo(
    () => getFiscalRegimeLegalNotice(getDefaultVatForRegime(fiscalRegime), fiscalRegime),
    [fiscalRegime],
  );

  const handleLogoUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setLogoError(null);
    try {
      const dataUrl = await resizeLogoFile(fileList[0]);
      setCompanyLogoDataUrl(dataUrl);
      onSaveSettings({ companyLogoDataUrl: dataUrl });
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Errore caricamento logo.');
    }
  };

  const handleSaveAll = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      userType,
      companyName: companyName.trim() || (userType === 'privato' ? 'Casa Privata' : 'Impresa Artigiana'),
      companyVat: companyVat.trim(),
      companyAddress: companyAddress.trim(),
      companyPhone: companyPhone.trim(),
      companyIban: companyIban.trim().toUpperCase(),
      companyLogoDataUrl,
      companySignatureDataUrl,
      defaultCategory,
      defaultHourlyRate: Math.max(10, Number(defaultHourlyRate) || 45),
      emergencyHourlyRate: Math.max(10, Number(emergencyHourlyRate) || 65),
      defaultMarkupPct: Math.max(0, Number(defaultMarkupPct) || 0),
      maxDiscountPct: Math.min(50, Math.max(0, Number(maxDiscountPct) || 0)),
      fiscalRegime,
      preferredSupplier,
      customSupplierName: customSupplierName.trim(),
      customSupplierUrlTemplate: customSupplierUrlTemplate.trim(),
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2600);
  };

  const handleRedeemCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (validateProActivationCode(promoCode)) {
      onActivatePro();
      setPromoStatus({
        ok: true,
        msg: 'Codice valido! Piano EDILIX PRO attivato senza limiti su questo dispositivo.',
      });
      setPromoCode('');
    } else {
      setPromoStatus({
        ok: false,
        msg: 'Codice non riconosciuto. Verifica i caratteri (es. EDILIXPRO2026) o attiva l’abbonamento mensile.',
      });
    }
  };

  const proScanLeft = getProScanTrialsRemaining(usageState.proScanTrialsUsed, usageState.isPro);
  const quotesLeft = Math.max(0, FREE_QUOTE_LIMIT - usageState.freeQuotesGenerated);

  return (
    <div className="max-w-4xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-zinc-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-100 md:text-3xl">
            Dati Azienda &amp; Centro di Controllo
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Configura brand aziendale per i PDF A4, listini, regime fiscale, fornitori e piano PRO.
          </p>
        </div>

        <button
          type="button"
          onClick={onReopenOnboarding}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-amber-500/50 bg-[#18181b] px-4 py-2 text-xs font-semibold text-amber-400 transition-colors hover:bg-amber-500/10 whitespace-nowrap shrink-0"
        >
          <Compass className="h-4 w-4" aria-hidden="true" />
          Riapri Configurazione Guidata
        </button>
      </div>

      {/* 3-Tab Navigation */}
      <div
        role="tablist"
        aria-label="Sezioni impostazioni azienda"
        className="grid gap-2 sm:grid-cols-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'profilo'}
          onClick={() => setActiveTab('profilo')}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'profilo'
              ? 'border-amber-500 bg-amber-500 text-zinc-950'
              : 'border-zinc-800 bg-[#18181b] text-zinc-300 hover:border-zinc-700'
          }`}
        >
          <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          Profilo &amp; Brand Aziendale
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'listini'}
          onClick={() => setActiveTab('listini')}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'listini'
              ? 'border-amber-500 bg-amber-500 text-zinc-950'
              : 'border-zinc-800 bg-[#18181b] text-zinc-300 hover:border-zinc-700'
          }`}
        >
          <Receipt className="h-4 w-4 shrink-0" aria-hidden="true" />
          Listini, Fornitori &amp; Fisco
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'abbonamento'}
          onClick={() => setActiveTab('abbonamento')}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'abbonamento'
              ? 'border-amber-500 bg-amber-500 text-zinc-950'
              : 'border-zinc-800 bg-[#18181b] text-zinc-300 hover:border-zinc-700'
          }`}
        >
          <Crown className="h-4 w-4 shrink-0" aria-hidden="true" />
          Abbonamento &amp; Gestione Piano
        </button>
      </div>

      {/* TAB 1: Profilo & Brand Aziendale */}
      {activeTab === 'profilo' && (
        <form
          onSubmit={handleSaveAll}
          className="space-y-6 rounded-xl border border-zinc-800 bg-[#18181b] p-5 md:p-6"
        >
          {/* Profile Mode Switcher: Privato vs Professionista */}
          <div className="space-y-2.5 border-b border-zinc-800 pb-5">
            <span className="block text-xs font-semibold text-zinc-200">
              Profilo Account (Privato / Professionista)
            </span>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                data-testid="settings-profile-privato"
                onClick={() => {
                  setUserType('privato');
                  onSaveSettings({ userType: 'privato' });
                }}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  userType === 'privato'
                    ? 'border-emerald-500 bg-emerald-950/30 text-emerald-100'
                    : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <Home className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <div>
                  <span className="block text-xs font-bold text-zinc-100">Privato (Casa / Ristrutturazione)</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-zinc-400">
                    Scansione singola €19 una tantum, zero P.IVA richiesta.
                  </span>
                </div>
              </button>

              <button
                type="button"
                data-testid="settings-profile-professionista"
                onClick={() => {
                  setUserType('professionista');
                  onSaveSettings({ userType: 'professionista' });
                }}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  userType === 'professionista'
                    ? 'border-amber-500 bg-amber-500/10 text-amber-100'
                    : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <Briefcase className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <div>
                  <span className="block text-xs font-bold text-zinc-100">Professionista / Artigiano</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-zinc-400">
                    Listini, ricarico %, link magazzini, logo PDF e PRO €39/m.
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* Logo upload */}
          <div className="flex flex-col gap-4 border-b border-zinc-800 pb-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-700 bg-[#09090b]">
                {companyLogoDataUrl ? (
                  <img
                    src={companyLogoDataUrl}
                    alt="Logo aziendale personalizzato"
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <Building2 className="h-7 w-7 text-zinc-500" aria-hidden="true" />
                )}
              </div>
              <div>
                <h2 className="font-display text-sm font-semibold text-zinc-100">
                  Logo Personalizzato (Intestazione PDF)
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Appare in alto a sinistra su tutti i preventivi PDF esportati.
                </p>
                {logoError && <p className="mt-1 text-xs text-red-400">{logoError}</p>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => void handleLogoUpload(e.target.files)}
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-amber-500/60 bg-[#09090b] px-3.5 py-2 text-xs font-semibold text-amber-400 hover:bg-amber-500/10"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Carica Logo
              </button>
              {companyLogoDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setCompanyLogoDataUrl(undefined);
                    onSaveSettings({ companyLogoDataUrl: undefined });
                  }}
                  aria-label="Rimuovi logo aziendale"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-400 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Rimuovi
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="company-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Ragione Sociale o Nome Artigiano
              </label>
              <input
                id="company-name"
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Es. Termoidraulica Bianchi Srl"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="company-vat" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Partita IVA / Codice Fiscale
              </label>
              <input
                id="company-vat"
                type="text"
                value={companyVat}
                onChange={(e) => setCompanyVat(e.target.value)}
                placeholder="Es. P.IVA IT09876543210"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="company-address" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Indirizzo Sede Legale / Operativa
              </label>
              <input
                id="company-address"
                type="text"
                value={companyAddress}
                onChange={(e) => setCompanyAddress(e.target.value)}
                placeholder="Es. Via Manzoni 24, 20121 Milano"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="company-phone" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Telefono / WhatsApp Aziendale
              </label>
              <input
                id="company-phone"
                type="tel"
                value={companyPhone}
                onChange={(e) => setCompanyPhone(e.target.value)}
                placeholder="Es. +39 333 1234567"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="company-iban" className="block text-xs font-medium text-zinc-300 mb-1.5">
                IBAN per Bonifici (stampato in calce ai preventivi PDF)
              </label>
              <input
                id="company-iban"
                type="text"
                value={companyIban}
                onChange={(e) => setCompanyIban(e.target.value.toUpperCase())}
                placeholder="Es. IT60X0542811101000000123456"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-zinc-100 uppercase focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-zinc-800 pt-5">
            <SignaturePad
              value={companySignatureDataUrl}
              signerName={companyName}
              hideSignerName
              title="Firma Predefinita dell'Artigiano (Timbro / Esecutore)"
              subtitle="Verrà inserita automaticamente nello spazio 'Timbro / Firma Esecutore' dei PDF generati."
              onSignerNameChange={() => {}}
              onChange={(dataUrl) => setCompanySignatureDataUrl(dataUrl)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-amber-400"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              Salva Profilo &amp; Brand
            </button>
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                <Check className="h-4 w-4" aria-hidden="true" />
                Impostazioni salvate
              </span>
            )}
          </div>
        </form>
      )}

      {/* TAB 2: Listini, Fornitori & Regole Fiscali */}
      {activeTab === 'listini' && (
        <form
          onSubmit={handleSaveAll}
          className="space-y-6 rounded-xl border border-zinc-800 bg-[#18181b] p-5 md:p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="default-category" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Mestiere Principale
              </label>
              <select
                id="default-category"
                value={defaultCategory}
                onChange={(e) => setDefaultCategory(e.target.value as TradeCategory)}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="preferred-supplier" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Negozio / Fornitore Preferito
              </label>
              <select
                id="preferred-supplier"
                value={preferredSupplier}
                onChange={(e) => setPreferredSupplier(e.target.value as PreferredSupplier)}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                {SUPPLIERS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.domain})
                  </option>
                ))}
                <option value="Personalizzato">Negozio Personalizzato (URL Custom)</option>
              </select>
            </div>
          </div>

          {preferredSupplier === 'Personalizzato' && (
            <div className="grid gap-4 rounded-xl border border-amber-500/40 bg-[#09090b] p-4 sm:grid-cols-2">
              <div>
                <label htmlFor="custom-supplier-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Nome Fornitore / Grossista
                </label>
                <input
                  id="custom-supplier-name"
                  type="text"
                  value={customSupplierName}
                  onChange={(e) => setCustomSupplierName(e.target.value)}
                  placeholder="Es. Cambielli / Sacchi Elettroforniture"
                  className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="custom-supplier-url" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  URL Ricerca Negozio (usa {'{query}'})
                </label>
                <input
                  id="custom-supplier-url"
                  type="url"
                  value={customSupplierUrlTemplate}
                  onChange={(e) => setCustomSupplierUrlTemplate(e.target.value)}
                  placeholder="https://www.tuofornitore.it/ricerca?q={query}"
                  className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Rates + Markup + Discount */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="default-rate" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Tariffa Standard (€/ora)
              </label>
              <input
                id="default-rate"
                type="number"
                min={10}
                max={500}
                value={defaultHourlyRate}
                onChange={(e) => setDefaultHourlyRate(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="emergency-rate" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Tariffa Urgenza/Festivi (€/ora)
              </label>
              <input
                id="emergency-rate"
                type="number"
                min={10}
                max={500}
                value={emergencyHourlyRate}
                onChange={(e) => setEmergencyHourlyRate(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-amber-400 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="default-markup" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Margine Materiali (%)
              </label>
              <input
                id="default-markup"
                type="number"
                min={0}
                max={200}
                value={defaultMarkupPct}
                onChange={(e) => setDefaultMarkupPct(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-zinc-100 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="max-discount" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Sconto Max Cliente (%)
              </label>
              <input
                id="max-discount"
                type="number"
                min={0}
                max={50}
                value={maxDiscountPct}
                onChange={(e) => setMaxDiscountPct(Math.min(50, Math.max(0, Number(e.target.value) || 0)))}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-emerald-400 tabular-nums focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Live Euro Discount Simulator */}
          <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-500">
                Simulatore Sconto Live in Euro
              </p>
              <div className="flex items-center gap-2">
                <label htmlFor="settings-sim-base" className="text-xs text-zinc-400">
                  Preventivo di test:
                </label>
                <select
                  id="settings-sim-base"
                  value={simBaseEuro}
                  onChange={(e) => setSimBaseEuro(Number(e.target.value))}
                  className="rounded-md border border-zinc-800 bg-[#18181b] px-2.5 py-1 font-mono text-xs text-zinc-100"
                >
                  <option value={500}>500 €</option>
                  <option value={1000}>1.000 €</option>
                  <option value={2500}>2.500 €</option>
                  <option value={5000}>5.000 €</option>
                </select>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-zinc-300">
              Con sconto massimo <strong className="font-mono text-amber-400">{maxDiscountPct}%</strong> su{' '}
              <strong className="font-mono text-zinc-100">{formatEuro(simBaseEuro)}</strong> puoi scontare fino a{' '}
              <strong className="font-mono text-emerald-400">{formatEuro(discountPreview.discountEuro)}</strong>{' '}
              (netto minimo cliente <strong className="font-mono text-zinc-100">{formatEuro(discountPreview.netAfterDiscount)}</strong>).
            </p>
          </div>

          {/* Fiscal Regime */}
          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-zinc-300">
              Regime Fiscale Predefinito (applicato ai nuovi preventivi e PDF)
            </span>
            <div className="grid gap-3 sm:grid-cols-3">
              {FISCAL_OPTIONS.map((opt) => {
                const selected = fiscalRegime === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFiscalRegime(opt.id)}
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-amber-500 bg-amber-500/10'
                        : 'border-zinc-800 bg-[#09090b] hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-zinc-100">{opt.title}</span>
                      <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-400">
                        {opt.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-snug text-zinc-400">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
            {legalNotice && (
              <p
                data-testid="fiscal-legal-notice-preview"
                className="rounded-lg border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-xs text-zinc-300"
              >
                <strong className="text-amber-400">Dicitura automatica in fattura/PDF:</strong> {legalNotice}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-amber-400"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              Salva Listini &amp; Fisco
            </button>
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                <Check className="h-4 w-4" aria-hidden="true" />
                Impostazioni salvate
              </span>
            )}
          </div>
        </form>
      )}

      {/* TAB 3: Abbonamento & Gestione Piano */}
      {activeTab === 'abbonamento' && (
        <div className="space-y-5 rounded-xl border border-zinc-800 bg-[#18181b] p-5 md:p-6">
          <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-[#09090b] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Crown
                  className={`h-5 w-5 ${usageState.isPro ? 'text-amber-400' : 'text-zinc-500'}`}
                  aria-hidden="true"
                />
                <span
                  data-testid="subscription-status-label"
                  className="font-display text-lg font-bold text-zinc-100"
                >
                  {usageState.isPro ? 'EDILIX PRO ATTIVO' : 'Piano Gratuito'}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {usageState.isPro
                  ? 'Accesso illimitato a PRO SCAN LIVE AR, Preventivi AI, Dottore dei Guasti ed esportazione PDF A4.'
                  : `Prove rimaste: ${quotesLeft}/${FREE_QUOTE_LIMIT} preventivi AI · ${
                      Number.isFinite(proScanLeft) ? `${proScanLeft}/${PRO_SCAN_FREE_TRIALS}` : 'Illimitate'
                    } PRO SCAN LIVE.`}
              </p>
            </div>

            {!usageState.isPro && (
              <button
                type="button"
                onClick={onOpenPaywall}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition-all duration-150 hover:bg-amber-400 active:scale-[0.98]"
              >
                <span>Passa a PRO · €{PRO_PRICE_EUR_MONTH}/mese</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {!usageState.isPro ? (
            <form onSubmit={handleRedeemCode} className="space-y-3 rounded-xl border border-zinc-800 bg-[#09090b] p-5">
              <label htmlFor="pro-activation-code" className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <KeyRound className="h-4 w-4 text-amber-500" aria-hidden="true" />
                Hai un Codice Attivazione PRO?
              </label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="pro-activation-code"
                  type="text"
                  value={promoCode}
                  onChange={(e) => {
                    setPromoCode(e.target.value);
                    setPromoStatus(null);
                  }}
                  placeholder="Inserisci codice (es. EDILIXPRO2026)"
                  className="min-h-[44px] flex-1 rounded-lg border border-zinc-800 bg-[#18181b] px-3.5 py-2 font-mono text-sm uppercase text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-amber-500/60 bg-amber-500/15 px-5 py-2 text-xs font-bold text-amber-400 hover:bg-amber-500/25 whitespace-nowrap"
                >
                  Attiva Codice Pro
                </button>
              </div>
              {promoStatus && (
                <p
                  data-testid="promo-code-feedback"
                  className={`text-xs font-medium ${promoStatus.ok ? 'text-emerald-400' : 'text-red-400'}`}
                >
                  {promoStatus.msg}
                </p>
              )}
            </form>
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/20 px-4 py-3 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Licenza EDILIX PRO attiva su questo browser: tutte le funzioni avanzate sono sbloccate.
            </div>
          )}

          {/* Stripe Payment Link Predisposition */}
          <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-[#09090b] p-5">
            <label
              htmlFor="stripe-payment-link"
              className="flex items-center gap-2 text-xs font-semibold text-zinc-200"
            >
              <CreditCard className="h-4 w-4 text-amber-500" aria-hidden="true" />
              Integrazione Stripe Payment Link (Abbonamenti PRO €{PRO_PRICE_EUR_MONTH}/mese)
            </label>
            <p className="text-[11px] text-zinc-400">
              Inserisci l&apos;URL del tuo Stripe Payment Link per abilitare il checkout diretto dalla finestra Paywall.
            </p>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                id="stripe-payment-link"
                type="url"
                value={stripePaymentLink}
                onChange={(e) => {
                  setStripePaymentLink(e.target.value);
                  setStripeSavedNotice(false);
                }}
                placeholder="https://buy.stripe.com/..."
                className="min-h-[44px] flex-1 rounded-lg border border-zinc-800 bg-[#18181b] px-3.5 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  onSaveSettings({ stripePaymentLink: stripePaymentLink.trim() });
                  setStripeSavedNotice(true);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-[#18181b] px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-amber-500 hover:text-amber-400 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                Salva Link Stripe
              </button>
            </div>
            {stripeSavedNotice && (
              <p className="text-xs font-medium text-emerald-400">
                Link Stripe salvato e collegato al Paywall PRO.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
