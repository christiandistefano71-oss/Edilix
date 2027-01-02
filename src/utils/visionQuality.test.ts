import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CENTER_LAPLACIAN_GRID_SIZE,
  LOW_VISIBILITY_MESSAGE,
  assessFrameQuality,
  computeCenterLaplacianVariance,
  isFrameSharp,
} from './visionQuality';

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

function makeBlurrySineRgba(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      // Very smooth low-frequency gradient mimicking severe defocus / motion blur
      const v = Math.round(128 + 60 * Math.sin((x / w) * Math.PI * 2));
      buf[idx] = v;
      buf[idx + 1] = v;
      buf[idx + 2] = v;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

function makeCanvasStub(w: number, h: number, rgba: Uint8ClampedArray): HTMLCanvasElement {
  return {
    width: w,
    height: h,
    getContext: () => ({
      getImageData: (sx: number, sy: number, sw: number, sh: number) => {
        const out = new Uint8ClampedArray(sw * sh * 4);
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const srcIdx = ((sy + y) * w + (sx + x)) * 4;
            const dstIdx = (y * sw + x) * 4;
            out[dstIdx] = rgba[srcIdx] ?? 0;
            out[dstIdx + 1] = rgba[srcIdx + 1] ?? 0;
            out[dstIdx + 2] = rgba[srcIdx + 2] ?? 0;
            out[dstIdx + 3] = rgba[srcIdx + 3] ?? 255;
          }
        }
        return { data: out, width: sw, height: sh };
      },
    }),
  } as unknown as HTMLCanvasElement;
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

test('computeCenterLaplacianVariance rejects dark, flat, and smooth blurry frames', () => {
  const dark = makeSolidRgba(240, 240, 4, 4, 4);
  assert.equal(computeCenterLaplacianVariance(dark, 240, 240).isSharp, false);

  const flat = makeSolidRgba(240, 240, 190, 190, 190);
  assert.equal(computeCenterLaplacianVariance(flat, 240, 240).isSharp, false);

  const blurry = makeBlurrySineRgba(240, 240);
  const blurryMetrics = computeCenterLaplacianVariance(blurry, 240, 240);
  assert.equal(blurryMetrics.isSharp, false);
  assert.ok(blurryMetrics.laplacianVariance < 5);
});

test('computeCenterLaplacianVariance inspects strictly the central 200x200px grid', () => {
  const w = 320;
  const h = 320;
  // Crisp checkerboard ONLY in outer borders; completely smooth/blurry inside central 200x200px
  const buf = makeDetailedRgba(w, h);
  const half = CENTER_LAPLACIAN_GRID_SIZE / 2;
  const cx = w / 2;
  const cy = h / 2;
  for (let y = cy - half; y < cy + half; y++) {
    for (let x = cx - half; x < cx + half; x++) {
      const idx = (y * w + x) * 4;
      const v = Math.round(128 + 45 * Math.sin((x / 200) * Math.PI * 2));
      buf[idx] = v;
      buf[idx + 1] = v;
      buf[idx + 2] = v;
      buf[idx + 3] = 255;
    }
  }
  const metrics = computeCenterLaplacianVariance(buf, w, h, CENTER_LAPLACIAN_GRID_SIZE);
  assert.equal(metrics.isSharp, false);
});

test('isFrameSharp accepts sharp canvas and rejects blurry or null canvas', () => {
  assert.equal(isFrameSharp(null), false);
  assert.equal(isFrameSharp(undefined), false);

  const blurryCanvas = makeCanvasStub(260, 260, makeBlurrySineRgba(260, 260));
  assert.equal(isFrameSharp(blurryCanvas), false);

  const sharpCanvas = makeCanvasStub(260, 260, makeDetailedRgba(260, 260));
  assert.equal(isFrameSharp(sharpCanvas), true);
});

