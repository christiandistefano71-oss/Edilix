import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupplierSearchUrl,
  buildYouTubeTutorialUrl,
  getSupplierDisplayLabel,
} from './suppliers';

test('buildSupplierSearchUrl builds exact search URLs for all 5 supported suppliers and custom supplier', () => {
  assert.equal(
    buildSupplierSearchUrl('Leroy Merlin', 'Sifone ottone 1 1/4'),
    'https://www.leroymerlin.it/ricerca?q=Sifone%20ottone%201%201%2F4',
  );
  assert.equal(
    buildSupplierSearchUrl('Tecnomat', 'Malta rasante 25kg'),
    'https://www.tecnomat.it/it/ricerca/?q=Malta%20rasante%2025kg',
  );
  assert.equal(
    buildSupplierSearchUrl('Bricocenter', 'Nastro PTFE'),
    'https://www.bricocenter.it/ricerca?q=Nastro%20PTFE',
  );
  assert.equal(
    buildSupplierSearchUrl('Obi', 'Tubo rame'),
    'https://www.obi-italia.it/search/Tubo%20rame',
  );
  assert.equal(
    buildSupplierSearchUrl('Würth', 'Tasselli chimici'),
    'https://eshop.wuerth.it/it/IT/EUR/?SearchTerm=Tasselli%20chimici',
  );
  assert.equal(
    buildSupplierSearchUrl('Personalizzato', 'Cavo FG16', 'https://ferramenta.it/cerca?term={query}'),
    'https://ferramenta.it/cerca?term=Cavo%20FG16',
  );
  assert.equal(getSupplierDisplayLabel('Personalizzato', 'Ferramenta Rossi'), 'Ferramenta Rossi');
});

test('buildYouTubeTutorialUrl builds targeted Italian technical tutorial search URL', () => {
  const url = buildYouTubeTutorialUrl('Sostituzione sifone lavabo', 'Idraulica');
  assert.equal(
    url,
    'https://www.youtube.com/results?search_query=tutorial%20idraulica%20Sostituzione%20sifone%20lavabo%20italiano',
  );
});
