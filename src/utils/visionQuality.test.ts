import test from 'node:test';
import assert from 'node:assert/strict';
import { LOW_VISIBILITY_MESSAGE, assessFrameQuality } from './visionQuality';

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function makeDetailedRgba(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const checker = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0;
      const v = checker ? 210 : 55;
      buf[idx] = v;
      buf[idx + 1] = v;
      buf[idx + 2] = v;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

test('assessFrameQuality rejects pitch-dark covered camera lens', () => {
  const dark = makeSolidRgba(32, 32, 5, 5, 5);
  const report = assessFrameQuality(dark, 32, 32);
  assert.equal(report.isUsable, false);
  assert.equal(report.reason, 'too_dark');
  assert.equal(report.message, LOW_VISIBILITY_MESSAGE);
});

test('assessFrameQuality rejects bright flat blank frame (no visual detail)', () => {
  const flat = makeSolidRgba(32, 32, 180, 180, 180);
  const report = assessFrameQuality(flat, 32, 32);
  assert.equal(report.isUsable, false);
  assert.equal(report.reason, 'covered_or_blank');
  assert.equal(report.message, LOW_VISIBILITY_MESSAGE);
});

test('assessFrameQuality accepts sharp well-lit technical frame', () => {
  const detailed = makeDetailedRgba(32, 32);
  const report = assessFrameQuality(detailed, 32, 32);
  assert.equal(report.isUsable, true);
  assert.equal(report.reason, 'ok');
  assert.equal(report.message, '');
});

test('assessFrameQuality accepts modest indoor lighting with visible detail', () => {
  const buf = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const idx = (y * 32 + x) * 4;
      const stripe = (x + y) % 6 < 3 ? 28 : 12;
      buf[idx] = stripe;
      buf[idx + 1] = stripe;
      buf[idx + 2] = stripe;
      buf[idx + 3] = 255;
    }
  }
  const report = assessFrameQuality(buf, 32, 32);
  assert.equal(report.isUsable, true);
  assert.equal(report.reason, 'ok');
});
