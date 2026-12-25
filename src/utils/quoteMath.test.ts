import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateQuoteTotals,
  calculateHoursSaved,
  calculateDiscountPreview,
  calculateSurfaceWithWaste,
  calculateCrmStats,
  calculateExecutiveMetrics,
  getEffectiveQuoteStatus,
  shouldTriggerPaywall,
  canStartProScan,
  getProScanTrialsRemaining,
  canStart360Scan,
  getScan360Remaining,
  canStartScanForProfile,
  PRIVATE_SINGLE_SCAN_PRICE_EUR,
  GEOMETRA_REFERENCE_PRICE_EUR,
  TECHNICAL_ESTIMATE_PDF_DISCLAIMER,
  formatWhatsAppMessage,
  formatSupplierOrderMessage,
  formatPassportSummary,
  generateQuoteNumber,
  validateProActivationCode,
  getDefaultVatForRegime,
  getFiscalRegimeLegalNotice,
} from './quoteMath';
import type { QuoteRecord } from '../types';

test('calculateQuoteTotals computes materials, markup, labor, discount, VAT, and grand total accurately', () => {
  const totals = calculateQuoteTotals({
    materiali: [
      { id: '1', nome: 'Sifone ottone cromato', quantita: 1, unita: 'pz', prezzoUnitario: 38.5 },
      { id: '2', nome: 'Raccordo bicono 1/2"', quantita: 2, unita: 'pz', prezzoUnitario: 7.25 },
    ],
    oreManodopera: 2.5,
    tariffaOraria: 45,
    ricaricoPercentuale: 20,
    scontoPercentuale: 10,
    aliquotaIva: 22,
  });

  assert.equal(totals.subtotaleMateriali, 53);
  assert.equal(totals.importoRicarico, 10.6);
  assert.equal(totals.materialiConRicarico, 63.6);
  assert.equal(totals.subtotaleManodopera, 112.5);
  assert.equal(totals.imponibileLordo, 176.1);
  assert.equal(totals.importoSconto, 17.61);
  assert.equal(totals.imponibile, 158.49);
  assert.equal(totals.importoIva, 34.87);
  assert.equal(totals.totaleFinale, 193.36);
});

test('calculateDiscountPreview returns exact discount and net euro amounts', () => {
  const preview = calculateDiscountPreview(1000, 10);
  assert.equal(preview.discountEuro, 100);
  assert.equal(preview.netAfterDiscount, 900);
});

test('calculateHoursSaved awards 1.5h for quotes, 2.0h for diagnostics, and 2.5h for pro_scan', () => {
  const saved = calculateHoursSaved([
    { mode: 'preventivo' },
    { mode: 'diagnostica' },
    { mode: 'pro_scan' },
  ]);
  assert.equal(saved, 6.0);
});

test('PRO SCAN trial gating grants 2 free trials then requires Pro', () => {
  assert.equal(getProScanTrialsRemaining(0, false), 2);
  assert.equal(canStartProScan(0, false), true);
  assert.equal(canStartProScan(1, false), true);
  assert.equal(getProScanTrialsRemaining(2, false), 0);
  assert.equal(canStartProScan(2, false), false);
  assert.equal(canStartProScan(5, true), true);
});

test('360° scan conversion funnel grants 1 free complete scan then requires Pro', () => {
  assert.equal(getScan360Remaining(0, false), 1);
  assert.equal(canStart360Scan(0, false), true);
  assert.equal(getScan360Remaining(1, false), 0);
  assert.equal(canStart360Scan(1, false), false);
  assert.equal(canStart360Scan(3, true), true);
  assert.equal(getScan360Remaining(3, true), Infinity);
});

test('shouldTriggerPaywall blocks on 4th quote attempt unless user is Pro', () => {
  assert.equal(shouldTriggerPaywall(0, false), false);
  assert.equal(shouldTriggerPaywall(3, false), true);
  assert.equal(shouldTriggerPaywall(5, true), false);
});

test('generateQuoteNumber uses FA prefix and pads sequentially', () => {
  const num = generateQuoteNumber(4, new Date('2026-05-01T10:00:00Z'));
  assert.equal(num, 'FA-2026-005');
});

test('formatWhatsAppMessage includes EDILIX branding and discount line when present', () => {
  const sampleQuote: QuoteRecord = {
    id: 'q1',
    numeroPreventivo: 'FA-2026-001',
    mode: 'pro_scan',
    categoria: 'Muratura',
    titolo: 'Rasatura parete 12 mq',
    clienteNome: 'Mario Rossi',
    clienteIndirizzo: 'Via Roma 12, Milano',
    descrizioneOriginale: 'Rasatura completa',
    fotoUrls: [],
    materiali: [{ id: 'm1', nome: 'Malta rasante 25kg', quantita: 4, unita: 'pz', prezzoUnitario: 14 }],
    oreManodopera: 6,
    tariffaOraria: 45,
    ricaricoPercentuale: 15,
    scontoPercentuale: 10,
    aliquotaIva: 22,
    noteTecniche: 'Lavoro pulito.',
    firmaDataUrl: 'data:image/png;base64,abc',
    firmaClienteNome: 'Mario Rossi',
    creatoIl: '2026-05-01T10:00:00Z',
    aggiornatoIl: '2026-05-01T10:00:00Z',
  };

  const text = formatWhatsAppMessage(sampleQuote, 'Edilizia Rossi');
  assert.ok(text.includes('EDILIX'));
  assert.ok(text.includes('FA-2026-001'));
  assert.ok(text.includes('Sconto applicato (10%)'));
  assert.ok(text.includes('TOTALE PREVENTIVO'));
});

test('validateProActivationCode accepts valid codes case-insensitively and rejects invalid ones', () => {
  assert.equal(validateProActivationCode('edilixpro2026'), true);
  assert.equal(validateProActivationCode('forgepro2026'), true);
  assert.equal(validateProActivationCode(' ARTIGIANOPRO '), true);
  assert.equal(validateProActivationCode('INVALID-CODE'), false);
  assert.equal(validateProActivationCode(''), false);
});

test('getDefaultVatForRegime and getFiscalRegimeLegalNotice follow Italian fiscal rules', () => {
  assert.equal(getDefaultVatForRegime('ordinario_22'), 22);
  assert.equal(getDefaultVatForRegime('agevolato_10'), 10);
  assert.equal(getDefaultVatForRegime('forfettario_0'), 0);
  const forfettarioNotice = getFiscalRegimeLegalNotice(0, 'forfettario_0');
  assert.ok(forfettarioNotice?.includes('Legge n. 190/2014'));
  assert.equal(getFiscalRegimeLegalNotice(22, 'ordinario_22'), null);
});

test('calculateSurfaceWithWaste adds 10% waste for area and linear measurements', () => {
  const wall = calculateSurfaceWithWaste({
    type: 'pittura_rasatura',
    lengthM: 4,
    widthOrHeightM: 2.5,
    count: 2,
    wastePct: 10,
  });
  assert.equal(wall.netAmount, 20);
  assert.equal(wall.wasteAmount, 2);
  assert.equal(wall.totalWithWaste, 22);
  assert.equal(wall.unit, 'mq');

  const cable = calculateSurfaceWithWaste({
    type: 'cavi_tubi',
    lengthM: 15,
    widthOrHeightM: 1,
    count: 2,
    wastePct: 10,
  });
  assert.equal(cable.netAmount, 30);
  assert.equal(cable.totalWithWaste, 33);
  assert.equal(cable.unit, 'ml');
});

test('formatSupplierOrderMessage omits client selling prices and formats technical codes', () => {
  const orderText = formatSupplierOrderMessage(
    {
      numeroPreventivo: 'FA-2026-009',
      titolo: 'Rifacimento scarico bagno',
      categoria: 'Idraulica',
      materiali: [
        { id: '1', nome: 'Tubo multistrato 16mm', quantita: 12, unita: 'm', prezzoUnitario: 3.5 },
        { id: '2', nome: 'Sifone ottone 1 1/4', quantita: 1, unita: 'pz', prezzoUnitario: 42 },
      ],
    },
    'Tecnomat',
    'Idraulica Rossi',
    'IT01234567890',
  );
  assert.ok(orderText.includes('[MAT-01] Tubo multistrato 16mm'));
  assert.ok(orderText.includes('12 m'));
  assert.ok(!orderText.includes('42,00'));
  assert.ok(!orderText.includes('3,50'));
});

test('calculateCrmStats computes monthly revenue, confirmed revenue, pending pipeline, and conversion rate', () => {
  const refDate = new Date('2026-12-17T12:00:00Z');
  const makeQuote = (
    id: string,
    status: 'in_attesa' | 'approvato' | 'completato' | undefined,
    created: string,
    laborHours: number,
    signed = false,
  ): QuoteRecord => ({
    id,
    numeroPreventivo: `FA-${id}`,
    mode: 'preventivo',
    status,
    categoria: 'Idraulica',
    titolo: 'Intervento',
    clienteNome: 'Cliente',
    clienteIndirizzo: '',
    descrizioneOriginale: '',
    fotoUrls: [],
    materiali: [],
    oreManodopera: laborHours,
    tariffaOraria: 50,
    ricaricoPercentuale: 0,
    aliquotaIva: 0,
    noteTecniche: '',
    firmaDataUrl: signed ? 'data:image/png;base64,a' : undefined,
    creatoIl: created,
    aggiornatoIl: created,
  });

  assert.equal(getEffectiveQuoteStatus(makeQuote('x', undefined, '2026-12-01T10:00:00Z', 1, true)), 'approvato');

  const stats = calculateCrmStats(
    [
      makeQuote('1', 'completato', '2026-12-05T10:00:00Z', 4), // 200 EUR this month
      makeQuote('2', 'approvato', '2026-12-10T10:00:00Z', 2), // 100 EUR this month
      makeQuote('3', 'completato', '2026-10-05T10:00:00Z', 10), // 500 EUR older month
      makeQuote('4', 'in_attesa', '2026-12-15T10:00:00Z', 3), // 150 EUR pending
    ],
    refDate,
  );

  assert.equal(stats.monthlyRevenue, 300);
  assert.equal(stats.confirmedTotalRevenue, 800);
  assert.equal(stats.pendingPipelineRevenue, 150);
  assert.equal(stats.completedCount, 2);
  assert.equal(stats.approvedCount, 1);
  assert.equal(stats.pendingCount, 1);
  assert.equal(stats.conversionPct, 75);
});

test('formatPassportSummary builds verifiable QR certificate payload', () => {
  const summary = formatPassportSummary(
    {
      numeroPreventivo: 'FA-2026-012',
      titolo: 'Quadro elettrico 12 moduli',
      categoria: 'Elettricità',
      clienteNome: 'Condominio Verdi',
      clienteIndirizzo: 'Via Po 4, Torino',
      materiali: [{ id: '1', nome: 'Differenziale puro 40A', quantita: 1, unita: 'pz', prezzoUnitario: 55 }],
      creatoIl: '2026-12-17T10:00:00Z',
      garanziaMesi: 24,
    },
    'ElettroTech Srl',
  );
  assert.ok(summary.includes('PASS-FA-2026-012'));
  assert.ok(summary.includes('Garanzia: 24 mesi'));
  assert.ok(summary.includes('Differenziale puro 40A'));
});

test('calculateExecutiveMetrics computes generated value and net margin after applied discount', () => {
  const quoteA: QuoteRecord = {
    id: 'e1',
    numeroPreventivo: 'FA-2026-101',
    mode: 'preventivo',
    categoria: 'Idraulica',
    titolo: 'Sostituzione sifone',
    clienteNome: 'A',
    clienteIndirizzo: '',
    descrizioneOriginale: '',
    fotoUrls: [],
    materiali: [{ id: 'm1', nome: 'Sifone 1 1/4 40mm', quantita: 1, unita: 'pz', prezzoUnitario: 100 }],
    oreManodopera: 2,
    tariffaOraria: 50, // 100 labor
    ricaricoPercentuale: 20, // 20 markup -> materialiConRicarico = 120 -> imponibileLordo = 220
    scontoPercentuale: 10, // 22 discount -> imponibile = 198
    aliquotaIva: 22, // 43.56 IVA -> totaleFinale = 241.56
    noteTecniche: '',
    creatoIl: '2026-12-20T10:00:00Z',
    aggiornatoIl: '2026-12-20T10:00:00Z',
  };

  const metrics = calculateExecutiveMetrics([quoteA]);
  assert.equal(metrics.totalMaterialsCost, 100);
  assert.equal(metrics.totalMarkupProfit, 20);
  assert.equal(metrics.totalLaborRevenue, 100);
  assert.equal(metrics.totalDiscountGiven, 22);
  assert.equal(metrics.netMarginAfterDiscount, 98); // 20 + 100 - 22
  assert.equal(metrics.totalTaxableValue, 198);
  assert.equal(metrics.totalGeneratedValue, 241.56);
  assert.equal(metrics.netMarginPct, 49.5);
});

test('canStartScanForProfile handles Privato 19€ single-scan credits vs Professionista PRO', () => {
  assert.equal(PRIVATE_SINGLE_SCAN_PRICE_EUR, 19);
  assert.equal(GEOMETRA_REFERENCE_PRICE_EUR, 500);
  assert.equal(
    TECHNICAL_ESTIMATE_PDF_DISCLAIMER,
    'Rilievo tecnico-estimativo digitale per progettazione interna e preventivazione (non sostituisce atto catastale firmato da tecnico abilitato).',
  );

  // Privato: first free scan allowed, second blocked with 0 credits, allowed with 1 credit
  assert.equal(
    canStartScanForProfile({ scan360Used: 0, isPro: false, userType: 'privato', privateSingleScanCredits: 0 }),
    true,
  );
  assert.equal(
    canStartScanForProfile({ scan360Used: 1, isPro: false, userType: 'privato', privateSingleScanCredits: 0 }),
    false,
  );
  assert.equal(
    canStartScanForProfile({ scan360Used: 1, isPro: false, userType: 'privato', privateSingleScanCredits: 1 }),
    true,
  );

  // Professionista: Pro always allowed, non-Pro blocked after 1 free scan
  assert.equal(
    canStartScanForProfile({ scan360Used: 1, isPro: false, userType: 'professionista', privateSingleScanCredits: 0 }),
    false,
  );
  assert.equal(
    canStartScanForProfile({ scan360Used: 5, isPro: true, userType: 'professionista', privateSingleScanCredits: 0 }),
    true,
  );
});

