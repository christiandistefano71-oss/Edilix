import type {
  AppUsageState,
  FiscalRegime,
  PreferredSupplier,
  QuoteRecord,
  TradeCategory,
  UserProfileType,
} from '../types';

const QUOTES_STORAGE_KEY = 'edilix_quotes_v1';
const LEGACY_FORGE_QUOTES_KEY = 'forge_ai_quotes_v1';
const LEGACY_QUOTES_STORAGE_KEY = 'cantiere_x_quotes_v1';
const USAGE_STORAGE_KEY = 'edilix_usage_v1';
const LEGACY_FORGE_USAGE_KEY = 'forge_ai_usage_v1';
const LEGACY_USAGE_STORAGE_KEY = 'cantiere_x_usage_v1';

const VALID_CATEGORIES: TradeCategory[] = ['Idraulica', 'Elettricità', 'Muratura', 'Manutenzione'];
const VALID_SUPPLIERS: PreferredSupplier[] = [
  'Leroy Merlin',
  'Tecnomat',
  'Bricocenter',
  'Obi',
  'Würth',
  'Personalizzato',
];
const VALID_FISCAL_REGIMES: FiscalRegime[] = ['ordinario_22', 'agevolato_10', 'forfettario_0'];

const VALID_USER_TYPES: UserProfileType[] = ['privato', 'professionista'];

export const DEFAULT_USAGE_STATE: AppUsageState = {
  freeQuotesGenerated: 0,
  proScanTrialsUsed: 0,
  scan360Used: 0,
  privateSingleScanCredits: 0,
  pdfsExportedCount: 0,
  isPro: false,
  userType: 'professionista',
  onboardingCompleted: false,
  companyName: 'Impresa Artigiana',
  companyVat: '',
  companyAddress: '',
  companyPhone: '',
  companyIban: '',
  companyLogoDataUrl: undefined,
  companySignatureDataUrl: undefined,
  defaultCategory: 'Idraulica',
  defaultHourlyRate: 45,
  emergencyHourlyRate: 65,
  defaultMarkupPct: 15,
  maxDiscountPct: 10,
  fiscalRegime: 'ordinario_22',
  preferredSupplier: 'Leroy Merlin',
  customSupplierName: '',
  customSupplierUrlTemplate: '',
  stripePaymentLink: '',
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadQuotes(storage: StorageLike | null = getBrowserStorage()): QuoteRecord[] {
  if (!storage) return [];
  try {
    const raw =
      storage.getItem(QUOTES_STORAGE_KEY) ||
      storage.getItem(LEGACY_FORGE_QUOTES_KEY) ||
      storage.getItem(LEGACY_QUOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

export function saveQuotes(quotes: QuoteRecord[], storage: StorageLike | null = getBrowserStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(QUOTES_STORAGE_KEY, JSON.stringify(quotes));
  } catch {
    const trimmed = quotes.map((q, index) => (index > 2 ? { ...q, fotoUrls: [] } : q));
    try {
      storage.setItem(QUOTES_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore unrecoverable storage quota errors
    }
  }
}

export function upsertQuote(
  quote: QuoteRecord,
  storage: StorageLike | null = getBrowserStorage(),
): QuoteRecord[] {
  const existing = loadQuotes(storage);
  const idx = existing.findIndex((item) => item.id === quote.id);
  const updated =
    idx >= 0
      ? existing.map((item, i) => (i === idx ? quote : item))
      : [quote, ...existing];
  saveQuotes(updated, storage);
  return updated;
}

export function removeQuote(
  quoteId: string,
  storage: StorageLike | null = getBrowserStorage(),
): QuoteRecord[] {
  const existing = loadQuotes(storage);
  const updated = existing.filter((item) => item.id !== quoteId);
  saveQuotes(updated, storage);
  return updated;
}

export function loadUsageState(storage: StorageLike | null = getBrowserStorage()): AppUsageState {
  if (!storage) return { ...DEFAULT_USAGE_STATE };
  try {
    const raw =
      storage.getItem(USAGE_STORAGE_KEY) ||
      storage.getItem(LEGACY_FORGE_USAGE_KEY) ||
      storage.getItem(LEGACY_USAGE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USAGE_STATE };
    const parsed = JSON.parse(raw);
    return {
      freeQuotesGenerated:
        typeof parsed.freeQuotesGenerated === 'number' && parsed.freeQuotesGenerated >= 0
          ? parsed.freeQuotesGenerated
          : 0,
      proScanTrialsUsed:
        typeof parsed.proScanTrialsUsed === 'number' && parsed.proScanTrialsUsed >= 0
          ? parsed.proScanTrialsUsed
          : 0,
      scan360Used:
        typeof parsed.scan360Used === 'number' && parsed.scan360Used >= 0
          ? parsed.scan360Used
          : 0,
      privateSingleScanCredits:
        typeof parsed.privateSingleScanCredits === 'number' && parsed.privateSingleScanCredits >= 0
          ? parsed.privateSingleScanCredits
          : 0,
      pdfsExportedCount:
        typeof parsed.pdfsExportedCount === 'number' && parsed.pdfsExportedCount >= 0
          ? parsed.pdfsExportedCount
          : 0,
      isPro: Boolean(parsed.isPro),
      userType: VALID_USER_TYPES.includes(parsed.userType)
        ? parsed.userType
        : DEFAULT_USAGE_STATE.userType,
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
      companyName:
        typeof parsed.companyName === 'string' && parsed.companyName.trim()
          ? parsed.companyName
          : DEFAULT_USAGE_STATE.companyName,
      companyVat: typeof parsed.companyVat === 'string' ? parsed.companyVat : '',
      companyAddress: typeof parsed.companyAddress === 'string' ? parsed.companyAddress : '',
      companyPhone: typeof parsed.companyPhone === 'string' ? parsed.companyPhone : '',
      companyIban: typeof parsed.companyIban === 'string' ? parsed.companyIban : '',
      companyLogoDataUrl:
        typeof parsed.companyLogoDataUrl === 'string' && parsed.companyLogoDataUrl.startsWith('data:image/')
          ? parsed.companyLogoDataUrl
          : undefined,
      companySignatureDataUrl:
        typeof parsed.companySignatureDataUrl === 'string' &&
        parsed.companySignatureDataUrl.startsWith('data:image/')
          ? parsed.companySignatureDataUrl
          : undefined,
      defaultCategory: VALID_CATEGORIES.includes(parsed.defaultCategory)
        ? parsed.defaultCategory
        : DEFAULT_USAGE_STATE.defaultCategory,
      defaultHourlyRate:
        typeof parsed.defaultHourlyRate === 'number' && parsed.defaultHourlyRate > 0
          ? parsed.defaultHourlyRate
          : DEFAULT_USAGE_STATE.defaultHourlyRate,
      emergencyHourlyRate:
        typeof parsed.emergencyHourlyRate === 'number' && parsed.emergencyHourlyRate > 0
          ? parsed.emergencyHourlyRate
          : DEFAULT_USAGE_STATE.emergencyHourlyRate,
      defaultMarkupPct:
        typeof parsed.defaultMarkupPct === 'number' && parsed.defaultMarkupPct >= 0
          ? parsed.defaultMarkupPct
          : DEFAULT_USAGE_STATE.defaultMarkupPct,
      maxDiscountPct:
        typeof parsed.maxDiscountPct === 'number' && parsed.maxDiscountPct >= 0
          ? parsed.maxDiscountPct
          : DEFAULT_USAGE_STATE.maxDiscountPct,
      fiscalRegime: VALID_FISCAL_REGIMES.includes(parsed.fiscalRegime)
        ? parsed.fiscalRegime
        : DEFAULT_USAGE_STATE.fiscalRegime,
      preferredSupplier: VALID_SUPPLIERS.includes(parsed.preferredSupplier)
        ? parsed.preferredSupplier
        : DEFAULT_USAGE_STATE.preferredSupplier,
      customSupplierName:
        typeof parsed.customSupplierName === 'string' ? parsed.customSupplierName : '',
      customSupplierUrlTemplate:
        typeof parsed.customSupplierUrlTemplate === 'string' ? parsed.customSupplierUrlTemplate : '',
      stripePaymentLink:
        typeof parsed.stripePaymentLink === 'string' ? parsed.stripePaymentLink : '',
    };
  } catch {
    return { ...DEFAULT_USAGE_STATE };
  }
}

export function saveUsageState(
  state: AppUsageState,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(USAGE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage write errors
  }
}
