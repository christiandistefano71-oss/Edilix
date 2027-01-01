import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_VIDEO_MIN_INTERVAL_MS,
  LiveFrameGate,
  buildLiveWsUrl,
  computeAudioRms,
  computeCenterSquareCrop,
  downsampleFloat32,
  evaluateFrameSharpness,
  float32ToPcm16Base64,
  mapToolCategoryToMepType,
  normalizeQuoteToolArgs,
  pcm16Base64ToFloat32,
} from './liveEngine';

function createSolidRgba(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return data;
}

function createSharpCheckerRgba(w: number, h: number, cell = 4): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dark = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
      const v = dark ? 25 : 230;
      const i = (y * w + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return data;
}

function createSmoothGradientRgba(w: number, h: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Smooth low-frequency sine gradient simulating heavy motion blur with decent contrast
      const v = Math.round(128 + 90 * Math.sin((x / w) * Math.PI * 2));
      const i = (y * w + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return data;
}

test('evaluateFrameSharpness rejects dark, flat, and motion-blurred frames and accepts sharp frames', () => {
  const dark = evaluateFrameSharpness(createSolidRgba(64, 64, 4, 4, 4), 64, 64);
  assert.equal(dark.isSharp, false);
  assert.equal(dark.reason, 'too_dark');

  const flat = evaluateFrameSharpness(createSolidRgba(64, 64, 150, 150, 150), 64, 64);
  assert.equal(flat.isSharp, false);
  assert.equal(flat.reason, 'flat_or_covered');

  const blurry = evaluateFrameSharpness(createSmoothGradientRgba(64, 64), 64, 64);
  assert.equal(blurry.isSharp, false);
  assert.equal(blurry.reason, 'motion_blur');
  assert.ok(blurry.contrastStdDev > 40);

  const sharp = evaluateFrameSharpness(createSharpCheckerRgba(64, 64, 4), 64, 64);
  assert.equal(sharp.isSharp, true);
  assert.equal(sharp.reason, 'ok');
  assert.ok(sharp.laplacianVariance > 100);
});

test('LiveFrameGate enforces 1 FPS rate limit and emits first sharp frame immediately after blur', () => {
  const gate = new LiveFrameGate(LIVE_VIDEO_MIN_INTERVAL_MS);
  const sharp = { isSharp: true, reason: 'ok' as const, laplacianVariance: 200, contrastStdDev: 50, avgLuminance: 120 };
  const blur = { isSharp: false, reason: 'motion_blur' as const, laplacianVariance: 3, contrastStdDev: 25, avgLuminance: 120 };

  assert.deepEqual(gate.evaluate(sharp, 1000), { send: true, recoveredFromBlur: false });
  assert.deepEqual(gate.evaluate(sharp, 1500), { send: false, recoveredFromBlur: false });
  assert.deepEqual(gate.evaluate(blur, 2200), { send: false, recoveredFromBlur: false });
  assert.deepEqual(gate.evaluate(sharp, 2450), { send: true, recoveredFromBlur: true });
  assert.deepEqual(gate.evaluate(sharp, 2900), { send: false, recoveredFromBlur: false });
});

test('PCM16 base64 round-trip preserves mono samples within 16-bit precision and clamps overflow', () => {
  const src = new Float32Array([-1.5, -0.5, 0, 0.25, 0.5, 1.5]);
  const b64 = float32ToPcm16Base64(src);
  const decoded = pcm16Base64ToFloat32(b64);

  assert.equal(decoded.length, src.length);
  assert.ok(Math.abs(decoded[0] - -1) < 0.001);
  assert.ok(Math.abs(decoded[1] - -0.5) < 0.001);
  assert.ok(Math.abs(decoded[2]) < 0.001);
  assert.ok(Math.abs(decoded[3] - 0.25) < 0.001);
  assert.ok(Math.abs(decoded[4] - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[5] - 1) < 0.001);
  assert.ok(computeAudioRms(decoded) > 0.4);
});

test('downsampleFloat32 converts 48kHz iOS Safari audio down to 16kHz cleanly', () => {
  const samples48k = new Float32Array(4800);
  for (let i = 0; i < samples48k.length; i++) {
    samples48k[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const down16k = downsampleFloat32(samples48k, 48000, 16000);
  assert.equal(down16k.length, 1600);
  assert.ok(Math.abs(down16k[0]) < 0.08);
  assert.ok(computeAudioRms(down16k) > 0.6);

  const unchanged = downsampleFloat32(down16k, 16000, 16000);
  assert.equal(unchanged.length, 1600);
});

test('computeCenterSquareCrop extracts centered 1:1 square for native 768x768 streaming', () => {
  assert.deepEqual(computeCenterSquareCrop(1920, 1080), { sx: 420, sy: 0, sw: 1080, sh: 1080 });
  assert.deepEqual(computeCenterSquareCrop(1080, 1920), { sx: 0, sy: 420, sw: 1080, sh: 1080 });
  assert.deepEqual(computeCenterSquareCrop(768, 768), { sx: 0, sy: 0, sw: 768, sh: 768 });
});

test('normalizeQuoteToolArgs validates aggiungi_voce_preventivo args and maps MEP anchor types', () => {
  assert.equal(normalizeQuoteToolArgs({ elemento: '   ' }), null);

  const lav = normalizeQuoteToolArgs({
    elemento: 'Miscelatore lavabo monocomando',
    categoria: 'Idraulica',
    quantita: 2,
    unita: 'pz',
    prezzo_stimato: 89.5,
  });
  assert.ok(lav);
  assert.equal(lav.elemento, 'Miscelatore lavabo monocomando');
  assert.equal(lav.quantita, 2);
  assert.equal(lav.prezzoStimato, 89.5);
  assert.equal(lav.mepType, 'punto_acqua');

  assert.equal(mapToolCategoryToMepType('Scatoletta 503', 'Elettricità'), 'scatoletta');
  assert.equal(mapToolCategoryToMepType('Quadro elettrico 12 moduli', 'Elettricità'), 'quadro_elettrico');
  assert.equal(mapToolCategoryToMepType('Termosifone ghisa', 'Idraulica'), 'termosifone');
  assert.equal(mapToolCategoryToMepType('Pilastro portante', 'Muratura'), 'pilastro');
});

test('buildLiveWsUrl matches HTTP/HTTPS origin cleanly', () => {
  assert.equal(buildLiveWsUrl({ protocol: 'http:', host: 'localhost:3000' }), 'ws://localhost:3000/api/live');
  assert.equal(
    buildLiveWsUrl({ protocol: 'https:', host: 'edilix.example.com' }),
    'wss://edilix.example.com/api/live',
  );
});
