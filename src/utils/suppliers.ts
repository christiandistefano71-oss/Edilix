import type { PreferredSupplier, TradeCategory } from '../types';

export interface SupplierMeta {
  id: PreferredSupplier;
  label: string;
  badgeCode: string;
  badgeTone: string;
  tagline: string;
  domain: string;
}

export const SUPPLIERS: SupplierMeta[] = [
  {
    id: 'Leroy Merlin',
    label: 'Leroy Merlin',
    badgeCode: 'LM',
    badgeTone: 'bg-emerald-500 text-zinc-950',
    tagline: 'Edilizia, bagno, elettrico e finiture',
    domain: 'leroymerlin.it',
  },
  {
    id: 'Tecnomat',
    label: 'Tecnomat',
    badgeCode: 'TM',
    badgeTone: 'bg-sky-500 text-zinc-950',
    tagline: 'Prezzi ingrosso professionisti e cantiere',
    domain: 'tecnomat.it',
  },
  {
    id: 'Bricocenter',
    label: 'Bricocenter',
    badgeCode: 'BC',
    badgeTone: 'bg-orange-500 text-zinc-950',
    tagline: 'Manutenzione rapida e ferramenta urbana',
    domain: 'bricocenter.it',
  },
  {
    id: 'Obi',
    label: 'Obi',
    badgeCode: 'OB',
    badgeTone: 'bg-amber-500 text-zinc-950',
    tagline: 'Materiali tecnici, idraulica e utensili',
    domain: 'obi-italia.it',
  },
  {
    id: 'Würth',
    label: 'Würth',
    badgeCode: 'WÜ',
    badgeTone: 'bg-red-600 text-white',
    tagline: 'Fissaggi, chimica e fornitura certificata B2B',
    domain: 'eshop.wuerth.it',
  },
];

export function getSupplierMeta(supplier: PreferredSupplier): SupplierMeta | null {
  return SUPPLIERS.find((s) => s.id === supplier) ?? null;
}

export function buildSupplierSearchUrl(
  supplier: PreferredSupplier,
  productName: string,
  customUrlTemplate?: string,
): string {
  const cleanQuery = encodeURIComponent(productName.trim() || 'materiali cantiere');
  switch (supplier) {
    case 'Leroy Merlin':
      return `https://www.leroymerlin.it/ricerca?q=${cleanQuery}`;
    case 'Tecnomat':
      return `https://www.tecnomat.it/it/ricerca/?q=${cleanQuery}`;
    case 'Bricocenter':
      return `https://www.bricocenter.it/ricerca?q=${cleanQuery}`;
    case 'Obi':
      return `https://www.obi-italia.it/search/${cleanQuery}`;
    case 'Würth':
      return `https://eshop.wuerth.it/it/IT/EUR/?SearchTerm=${cleanQuery}`;
    case 'Personalizzato': {
      const tpl = customUrlTemplate?.trim();
      if (tpl && /^https?:\/\//i.test(tpl)) {
        if (tpl.includes('{query}')) {
          return tpl.replace(/\{query\}/g, cleanQuery);
        }
        const sep = tpl.includes('?') ? '&q=' : '?q=';
        return `${tpl}${sep}${cleanQuery}`;
      }
      return `https://www.google.com/search?q=${cleanQuery}`;
    }
    default:
      return `https://www.leroymerlin.it/ricerca?q=${cleanQuery}`;
  }
}

export function getSupplierDisplayLabel(
  supplier: PreferredSupplier,
  customSupplierName?: string,
): string {
  if (supplier === 'Personalizzato') {
    return customSupplierName?.trim() || 'Fornitore Personalizzato';
  }
  return supplier;
}

export function buildYouTubeTutorialUrl(jobTitle: string, category: TradeCategory): string {
  const query = encodeURIComponent(`tutorial ${category.toLowerCase()} ${jobTitle.trim()} italiano`);
  return `https://www.youtube.com/results?search_query=${query}`;
}

export function buildForgeIntroYouTubeUrl(): string {
  return 'https://www.youtube.com/results?search_query=preventivi+veloci+artigiani+sopralluogo+tutorial';
}
