import { useMemo, useState } from 'react';
import { FilePlus2, FolderArchive, Menu, Radio, Settings } from 'lucide-react';
import type {
  AnalyzeRequestPayload,
  AnalyzeResponsePayload,
  AppUsageState,
  MaterialItem,
  QuoteRecord,
  ScanInterventionId,
  TradeCategory,
} from './types';
import {
  calculateHoursSaved,
  canStartProScan,
  canStartScanForProfile,
  generateQuoteNumber,
  getDefaultVatForRegime,
  shouldTriggerPaywall,
} from './utils/quoteMath';
import {
  loadQuotes,
  loadUsageState,
  removeQuote,
  saveUsageState,
  upsertQuote,
} from './utils/storage';
import type { PreparedPhoto } from './utils/imagePrep';
import { stripDataUrlPrefix } from './utils/geminiPayload';
import { analyzeWithGemini } from './utils/geminiClient';
import { Sidebar, type ActiveTab } from './components/Sidebar';
import { NewAnalysisView } from './components/NewAnalysisView';
import { QuoteResultView } from './components/QuoteResultView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { PaywallModal, type PaywallReason } from './components/PaywallModal';
import { SplashScreen } from './components/SplashScreen';
import { OnboardingWizard } from './components/OnboardingWizard';
import { ProScanLiveModal } from './components/ProScanLiveModal';
import { ForgeLogo } from './components/ForgeLogo';
import { WorkflowProgressBar } from './components/WorkflowProgressBar';

function hasAutostartFlag(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

export default function App() {
  const autostart = useMemo(() => hasAutostartFlag(), []);
  const [quotes, setQuotes] = useState<QuoteRecord[]>(() => loadQuotes());
  const [usageState, setUsageState] = useState<AppUsageState>(() => loadUsageState());
  const [showSplash, setShowSplash] = useState<boolean>(() => !autostart);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => !autostart && !loadUsageState().onboardingCompleted,
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('nuovo');
  const [activeQuoteId, setActiveQuoteId] = useState<string | null>(() => {
    const initial = loadQuotes();
    return initial.length > 0 ? initial[0].id : null;
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [paywallReason, setPaywallReason] = useState<PaywallReason | null>(null);
  const [isProScanOpen, setIsProScanOpen] = useState(false);
  const [proScanConfig, setProScanConfig] = useState<{
    categoria: TradeCategory;
    markupPct: number;
    hourlyRate: number;
  }>({
    categoria: usageState.defaultCategory,
    markupPct: usageState.defaultMarkupPct,
    hourlyRate: usageState.defaultHourlyRate,
  });

  const activeQuote = useMemo(
    () => quotes.find((q) => q.id === activeQuoteId) ?? null,
    [quotes, activeQuoteId],
  );

  const hoursSaved = useMemo(() => calculateHoursSaved(quotes), [quotes]);

  const handleUpdateQuote = (updated: QuoteRecord) => {
    const next = upsertQuote(updated);
    setQuotes(next);
  };

  const handlePdfExported = () => {
    const next: AppUsageState = {
      ...usageState,
      pdfsExportedCount: (usageState.pdfsExportedCount ?? 0) + 1,
    };
    setUsageState(next);
    saveUsageState(next);
  };

  const handleOpenProScan = (
    categoria = usageState.defaultCategory,
    markupPct = usageState.defaultMarkupPct,
    hourlyRate = usageState.defaultHourlyRate,
  ) => {
    const isAllowed = canStartScanForProfile({
      scan360Used: usageState.scan360Used ?? 0,
      isPro: usageState.isPro,
      userType: usageState.userType,
      privateSingleScanCredits: usageState.privateSingleScanCredits ?? 0,
    });
    if (!isAllowed) {
      setPaywallReason('scan_360');
      return;
    }
    if (!canStartProScan(usageState.proScanTrialsUsed, usageState.isPro)) {
      setPaywallReason('pro_scan');
      return;
    }
    setProScanConfig({ categoria, markupPct, hourlyRate });
    setIsProScanOpen(true);
  };

  const handleCompleteProScan = async (result: {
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
  }) => {
    setAnalysisError(null);
    const nowIso = new Date().toISOString();
    const newId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const framesToSend = result.capturedFrames.slice(0, 12);
    const arNote = result.arTags.length > 0 ? `Tag AR selezionati: ${result.arTags.join(', ')}.` : '';
    const liveReceiptNote =
      result.materiali.length > 0
        ? `Rilevazione live preliminare: ${result.materiali
            .map((m) => `${m.nome} (${m.quantita} ${m.unita})`)
            .join('; ')}.`
        : '';

    const fullPromptDescription = [
      result.transcriptSummary || 'Sopralluogo live con acquisizione visiva reale da fotocamera.',
      arNote,
      liveReceiptNote,
    ]
      .filter(Boolean)
      .join('\n');

    if (framesToSend.length === 0 && result.transcriptSummary.trim().length === 0 && result.materiali.length === 0) {
      const msg = 'Nessun fotogramma reale o comando vocale acquisito. Inquadra l’elemento o scatta una foto prima di generare il preventivo.';
      setAnalysisError(msg);
      throw new Error(msg);
    }

    setIsAnalyzing(true);
    let aiResult: AnalyzeResponsePayload;
    try {
      const requestBody: AnalyzeRequestPayload = {
        mode: 'preventivo',
        categoria: result.categoria,
        descrizione: fullPromptDescription,
        ricaricoPercentuale: proScanConfig.markupPct,
        tariffaOraria: proScanConfig.hourlyRate,
        fornitorePreferito: usageState.preferredSupplier,
        tipoIntervento: result.tipoIntervento,
        includeFloorPlan: true,
        isScan360: Boolean(result.isScan360),
        userType: usageState.userType ?? 'professionista',
        rooms: result.rooms,
        images: framesToSend.map((frame) => {
          const cleaned = stripDataUrlPrefix(frame.base64 || frame.dataUrl, 'image/jpeg');
          return {
            mimeType: cleaned.mimeType,
            dataBase64: cleaned.base64,
            angleDeg: frame.angleDeg,
            compassLabel: frame.compassLabel,
            roomName: frame.roomName,
          };
        }),
      };
      aiResult = await analyzeWithGemini(requestBody);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Errore di connessione alle API Gemini.';
      setAnalysisError(msg);
      throw new Error(msg);
    } finally {
      setIsAnalyzing(false);
    }

    const finalCategoria: TradeCategory = aiResult.categoria || result.categoria;
    const finalTitolo = aiResult.titolo || result.titolo;
    const finalMateriali: MaterialItem[] = Array.isArray(aiResult.materiali)
      ? aiResult.materiali.map((m, idx) => ({
          id: `mat-${Date.now()}-${idx}`,
          nome: m.nome,
          quantita: Number(m.quantita) || 1,
          unita: m.unita || 'pz',
          prezzoUnitario: Number(m.prezzoUnitario) || 0,
        }))
      : [];
    const finalOre =
      Number(aiResult.oreManodopera) > 0
        ? Number(aiResult.oreManodopera)
        : result.oreManodopera;
    const finalNotes = aiResult.noteTecniche
      ? `${aiResult.noteTecniche}\n\nAcquisizione PRO SCAN LIVE (${framesToSend.length} fotogrammi reali analizzati con Gemini).`
      : fullPromptDescription;

    setIsProScanOpen(false);

    const createdQuote: QuoteRecord = {
      id: newId,
      numeroPreventivo: generateQuoteNumber(quotes.length),
      mode: 'pro_scan',
      status: 'in_attesa',
      categoria: finalCategoria,
      titolo: finalTitolo,
      clienteNome: '',
      clienteIndirizzo: '',
      descrizioneOriginale: result.transcriptSummary,
      fotoUrls: framesToSend.map((f) => f.dataUrl),
      materiali: finalMateriali,
      oreManodopera: finalOre,
      tariffaOraria: proScanConfig.hourlyRate,
      ricaricoPercentuale: proScanConfig.markupPct,
      scontoPercentuale: 0,
      aliquotaIva: getDefaultVatForRegime(usageState.fiscalRegime),
      fornitorePreferito: usageState.preferredSupplier,
      noteTecniche: finalNotes,
      tipoIntervento: result.tipoIntervento,
      planimetria: aiResult.planimetria,
      creatoIl: nowIso,
      aggiornatoIl: nowIso,
    };

    const nextQuotes = upsertQuote(createdQuote);
    setQuotes(nextQuotes);
    setActiveQuoteId(createdQuote.id);

    const currentCredits = usageState.privateSingleScanCredits ?? 0;
    const consumePrivateCredit =
      usageState.userType === 'privato' && !usageState.isPro && currentCredits > 0;
    const nextUsage: AppUsageState = {
      ...usageState,
      proScanTrialsUsed: usageState.isPro
        ? usageState.proScanTrialsUsed
        : usageState.proScanTrialsUsed + 1,
      scan360Used: usageState.isPro
        ? (usageState.scan360Used ?? 0)
        : (usageState.scan360Used ?? 0) + 1,
      privateSingleScanCredits: consumePrivateCredit ? currentCredits - 1 : currentCredits,
    };
    setUsageState(nextUsage);
    saveUsageState(nextUsage);
    setActiveTab('risultato');
  };

  const handleSubmitAnalysis = async (payload: {
    mode: 'preventivo' | 'diagnostica';
    categoria: TradeCategory;
    clienteNome: string;
    clienteIndirizzo: string;
    descrizione: string;
    ricaricoPercentuale: number;
    tariffaOraria: number;
    photos: PreparedPhoto[];
  }) => {
    setAnalysisError(null);

    if (shouldTriggerPaywall(usageState.freeQuotesGenerated, usageState.isPro)) {
      setPaywallReason('quotes');
      return;
    }

    setIsAnalyzing(true);
    try {
      const requestBody: AnalyzeRequestPayload = {
        mode: payload.mode,
        categoria: payload.categoria,
        descrizione: payload.descrizione,
        ricaricoPercentuale: payload.ricaricoPercentuale,
        tariffaOraria: payload.tariffaOraria,
        fornitorePreferito: usageState.preferredSupplier,
        clienteNome: payload.clienteNome,
        clienteIndirizzo: payload.clienteIndirizzo,
        images: payload.photos.map((p) => {
          const cleaned = stripDataUrlPrefix(p.dataBase64 || p.previewUrl, p.mimeType);
          return {
            mimeType: cleaned.mimeType,
            dataBase64: cleaned.base64,
          };
        }),
      };

      const aiResult = await analyzeWithGemini(requestBody);
      const nowIso = new Date().toISOString();
      const newId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const createdQuote: QuoteRecord = {
        id: newId,
        numeroPreventivo: generateQuoteNumber(quotes.length),
        mode: payload.mode,
        status: 'in_attesa',
        categoria: aiResult.categoria || payload.categoria,
        titolo: aiResult.titolo || 'Intervento Tecnico',
        clienteNome: payload.clienteNome,
        clienteIndirizzo: payload.clienteIndirizzo,
        descrizioneOriginale: payload.descrizione,
        fotoUrls: payload.photos.map((p) => p.previewUrl),
        materiali: (aiResult.materiali ?? []).map((m, idx) => ({
          id: `mat-${Date.now()}-${idx}`,
          nome: m.nome,
          quantita: Number(m.quantita) || 1,
          unita: m.unita || 'pz',
          prezzoUnitario: Number(m.prezzoUnitario) || 0,
        })),
        oreManodopera: Number(aiResult.oreManodopera) || 1,
        tariffaOraria: payload.tariffaOraria || Number(aiResult.tariffaOrariaSuggerita) || 45,
        ricaricoPercentuale: payload.ricaricoPercentuale,
        scontoPercentuale: 0,
        aliquotaIva: getDefaultVatForRegime(usageState.fiscalRegime),
        fornitorePreferito: usageState.preferredSupplier,
        noteTecniche: aiResult.noteTecniche || '',
        diagnosi: payload.mode === 'diagnostica' ? aiResult.diagnosi : undefined,
        creatoIl: nowIso,
        aggiornatoIl: nowIso,
      };

      const nextQuotes = upsertQuote(createdQuote);
      setQuotes(nextQuotes);
      setActiveQuoteId(createdQuote.id);

      const nextUsage: AppUsageState = {
        ...usageState,
        freeQuotesGenerated: usageState.freeQuotesGenerated + 1,
      };
      setUsageState(nextUsage);
      saveUsageState(nextUsage);

      setActiveTab('risultato');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Errore imprevisto durante l’analisi. Riprova tra qualche istante.';
      setAnalysisError(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleOpenQuote = (quoteId: string) => {
    setActiveQuoteId(quoteId);
    setActiveTab('risultato');
  };

  const handleDuplicateQuote = (quoteId: string) => {
    const source = quotes.find((q) => q.id === quoteId);
    if (!source) return;
    const nowIso = new Date().toISOString();
    const copy: QuoteRecord = {
      ...source,
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      numeroPreventivo: generateQuoteNumber(quotes.length),
      titolo: `${source.titolo} (Copia)`,
      status: 'in_attesa',
      firmaDataUrl: undefined,
      firmatoIl: undefined,
      creatoIl: nowIso,
      aggiornatoIl: nowIso,
    };
    const next = upsertQuote(copy);
    setQuotes(next);
    setActiveQuoteId(copy.id);
    setActiveTab('risultato');
  };

  const handleDeleteQuote = (quoteId: string) => {
    const next = removeQuote(quoteId);
    setQuotes(next);
    if (activeQuoteId === quoteId) {
      setActiveQuoteId(next.length > 0 ? next[0].id : null);
      if (activeTab === 'risultato') {
        setActiveTab(next.length > 0 ? 'storico' : 'nuovo');
      }
    }
  };

  const handleSaveSettings = (
    updates: Partial<AppUsageState>,
  ) => {
    const next: AppUsageState = {
      ...usageState,
      ...updates,
    };
    setUsageState(next);
    saveUsageState(next);
  };

  const handleActivatePro = () => {
    const next: AppUsageState = {
      ...usageState,
      isPro: true,
    };
    setUsageState(next);
    saveUsageState(next);
    setPaywallReason(null);
  };

  const handleBuyPrivateSingleScan = () => {
    const next: AppUsageState = {
      ...usageState,
      userType: 'privato',
      privateSingleScanCredits: (usageState.privateSingleScanCredits ?? 0) + 1,
    };
    setUsageState(next);
    saveUsageState(next);
    setPaywallReason(null);
  };

  const breadcrumbLabel =
    activeTab === 'nuovo'
      ? 'Nuovo Sopralluogo / PRO Scan'
      : activeTab === 'risultato'
        ? activeQuote
          ? `Preventivo ${activeQuote.numeroPreventivo}`
          : 'Preventivo'
        : activeTab === 'storico'
          ? 'Storico Preventivi'
          : 'Dati Azienda';

  return (
    <div className="flex min-h-screen bg-[#09090b] text-zinc-100">
      {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} />}

      <Sidebar
        activeTab={activeTab}
        hasActiveQuote={Boolean(activeQuote)}
        quotesCount={quotes.length}
        hoursSaved={hoursSaved}
        freeQuotesGenerated={usageState.freeQuotesGenerated}
        proScanTrialsUsed={usageState.proScanTrialsUsed}
        pdfsExportedCount={usageState.pdfsExportedCount ?? 0}
        isPro={usageState.isPro}
        userType={usageState.userType}
        privateSingleScanCredits={usageState.privateSingleScanCredits ?? 0}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onSelectTab={(tab) => setActiveTab(tab)}
        onOpenProScan={() => handleOpenProScan()}
        onOpenPaywall={() => setPaywallReason('upgrade')}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Apple Industrial Pro Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/10 bg-[#09090b]/80 px-4 py-3 backdrop-blur-xl md:gap-8 md:px-8 no-print">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Apri menu di navigazione"
              className="rounded-xl border border-white/10 bg-zinc-900/80 p-2 text-zinc-300 transition-all duration-150 hover:border-white/25 hover:text-zinc-100 active:scale-95 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 truncate text-sm text-zinc-400">
              <span className="lg:hidden">
                <ForgeLogo size="sm" />
              </span>
              <span className="hidden whitespace-nowrap font-semibold text-zinc-100 lg:inline">
                EDILIX
              </span>
              <span aria-hidden="true" className="hidden text-zinc-600 sm:inline">/</span>
              <span className="hidden truncate text-zinc-400 sm:inline">{breadcrumbLabel}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('nuovo')}
              className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition-all duration-150 hover:bg-amber-400 active:scale-[0.98]"
            >
              Nuovo Preventivo
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 pt-5 pb-24 md:px-8 md:py-7">
          {(activeTab === 'nuovo' || (activeTab === 'risultato' && activeQuote)) && (
            <WorkflowProgressBar
              currentStep={activeTab === 'risultato' ? 3 : 1}
              hasActiveQuote={Boolean(activeQuote)}
              onSelectStep={(step) => {
                if (step === 1) {
                  setActiveTab('nuovo');
                  setTimeout(() => {
                    document
                      .getElementById('sezione-1-setup')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 60);
                } else if (step === 2) {
                  setActiveTab('nuovo');
                  setTimeout(() => {
                    document
                      .getElementById('sezione-2-acquisizione')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 60);
                } else if (step === 3 && activeQuote) {
                  setActiveTab('risultato');
                }
              }}
            />
          )}

          {activeTab === 'nuovo' && (
            <NewAnalysisView
              defaultCategory={usageState.defaultCategory}
              defaultHourlyRate={usageState.defaultHourlyRate}
              emergencyHourlyRate={usageState.emergencyHourlyRate}
              defaultMarkupPct={usageState.defaultMarkupPct}
              maxDiscountPct={usageState.maxDiscountPct}
              preferredSupplier={usageState.preferredSupplier}
              customSupplierName={usageState.customSupplierName}
              proScanTrialsUsed={usageState.proScanTrialsUsed}
              isPro={usageState.isPro}
              isAnalyzing={isAnalyzing}
              errorMessage={analysisError}
              onChangePreferredSupplier={(supplier) =>
                handleSaveSettings({ preferredSupplier: supplier })
              }
              onChangeMaxDiscountPct={(discountPct) =>
                handleSaveSettings({ maxDiscountPct: discountPct })
              }
              onOpenProScan={handleOpenProScan}
              onSubmitAnalysis={handleSubmitAnalysis}
            />
          )}

          {activeTab === 'risultato' && activeQuote && (
            <QuoteResultView
              quote={activeQuote}
              companyName={usageState.companyName}
              companyVat={usageState.companyVat}
              companyAddress={usageState.companyAddress}
              companyPhone={usageState.companyPhone}
              companyIban={usageState.companyIban}
              companyLogoDataUrl={usageState.companyLogoDataUrl}
              companySignatureDataUrl={usageState.companySignatureDataUrl}
              fiscalRegime={usageState.fiscalRegime}
              preferredSupplier={usageState.preferredSupplier}
              customSupplierName={usageState.customSupplierName}
              customSupplierUrlTemplate={usageState.customSupplierUrlTemplate}
              maxDiscountPct={usageState.maxDiscountPct}
              onUpdateQuote={handleUpdateQuote}
              onBackToNew={() => setActiveTab('nuovo')}
              onPdfExported={handlePdfExported}
              isPro={usageState.isPro}
              onRequestUpgrade={(reason) => setPaywallReason(reason)}
            />
          )}

          {activeTab === 'storico' && (
            <HistoryView
              quotes={quotes}
              companyName={usageState.companyName}
              companyVat={usageState.companyVat}
              companyAddress={usageState.companyAddress}
              companyPhone={usageState.companyPhone}
              companyIban={usageState.companyIban}
              companyLogoDataUrl={usageState.companyLogoDataUrl}
              companySignatureDataUrl={usageState.companySignatureDataUrl}
              fiscalRegime={usageState.fiscalRegime}
              customSupplierName={usageState.customSupplierName}
              isPro={usageState.isPro}
              proScanTrialsUsed={usageState.proScanTrialsUsed}
              pdfsExportedCount={usageState.pdfsExportedCount ?? 0}
              onOpenQuote={handleOpenQuote}
              onUpdateQuote={handleUpdateQuote}
              onDuplicateQuote={handleDuplicateQuote}
              onDeleteQuote={handleDeleteQuote}
              onCreateNew={() => setActiveTab('nuovo')}
              onOpenPaywall={() => setPaywallReason('upgrade')}
              onPdfExported={handlePdfExported}
            />
          )}

          {activeTab === 'impostazioni' && (
            <SettingsView
              usageState={usageState}
              onSaveSettings={handleSaveSettings}
              onReopenOnboarding={() => setShowOnboarding(true)}
              onActivatePro={handleActivatePro}
              onOpenPaywall={() => setPaywallReason('upgrade')}
            />
          )}
        </main>
      </div>

      {/* Fixed Bottom Navigation Bar for iPhone / Mobile (< md) */}
      <nav
        aria-label="Barra rapida mobile"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-white/10 bg-[#09090b]/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden no-print"
      >
        <button
          type="button"
          onClick={() => setActiveTab('nuovo')}
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
            activeTab === 'nuovo' ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          <FilePlus2 className="h-4 w-4" aria-hidden="true" />
          <span>Nuovo</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenProScan()}
          className="flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold text-amber-400 transition-transform active:scale-95"
        >
          <Radio className="h-4 w-4" aria-hidden="true" />
          <span>PRO Scan</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('storico')}
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
            activeTab === 'storico' ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          <FolderArchive className="h-4 w-4" aria-hidden="true" />
          <span className="tabular-nums">Storico ({quotes.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('impostazioni')}
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
            activeTab === 'impostazioni' ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
          <span>{usageState.userType === 'privato' ? 'Profilo' : 'Ditta'}</span>
        </button>
      </nav>

      <OnboardingWizard
        isOpen={!showSplash && showOnboarding}
        initialState={usageState}
        canDismiss={usageState.onboardingCompleted}
        onClose={() => setShowOnboarding(false)}
        onComplete={(updates) => {
          handleSaveSettings(updates);
          setShowOnboarding(false);
        }}
      />

      <ProScanLiveModal
        isOpen={isProScanOpen}
        categoria={proScanConfig.categoria}
        preferredSupplier={usageState.preferredSupplier}
        hourlyRate={proScanConfig.hourlyRate}
        markupPct={proScanConfig.markupPct}
        onClose={() => setIsProScanOpen(false)}
        onCompleteCall={handleCompleteProScan}
      />

      <PaywallModal
        isOpen={paywallReason !== null}
        reason={paywallReason ?? 'upgrade'}
        freeQuotesGenerated={usageState.freeQuotesGenerated}
        userType={usageState.userType}
        stripePaymentLink={usageState.stripePaymentLink}
        onClose={() => setPaywallReason(null)}
        onActivatePro={handleActivatePro}
        onBuyPrivateSingleScan={handleBuyPrivateSingleScan}
      />
    </div>
  );
}
