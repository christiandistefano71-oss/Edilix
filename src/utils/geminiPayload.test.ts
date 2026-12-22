import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_MODEL,
  formatGeminiApiError,
  mergeUniqueMaterialItems,
  resolveServerGeminiApiKey,
  stripDataUrlPrefix,
} from './geminiPayload';

test('GEMINI_MODEL is pinned to live gemini-3.5-flash-lite', () => {
  assert.equal(GEMINI_MODEL, 'gemini-3.5-flash-lite');
});

test('stripDataUrlPrefix extracts clean base64 and mimeType from data URL', () => {
  const cleaned = stripDataUrlPrefix('data:image/png;base64, iVBORw0KGgo=\n');
  assert.equal(cleaned.mimeType, 'image/png');
  assert.equal(cleaned.base64, 'iVBORw0KGgo=');
});

test('stripDataUrlPrefix keeps raw base64 and strips whitespace', () => {
  const cleaned = stripDataUrlPrefix(' /9j/4AAQ\nSkZJRg== ', 'image/jpeg');
  assert.equal(cleaned.mimeType, 'image/jpeg');
  assert.equal(cleaned.base64, '/9j/4AAQSkZJRg==');
});

test('resolveServerGeminiApiKey checks GEMINI_API_KEY then VITE_GEMINI_API_KEY and rejects placeholders', () => {
  assert.equal(
    resolveServerGeminiApiKey({ GEMINI_API_KEY: 'MY_GEMINI_API_KEY', VITE_GEMINI_API_KEY: 'real-vercel-key' }),
    'real-vercel-key',
  );
  assert.equal(
    resolveServerGeminiApiKey({ GEMINI_API_KEY: 'real-server-key', VITE_GEMINI_API_KEY: 'other-key' }),
    'real-server-key',
  );
  assert.equal(resolveServerGeminiApiKey({ GEMINI_API_KEY: '  ', VITE_GEMINI_API_KEY: '' }), '');
});

test('formatGeminiApiError preserves status code and real upstream error detail', () => {
  const invalidKey = formatGeminiApiError(403, 'API_KEY_INVALID: bad key');
  assert.match(invalidKey, /403/);
  assert.match(invalidKey, /API_KEY_INVALID/);

  const quota = formatGeminiApiError(429, 'RESOURCE_EXHAUSTED');
  assert.match(quota, /429/);
  assert.match(quota, /RESOURCE_EXHAUSTED/);

  const notFound = formatGeminiApiError(404, 'model not found');
  assert.match(notFound, /gemini-3\.5-flash-lite/);
  assert.match(notFound, /model not found/);
});

test('mergeUniqueMaterialItems appends only non-duplicate real items', () => {
  const existing = [
    { id: '1', nome: 'Sifone PVC 40 mm', quantita: 1, unita: 'pz', prezzoUnitario: 12 },
  ];
  const merged = mergeUniqueMaterialItems(existing, [
    { nome: 'sifone pvc 40 mm', quantita: 1, unita: 'pz', prezzoUnitario: 14 },
    { nome: 'Guarnizione conica 40 mm', quantita: 2, unita: 'pz', prezzoUnitario: 2.5 },
  ]);
  assert.equal(merged.addedCount, 1);
  assert.equal(merged.items.length, 2);
  assert.equal(merged.items[1].nome, 'Guarnizione conica 40 mm');
});
