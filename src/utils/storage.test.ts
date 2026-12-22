import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_USAGE_STATE,
  loadQuotes,
  loadUsageState,
  removeQuote,
  saveUsageState,
  upsertQuote,
  type StorageLike,
} from './storage';
import type { QuoteRecord } from '../types';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

const baseQuote: QuoteRecord = {
  id: 'q-1',
  numeroPreventivo: 'FA-2026-001',
  mode: 'preventivo',
  categoria: 'Elettricità',
  titolo: 'Adeguamento quadro elettrico',
  clienteNome: 'Laura Bianchi',
  clienteIndirizzo: 'Corso Buenos Aires 40, Milano',
  descrizioneOriginale: 'Quadro datato senza salvavita selettivo',
  fotoUrls: [],
  materiali: [{ id: 'm1', nome: 'Interruttore magnetotermico 16A', quantita: 2, unita: 'pz', prezzoUnitario: 18 }],
  oreManodopera: 3,
  tariffaOraria: 50,
  ricaricoPercentuale: 15,
  scontoPercentuale: 5,
  aliquotaIva: 22,
  fornitorePreferito: 'Tecnomat',
  noteTecniche: 'Inclusa verifica messa a terra.',
  creatoIl: '2026-05-01T09:00:00Z',
  aggiornatoIl: '2026-05-01T09:00:00Z',
};

test('upsertQuote inserts, updates, and removeQuote deletes quotes', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadQuotes(storage), []);

  upsertQuote(baseQuote, storage);
  assert.equal(loadQuotes(storage).length, 1);

  upsertQuote({ ...baseQuote, titolo: 'Quadro elettrico aggiornato' }, storage);
  const loaded = loadQuotes(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].titolo, 'Quadro elettrico aggiornato');

  removeQuote('q-1', storage);
  assert.equal(loadQuotes(storage).length, 0);
});

test('loadUsageState persists FORGE AI onboarding, supplier, discount, and PRO SCAN trials', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadUsageState(storage), DEFAULT_USAGE_STATE);

  saveUsageState(
    {
      freeQuotesGenerated: 2,
      proScanTrialsUsed: 1,
      pdfsExportedCount: 4,
      isPro: true,
      onboardingCompleted: true,
      companyName: 'Elettroimpianti Verdi Srl',
      companyVat: 'IT12345678901',
      companyAddress: 'Via Torino 22, Milano',
      companyPhone: '+39 333 1234567',
      companyIban: 'IT60X0542811101000000123456',
      companyLogoDataUrl: 'data:image/png;base64,AAA',
      companySignatureDataUrl: 'data:image/png;base64,BBB',
      defaultCategory: 'Elettricità',
      defaultHourlyRate: 60,
      emergencyHourlyRate: 85,
      defaultMarkupPct: 20,
      maxDiscountPct: 12,
      fiscalRegime: 'forfettario_0',
      preferredSupplier: 'Personalizzato',
      customSupplierName: 'Grossista Elettrico Nord',
      customSupplierUrlTemplate: 'https://shop.esempio.it/search?q={query}',
      stripePaymentLink: 'https://buy.stripe.com/test_forge_pro',
    },
    storage,
  );

  const loaded = loadUsageState(storage);
  assert.equal(loaded.onboardingCompleted, true);
  assert.equal(loaded.proScanTrialsUsed, 1);
  assert.equal(loaded.pdfsExportedCount, 4);
  assert.equal(loaded.preferredSupplier, 'Personalizzato');
  assert.equal(loaded.customSupplierName, 'Grossista Elettrico Nord');
  assert.equal(loaded.fiscalRegime, 'forfettario_0');
  assert.equal(loaded.emergencyHourlyRate, 85);
  assert.equal(loaded.companyIban, 'IT60X0542811101000000123456');
  assert.equal(loaded.stripePaymentLink, 'https://buy.stripe.com/test_forge_pro');
  assert.equal(loaded.maxDiscountPct, 12);
  assert.equal(loaded.defaultHourlyRate, 60);
});
