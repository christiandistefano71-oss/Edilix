import { Clock, FilePlus2, FolderArchive, HardHat, Radio, Settings, Sparkles, X } from 'lucide-react';
import {
  FREE_QUOTE_LIMIT,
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
  isOpenMobile,
  onCloseMobile,
  onSelectTab,
  onOpenProScan,
  onOpenPaywall,
}: SidebarProps) {
  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof FilePlus2 }> = [
    { id: 'nuovo', label: 'Nuovo Lavoro', icon: FilePlus2 },
    ...(hasActiveQuote ? [{ id: 'risultato' as ActiveTab, label: 'Preventivo Attivo', icon: HardHat }] : []),
    { id: 'storico', label: `Storico (${quotesCount})`, icon: FolderArchive },
    { id: 'impostazioni', label: 'Dati Azienda', icon: Settings },
  ];

  const remainingFree = Math.max(0, FREE_QUOTE_LIMIT - freeQuotesGenerated);
  const proScanRemaining = getProScanTrialsRemaining(proScanTrialsUsed, isPro);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#18181b] p-4 border-r border-zinc-800">
      <div>
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-zinc-800">
          <ForgeLogo size="sm" />
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Chiudi menu laterale"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 lg:hidden"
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
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-amber-500 text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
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
            className="mt-2 flex w-full items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-[#09090b] px-3 py-2.5 text-left text-xs font-semibold text-amber-400 transition-colors hover:border-amber-500 hover:bg-amber-500/10"
          >
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
              PRO SCAN LIVE
            </span>
            <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
              {isPro ? 'PRO' : `${proScanRemaining}/${PRO_SCAN_FREE_TRIALS}`}
            </span>
          </button>
        </nav>

        <div className="mt-5 border-t border-zinc-800 pt-4">
          <p className="text-xs font-medium text-zinc-400">Efficienza sul Campo</p>
          <div className="mt-2.5 rounded-lg border border-zinc-800 bg-[#09090b] p-3.5">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Clock className="h-4 w-4 text-amber-500" aria-hidden="true" />
              <span>Ore Risparmiate</span>
            </div>
            <p
              data-testid="hours-saved-counter"
              className="mt-1 font-mono text-2xl font-bold text-zinc-100 tabular-nums"
            >
              {hoursSaved.toFixed(1)} h
            </p>
            <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
              {quotesCount} {quotesCount === 1 ? 'pratica salvata' : 'pratiche salvate'}
            </p>
          </div>
        </div>
      </div>

      <div className="border-t border-zinc-800 pt-4">
        {isPro ? (
          <div className="rounded-lg border border-amber-500/40 bg-[#09090b] p-3.5">
            <p className="text-xs font-semibold text-amber-500">Piano EDILIX PRO</p>
            <p className="mt-1 text-xs text-zinc-400">
              PRO SCAN LIVE e PDF A4 illimitati attivi ({pdfsExportedCount} esportati).
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-zinc-800 bg-[#09090b] p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-zinc-300">Piano Free</span>
              <span data-testid="free-quota-counter" className="font-mono text-zinc-400 tabular-nums">
                {Math.min(freeQuotesGenerated, FREE_QUOTE_LIMIT)}/{FREE_QUOTE_LIMIT} usati
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{
                  width: `${Math.min(100, (freeQuotesGenerated / FREE_QUOTE_LIMIT) * 100)}%`,
                }}
              />
            </div>
            <p className="mt-2 text-xs text-zinc-500">
              {remainingFree > 0
                ? `${remainingFree} ${remainingFree === 1 ? 'analisi gratuita rimasta' : 'analisi gratuite rimaste'} · ${pdfsExportedCount} PDF A4.`
                : 'Soglia gratuita raggiunta. Sblocca PRO SCAN LIVE e PDF A4 illimitati.'}
            </p>
            <button
              type="button"
              onClick={onOpenPaywall}
              className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 transition-colors hover:bg-amber-400 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              PRO · €{PRO_PRICE_EUR_MONTH}/mese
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
