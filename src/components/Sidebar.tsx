import { ArrowUpRight, Clock, FilePlus2, FolderArchive, HardHat, Radio, Settings, X } from 'lucide-react';
import type { UserProfileType } from '../types';
import {
  FREE_QUOTE_LIMIT,
  PRIVATE_SINGLE_SCAN_PRICE_EUR,
  PRO_PRICE_EUR_MONTH,
  PRO_SCAN_FREE_TRIALS,
  getProScanTrialsRemaining,
} from '../utils/quoteMath';
import { ForgeLogo } from './ForgeLogo';

export type ActiveTab = 'nuovo' | 'risultato' | 'storico' | 'impostazioni';

interface SidebarProps {
  activeTab: ActiveTab;
  hasActiveQuote: boolean;
  quotesCount: number;
  hoursSaved: number;
  freeQuotesGenerated: number;
  proScanTrialsUsed: number;
  pdfsExportedCount?: number;
  isPro: boolean;
  userType?: UserProfileType;
  privateSingleScanCredits?: number;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenProScan: () => void;
  onOpenPaywall: () => void;
}

export function Sidebar({
  activeTab,
  hasActiveQuote,
  quotesCount,
  hoursSaved,
  freeQuotesGenerated,
  proScanTrialsUsed,
  pdfsExportedCount = 0,
  isPro,
  userType = 'professionista',
  privateSingleScanCredits = 0,
  isOpenMobile,
  onCloseMobile,
  onSelectTab,
  onOpenProScan,
  onOpenPaywall,
}: SidebarProps) {
  const isPrivate = userType === 'privato';
  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof FilePlus2 }> = [
    { id: 'nuovo', label: isPrivate ? 'Nuovo Rilievo' : 'Nuovo Lavoro', icon: FilePlus2 },
    ...(hasActiveQuote
      ? [{ id: 'risultato' as ActiveTab, label: isPrivate ? 'Stima & Piantina' : 'Preventivo Attivo', icon: HardHat }]
      : []),
    { id: 'storico', label: `Storico (${quotesCount})`, icon: FolderArchive },
    { id: 'impostazioni', label: isPrivate ? 'Casa Privata' : 'Dati Azienda', icon: Settings },
  ];

  const remainingFree = Math.max(0, FREE_QUOTE_LIMIT - freeQuotesGenerated);
  const proScanRemaining = getProScanTrialsRemaining(proScanTrialsUsed, isPro);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-white/10 bg-[#0d0d10]/95 p-4 backdrop-blur-xl">
      <div>
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
          <ForgeLogo size="sm" />
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Chiudi menu laterale"
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100 lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Navigazione principale" className="mt-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 whitespace-nowrap active:scale-[0.98] ${
                  isActive
                    ? 'bg-white/10 text-zinc-50 ring-1 ring-white/10'
                    : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-zinc-500'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenProScan();
            }}
            className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-left text-xs font-semibold text-amber-300 transition-all duration-150 hover:border-amber-500/60 hover:bg-amber-500/15 active:scale-[0.98]"
          >
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              <Radio className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              PRO SCAN LIVE
            </span>
            <span className="font-mono text-[11px] text-amber-200/80 tabular-nums">
              {isPro ? 'PRO' : `${proScanRemaining}/${PRO_SCAN_FREE_TRIALS}`}
            </span>
          </button>
        </nav>

        <div className="mt-6 border-t border-white/10 pt-4">
          <p className="text-xs font-medium text-zinc-500">Efficienza sul campo</p>
          <div className="mt-2.5 rounded-xl border border-white/10 bg-zinc-950/60 p-3.5">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Clock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Ore risparmiate</span>
            </div>
            <p
              data-testid="hours-saved-counter"
              className="mt-1.5 font-mono text-2xl font-semibold text-zinc-50 tabular-nums"
            >
              {hoursSaved.toFixed(1)} h
            </p>
            <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
              {quotesCount} {quotesCount === 1 ? 'pratica salvata' : 'pratiche salvate'}
            </p>
          </div>
        </div>
      </div>

      <div className="border-t border-white/10 pt-4">
        {isPro ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5">
            <p className="text-xs font-semibold text-emerald-300">EDILIX PRO attivo</p>
            <p className="mt-1 text-xs text-zinc-400 tabular-nums">
              PRO SCAN LIVE e PDF A4 illimitati · {pdfsExportedCount} esportati
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-zinc-950/60 p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-zinc-300">Piano Free</span>
              <span data-testid="free-quota-counter" className="font-mono text-zinc-400 tabular-nums">
                {Math.min(freeQuotesGenerated, FREE_QUOTE_LIMIT)}/{FREE_QUOTE_LIMIT}
              </span>
            </div>
            <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-amber-500 transition-all duration-300"
                style={{
                  width: `${Math.min(100, (freeQuotesGenerated / FREE_QUOTE_LIMIT) * 100)}%`,
                }}
              />
            </div>
            <p className="mt-2 text-xs text-zinc-500 tabular-nums">
              {isPrivate && privateSingleScanCredits > 0
                ? `${privateSingleScanCredits} ${privateSingleScanCredits === 1 ? 'scansione completa pronta' : 'scansioni complete pronte'}`
                : remainingFree > 0
                  ? `${remainingFree} ${remainingFree === 1 ? 'analisi rimasta' : 'analisi rimaste'} · ${pdfsExportedCount} PDF A4`
                  : 'Limite gratuito raggiunto.'}
            </p>
            <button
              type="button"
              onClick={onOpenPaywall}
              className={`mt-3 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-zinc-950 transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
                isPrivate ? 'bg-emerald-500 hover:bg-emerald-400' : 'bg-amber-500 hover:bg-amber-400'
              }`}
            >
              <span>
                {isPrivate
                  ? `Scansione + PDF · €${PRIVATE_SINGLE_SCAN_PRICE_EUR}`
                  : `Passa a PRO · €${PRO_PRICE_EUR_MONTH}/m`}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-64 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-y-auto no-print">
        {sidebarContent}
      </aside>
      {isOpenMobile && (
        <div className="fixed inset-0 z-40 flex lg:hidden no-print">
          <div className="w-72 max-w-[85vw]">{sidebarContent}</div>
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="flex-1 bg-black/70 backdrop-blur-xs"
          />
        </div>
      )}
    </>
  );
}
