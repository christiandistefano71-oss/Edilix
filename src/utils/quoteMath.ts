import type {
  FiscalRegime,
  MaterialItem,
  QuoteRecord,
  QuoteStatus,
  QuoteTotals,
  SurfaceCalcResult,
  SurfaceCalcType,
} from '../types';

export const FREE_QUOTE_LIMIT = 3;
export const PRO_SCAN_FREE_TRIALS = 2;
export const SCAN_360_FREE_TRIALS = 1;
export const PRIVATE_SINGLE_SCAN_PRICE_EUR = 19;
export const GEOMETRA_REFERENCE_PRICE_EUR = 500;
export const PRO_PRICE_EUR_MONTH = 39;

export const TECHNICAL_ESTIMATE_PDF_DISCLAIMER =
  'Rilievo tecnico-estimativo digitale per progettazione interna e preventivazione (non sostituisce atto catastale firmato da tecnico abilitato).';

export const VALID_PRO_CODES = ['EDILIXPRO2026', 'EDILIX-VIP', 'FORGEPRO2026', 'ARTIGIANOPRO', 'CANTIEREPRO', 'FORGE-VIP'];

export function validateProActivationCode(rawCode: string): boolean {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized) return false;
  return VALID_PRO_CODES.includes(normalized);
}

export function getDefaultVatForRegime(regime: FiscalRegime): number {
  if (regime === 'forfettario_0') return 0;
  if (regime === 'agevolato_10') return 10;
  return 22;
}

export function getFiscalRegimeLegalNotice(aliquotaIva: number, regime?: FiscalRegime): string | null {
  if (regime === 'forfettario_0' || aliquotaIva === 0) {
    return "Operazione effettuata ai sensi dell'art. 1, commi 54-89, Legge n. 190/2014 (Regime Forfettario) — Non soggetta a IVA né a ritenuta d'acconto.";
  }
  if (regime === 'agevolato_10' || aliquotaIva === 10) {
    return "Aliquota IVA agevolata 10% ai sensi dell'art. 7, comma 1, lett. b) della Legge n. 488/1999 per interventi di manutenzione/ristrutturazione edilizia.";
  }
  return null;
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function sanitizePositiveNumber(value: number, fallback = 0): number {
  if (!Number.isFinite(value) || value < 0) return fallback;
  return value;
}

export function calculateMaterialLineTotal(item: Pick<MaterialItem, 'quantita' | 'prezzoUnitario'>): number {
  const qty = sanitizePositiveNumber(item.quantita, 0);
  const price = sanitizePositiveNumber(item.prezzoUnitario, 0);
  return roundCurrency(qty * price);
}

export function calculateDiscountPreview(baseAmount: number, discountPct: number): {
  discountEuro: number;
  netAfterDiscount: number;
} {
  const base = sanitizePositiveNumber(baseAmount, 0);
  const pct = Math.min(100, sanitizePositiveNumber(discountPct, 0));
  const discountEuro = roundCurrency(base * (pct / 100));
  const netAfterDiscount = roundCurrency(base - discountEuro);
  return { discountEuro, netAfterDiscount };
}

export function calculateQuoteTotals(
  quote: Pick<
    QuoteRecord,
    'materiali' | 'oreManodopera' | 'tariffaOraria' | 'ricaricoPercentuale' | 'scontoPercentuale' | 'aliquotaIva'
  >,
): QuoteTotals {
  const subtotaleMateriali = roundCurrency(
    quote.materiali.reduce((acc, item) => acc + calculateMaterialLineTotal(item), 0),
  );

  const markupPct = sanitizePositiveNumber(quote.ricaricoPercentuale, 0);
  const importoRicarico = roundCurrency(subtotaleMateriali * (markupPct / 100));
  const materialiConRicarico = roundCurrency(subtotaleMateriali + importoRicarico);

  const hours = sanitizePositiveNumber(quote.oreManodopera, 0);
  const rate = sanitizePositiveNumber(quote.tariffaOraria, 0);
  const subtotaleManodopera = roundCurrency(hours * rate);

  const imponibileLordo = roundCurrency(materialiConRicarico + subtotaleManodopera);
  const discountPct = Math.min(100, sanitizePositiveNumber(quote.scontoPercentuale ?? 0, 0));
  const importoSconto = roundCurrency(imponibileLordo * (discountPct / 100));
  const imponibile = roundCurrency(Math.max(0, imponibileLordo - importoSconto));

  const vatPct = sanitizePositiveNumber(quote.aliquotaIva, 0);
  const importoIva = roundCurrency(imponibile * (vatPct / 100));
  const totaleFinale = roundCurrency(imponibile + importoIva);

  return {
    subtotaleMateriali,
    importoRicarico,
    materialiConRicarico,
    subtotaleManodopera,
    imponibileLordo,
    importoSconto,
    imponibile,
    importoIva,
    totaleFinale,
  };
}

export function calculateHoursSaved(quotes: Array<Pick<QuoteRecord, 'mode'>>): number {
  const total = quotes.reduce((acc, q) => {
    if (q.mode === 'pro_scan') return acc + 2.5;
    if (q.mode === 'diagnostica') return acc + 2.0;
    return acc + 1.5;
  }, 0);
  return Math.round(total * 10) / 10;
}

export function shouldTriggerPaywall(freeQuotesGenerated: number, isPro: boolean): boolean {
  if (isPro) return false;
  return freeQuotesGenerated >= FREE_QUOTE_LIMIT;
}

export function getProScanTrialsRemaining(proScanTrialsUsed: number, isPro: boolean): number {
  if (isPro) return Infinity;
  return Math.max(0, PRO_SCAN_FREE_TRIALS - sanitizePositiveNumber(proScanTrialsUsed, 0));
}

export function canStartProScan(proScanTrialsUsed: number, isPro: boolean): boolean {
  if (isPro) return true;
  return proScanTrialsUsed < PRO_SCAN_FREE_TRIALS;
}

export function getScan360Remaining(scan360Used = 0, isPro = false): number {
  if (isPro) return Infinity;
  return Math.max(0, SCAN_360_FREE_TRIALS - sanitizePositiveNumber(scan360Used, 0));
}

export function canStart360Scan(scan360Used = 0, isPro = false): boolean {
  if (isPro) return true;
  return sanitizePositiveNumber(scan360Used, 0) < SCAN_360_FREE_TRIALS;
}

export function canStartScanForProfile(params: {
  scan360Used?: number;
  isPro?: boolean;
  userType?: 'privato' | 'professionista';
  privateSingleScanCredits?: number;
}): boolean {
  if (params.isPro) return true;
  if (params.userType === 'privato' && sanitizePositiveNumber(params.privateSingleScanCredits ?? 0, 0) > 0) {
    return true;
  }
  return canStart360Scan(params.scan360Used ?? 0, false);
}

export function formatEuro(amount: number): string {
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundCurrency(amount));
}

export function generateQuoteNumber(existingCount: number, now = new Date()): string {
  const year = now.getFullYear();
  const seq = String(existingCount + 1).padStart(3, '0');
  return `FA-${year}-${seq}`;
}

export function getEffectiveQuoteStatus(
  quote: Pick<QuoteRecord, 'status' | 'firmaDataUrl'>,
): QuoteStatus {
  if (quote.status === 'completato' || quote.status === 'approvato' || quote.status === 'in_attesa') {
    return quote.status;
  }
  return quote.firmaDataUrl ? 'approvato' : 'in_attesa';
}

export interface CrmStats {
  monthlyRevenue: number;
  confirmedTotalRevenue: number;
  pendingPipelineRevenue: number;
  approvedCount: number;
  completedCount: number;
  pendingCount: number;
  conversionPct: number;
}

export function calculateCrmStats(quotes: QuoteRecord[], referenceDate = new Date()): CrmStats {
  const targetYear = referenceDate.getFullYear();
  const targetMonth = referenceDate.getMonth();

  let monthlyRevenue = 0;
  let confirmedTotalRevenue = 0;
  let pendingPipelineRevenue = 0;
  let approvedCount = 0;
  let completedCount = 0;
  let pendingCount = 0;

  for (const quote of quotes) {
    const status = getEffectiveQuoteStatus(quote);
    const total = calculateQuoteTotals(quote).totaleFinale;
    const createdDate = new Date(quote.creatoIl);
    const isCurrentMonth =
      !Number.isNaN(createdDate.getTime()) &&
      createdDate.getFullYear() === targetYear &&
      createdDate.getMonth() === targetMonth;

    if (status === 'completato') {
      completedCount += 1;
      confirmedTotalRevenue = roundCurrency(confirmedTotalRevenue + total);
      if (isCurrentMonth) monthlyRevenue = roundCurrency(monthlyRevenue + total);
    } else if (status === 'approvato') {
      approvedCount += 1;
      confirmedTotalRevenue = roundCurrency(confirmedTotalRevenue + total);
      if (isCurrentMonth) monthlyRevenue = roundCurrency(monthlyRevenue + total);
    } else {
      pendingCount += 1;
      pendingPipelineRevenue = roundCurrency(pendingPipelineRevenue + total);
    }
  }

  const totalQuotes = quotes.length;
  const conversionPct =
    totalQuotes > 0 ? Math.round(((approvedCount + completedCount) / totalQuotes) * 100) : 0;

  return {
    monthlyRevenue,
    confirmedTotalRevenue,
    pendingPipelineRevenue,
    approvedCount,
    completedCount,
    pendingCount,
    conversionPct,
  };
}

export interface ExecutiveMetrics {
  totalGeneratedValue: number; // total taxable + VAT across all quotes
  totalTaxableValue: number; // imponibile netto dopo sconti
  totalMaterialsCost: number; // costo vivo materiali (escluso ricarico)
  totalMarkupProfit: number; // ricarico materiali
  totalLaborRevenue: number; // valore manodopera
  totalDiscountGiven: number; // sconti totali concessi ai clienti
  netMarginAfterDiscount: number; // margine netto = ricarico + manodopera - sconto
  netMarginPct: number; // percentuale margine netto sull'imponibile
}

export function calculateExecutiveMetrics(quotes: QuoteRecord[]): ExecutiveMetrics {
  let totalGeneratedValue = 0;
  let totalTaxableValue = 0;
  let totalMaterialsCost = 0;
  let totalMarkupProfit = 0;
  let totalLaborRevenue = 0;
  let totalDiscountGiven = 0;

  for (const quote of quotes) {
    const t = calculateQuoteTotals(quote);
    totalGeneratedValue = roundCurrency(totalGeneratedValue + t.totaleFinale);
    totalTaxableValue = roundCurrency(totalTaxableValue + t.imponibile);
    totalMaterialsCost = roundCurrency(totalMaterialsCost + t.subtotaleMateriali);
    totalMarkupProfit = roundCurrency(totalMarkupProfit + t.importoRicarico);
    totalLaborRevenue = roundCurrency(totalLaborRevenue + t.subtotaleManodopera);
    totalDiscountGiven = roundCurrency(totalDiscountGiven + t.importoSconto);
  }

  const netMarginAfterDiscount = roundCurrency(
    totalMarkupProfit + totalLaborRevenue - totalDiscountGiven,
  );
  const netMarginPct =
    totalTaxableValue > 0
      ? Math.round((netMarginAfterDiscount / totalTaxableValue) * 1000) / 10
      : 0;

  return {
    totalGeneratedValue,
    totalTaxableValue,
    totalMaterialsCost,
    totalMarkupProfit,
    totalLaborRevenue,
    totalDiscountGiven,
    netMarginAfterDiscount,
    netMarginPct,
  };
}

export function calculateSurfaceWithWaste(params: {
  type: SurfaceCalcType;
  lengthM: number;
  widthOrHeightM: number;
  count?: number;
  wastePct?: number;
}): SurfaceCalcResult {
  const len = sanitizePositiveNumber(params.lengthM, 0);
  const second = sanitizePositiveNumber(params.widthOrHeightM, 0);
  const count = Math.max(1, Math.round(sanitizePositiveNumber(params.count ?? 1, 1)));
  const wastePct = sanitizePositiveNumber(params.wastePct ?? 10, 10);

  if (params.type === 'cavi_tubi') {
    const netAmount = roundCurrency(len * count);
    const wasteAmount = roundCurrency(netAmount * (wastePct / 100));
    const totalWithWaste = roundCurrency(netAmount + wasteAmount);
    const coils = Math.max(1, Math.ceil(totalWithWaste / 25));
    return {
      type: 'cavi_tubi',
      netAmount,
      wasteAmount,
      totalWithWaste,
      unit: 'ml',
      estimatedContainersLabel: `${coils} ${coils === 1 ? 'matassa/barra' : 'matasse/barre'} da 25 m`,
      aiDescriptionSnippet: `Rilievo lineare (${count} tratte × ${len}m): ${netAmount} ml netti, ${totalWithWaste} ml totali (con sfrido ${wastePct}%).`,
    };
  }

  const netAmount = roundCurrency(len * second * count);
  const wasteAmount = roundCurrency(netAmount * (wastePct / 100));
  const totalWithWaste = roundCurrency(netAmount + wasteAmount);

  if (params.type === 'piastrelle') {
    const boxes = Math.max(1, Math.ceil(totalWithWaste / 1.44));
    return {
      type: 'piastrelle',
      netAmount,
      wasteAmount,
      totalWithWaste,
      unit: 'mq',
      estimatedContainersLabel: `${boxes} scatole piastrelle (da ~1,44 mq) + colla`,
      aiDescriptionSnippet: `Superficie pavimentazione/rivestimento (${len}m × ${second}m × ${count}): ${netAmount} mq netti, ${totalWithWaste} mq da ordinare (sfrido ${wastePct}% incluso).`,
    };
  }

  // pittura_rasatura: ~4 mq/L per 2 mani oppure ~1.5 kg/mq rasante
  const paintLiters = Math.max(1, Math.ceil(totalWithWaste / 4.5));
  const plasterBags = Math.max(1, Math.ceil((totalWithWaste * 1.5) / 25));
  return {
    type: 'pittura_rasatura',
    netAmount,
    wasteAmount,
    totalWithWaste,
    unit: 'mq',
    estimatedContainersLabel: `~${paintLiters} L pittura (2 mani) oppure ${plasterBags} sacchi rasante 25kg`,
    aiDescriptionSnippet: `Superficie pareti (${len}m × ${second}m × ${count}): ${netAmount} mq netti, ${totalWithWaste} mq lordi con sfrido ${wastePct}% (stima ~${paintLiters} L pittura / ${plasterBags} sacchi rasante).`,
  };
}

export function formatSupplierOrderMessage(
  quote: Pick<QuoteRecord, 'numeroPreventivo' | 'titolo' | 'categoria' | 'materiali'>,
  supplierLabel: string,
  companyName = 'Impresa Artigiana',
  companyVat = '',
): string {
  const lines: string[] = [
    `ORDINE MATERIALI MAGAZZINO — *${supplierLabel}*`,
    `Richiedente: *${companyName}*${companyVat ? ` (${companyVat})` : ''}`,
    `Rif. Cantiere: ${quote.numeroPreventivo} · ${quote.titolo} (${quote.categoria})`,
    '',
    '*Elenco articoli tecnici e quantità (prezzi riservati al banco):*',
  ];

  if (quote.materiali.length === 0) {
    lines.push('- Nessun articolo specificato');
  } else {
    quote.materiali.forEach((item, idx) => {
      const code = `MAT-${String(idx + 1).padStart(2, '0')}`;
      lines.push(`- [${code}] ${item.nome} — Q.tà: *${item.quantita} ${item.unita}*`);
    });
  }

  lines.push('');
  lines.push('Si prega di confermare disponibilità immediata per ritiro al banco / consegna cantiere.');
  return lines.join('\n');
}

export function formatPassportSummary(
  quote: Pick<
    QuoteRecord,
    | 'numeroPreventivo'
    | 'titolo'
    | 'categoria'
    | 'clienteNome'
    | 'clienteIndirizzo'
    | 'materiali'
    | 'creatoIl'
    | 'garanziaMesi'
  >,
  companyName = 'EDILIX',
  warrantyMonths = quote.garanziaMesi ?? 24,
): string {
  const passportCode = `PASS-${quote.numeroPreventivo}`;
  const dateLabel = new Date(quote.creatoIl).toLocaleDateString('it-IT');
  const lines = [
    `PASSAPORTO DIGITALE IMPIANTO ${passportCode}`,
    `Esecutore: ${companyName}`,
    `Lavoro: ${quote.titolo} (${quote.categoria})`,
    quote.clienteNome ? `Cliente: ${quote.clienteNome}` : '',
    quote.clienteIndirizzo ? `Indirizzo: ${quote.clienteIndirizzo}` : '',
    `Data emissione: ${dateLabel} | Garanzia: ${warrantyMonths} mesi`,
    `Materiali installati (${quote.materiali.length}): ${quote.materiali
      .slice(0, 6)
      .map((m) => `${m.nome} (${m.quantita} ${m.unita})`)
      .join('; ')}`,
  ].filter(Boolean);
  return lines.join('\n');
}

export function formatWhatsAppMessage(quote: QuoteRecord, companyName = 'EDILIX'): string {
  const totals = calculateQuoteTotals(quote);
  const modeLabel =
    quote.mode === 'diagnostica'
      ? 'DIAGNOSTICA & PREVENTIVO RIPARAZIONE'
      : quote.mode === 'pro_scan'
        ? 'PREVENTIVO PRO SCAN LIVE'
        : 'PREVENTIVO LAVORI';

  const lines: string[] = [
    `*${companyName}* (EDILIX) — ${modeLabel} ${quote.numeroPreventivo}`,
    `Intervento: *${quote.titolo}*`,
    quote.clienteNome ? `Cliente: ${quote.clienteNome}` : '',
    quote.clienteIndirizzo ? `Indirizzo: ${quote.clienteIndirizzo}` : '',
    '',
  ].filter(Boolean);

  if (quote.mode === 'diagnostica' && quote.diagnosi) {
    lines.push(`*Diagnosi tecnica (${quote.diagnosi.livelloUrgenza}):*`);
    lines.push(quote.diagnosi.causaProbabile);
    lines.push('');
  }

  lines.push('*Materiali previsti:*');
  if (quote.materiali.length === 0) {
    lines.push('- Nessun materiale in elenco');
  } else {
    for (const item of quote.materiali) {
      const lineTotal = calculateMaterialLineTotal(item);
      lines.push(
        `- ${item.nome}: ${item.quantita} ${item.unita} x ${formatEuro(item.prezzoUnitario)} = ${formatEuro(lineTotal)}`,
      );
    }
  }

  lines.push('');
  lines.push(`Materiali (incl. ricarico ${quote.ricaricoPercentuale}%): ${formatEuro(totals.materialiConRicarico)}`);
  lines.push(
    `Manodopera (${quote.oreManodopera}h x ${formatEuro(quote.tariffaOraria)}/h): ${formatEuro(totals.subtotaleManodopera)}`,
  );
  if (totals.importoSconto > 0) {
    lines.push(`Sconto applicato (${quote.scontoPercentuale}%): -${formatEuro(totals.importoSconto)}`);
  }
  lines.push(`Imponibile: ${formatEuro(totals.imponibile)}`);
  if (quote.aliquotaIva > 0) {
    lines.push(`IVA (${quote.aliquotaIva}%): ${formatEuro(totals.importoIva)}`);
  }
  lines.push(`*TOTALE PREVENTIVO: ${formatEuro(totals.totaleFinale)}*`);

  if (quote.aliquotaIva === 0) {
    lines.push('Regime Forfettario L. 190/2014 art. 1 cc. 54-89 (IVA 0%).');
  }

  if (quote.noteTecniche.trim()) {
    lines.push('');
    lines.push(`Note: ${quote.noteTecniche.trim()}`);
  }

  if (quote.firmaDataUrl) {
    lines.push('');
    lines.push(
      `Documento approvato e firmato dal cliente${quote.firmaClienteNome ? ` (${quote.firmaClienteNome})` : ''}.`,
    );
  }

  return lines.join('\n');
}
