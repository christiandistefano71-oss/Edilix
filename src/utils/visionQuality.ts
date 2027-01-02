export type FrameVisibilityIssue = 'ok' | 'too_dark' | 'covered_or_blank' | 'too_blurry';

export interface FrameQualityReport {
  isUsable: boolean;
  reason: FrameVisibilityIssue;
  avgLuminance: number;
  contrastStdDev: number;
  sharpnessScore: number;
  message: string;
}

export const LOW_VISIBILITY_MESSAGE =
  "Non vedo bene l'elemento, avvicina la fotocamera o illumina la zona";

/**
 * Evaluates raw RGBA pixel bytes from a captured video/image frame to prevent
 * hallucinated AI responses when the lens is covered, pitch dark, flat/blank,
 * or severely out of focus.
 */
export function assessFrameQuality(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
): FrameQualityReport {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const pixelCount = safeW * safeH;

  if (!rgba || rgba.length < pixelCount * 4 || pixelCount < 16) {
    return {
      isUsable: false,
      reason: 'covered_or_blank',
      avgLuminance: 0,
      contrastStdDev: 0,
      sharpnessScore: 0,
      message: LOW_VISIBILITY_MESSAGE,
    };
  }

  // Build grayscale luminance buffer (sampled stride if very large)
  const stride = pixelCount > 12000 ? 2 : 1;
  let sumLum = 0;
  let count = 0;
  let diffSum = 0;
  let diffCount = 0;

  const sampleW = Math.floor(safeW / stride);
  const sampleH = Math.floor(safeH / stride);
  const lumGrid = new Float32Array(sampleW * sampleH);

  for (let sy = 0; sy < sampleH; sy++) {
    const y = sy * stride;
    for (let sx = 0; sx < sampleW; sx++) {
      const x = sx * stride;
      const idx = (y * safeW + x) * 4;
      const r = rgba[idx] ?? 0;
      const g = rgba[idx + 1] ?? 0;
      const b = rgba[idx + 2] ?? 0;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumGrid[sy * sampleW + sx] = lum;
      sumLum += lum;
      count += 1;
    }
  }

  const avgLuminance = count > 0 ? sumLum / count : 0;

  let varianceSum = 0;
  for (let i = 0; i < count; i++) {
    const delta = lumGrid[i] - avgLuminance;
    varianceSum += delta * delta;
  }
  const contrastStdDev = count > 0 ? Math.sqrt(varianceSum / count) : 0;

  // Approximate edge sharpness via mean absolute horizontal/vertical gradient
  for (let sy = 0; sy < sampleH - 1; sy++) {
    for (let sx = 0; sx < sampleW - 1; sx++) {
      const curr = lumGrid[sy * sampleW + sx];
      const right = lumGrid[sy * sampleW + sx + 1];
      const down = lumGrid[(sy + 1) * sampleW + sx];
      diffSum += Math.abs(curr - right) + Math.abs(curr - down);
      diffCount += 2;
    }
  }
  const sharpnessScore = diffCount > 0 ? diffSum / diffCount : 0;

  if (avgLuminance < 10) {
    return {
      isUsable: false,
      reason: 'too_dark',
      avgLuminance: Math.round(avgLuminance * 10) / 10,
      contrastStdDev: Math.round(contrastStdDev * 10) / 10,
      sharpnessScore: Math.round(sharpnessScore * 100) / 100,
      message: LOW_VISIBILITY_MESSAGE,
    };
  }

  if (contrastStdDev < 4) {
    return {
      isUsable: false,
      reason: 'covered_or_blank',
      avgLuminance: Math.round(avgLuminance * 10) / 10,
      contrastStdDev: Math.round(contrastStdDev * 10) / 10,
      sharpnessScore: Math.round(sharpnessScore * 100) / 100,
      message: LOW_VISIBILITY_MESSAGE,
    };
  }

  return {
    isUsable: true,
    reason: 'ok',
    avgLuminance: Math.round(avgLuminance * 10) / 10,
    contrastStdDev: Math.round(contrastStdDev * 10) / 10,
    sharpnessScore: Math.round(sharpnessScore * 100) / 100,
    message: '',
  };
}

export const CENTER_LAPLACIAN_GRID_SIZE = 200;
export const SHARPNESS_RETRY_MS = 250;
export const MIN_CENTER_LAPLACIAN_VAR = 22;

export interface CenterSharpnessMetrics {
  isSharp: boolean;
  laplacianVariance: number;
  avgLuminance: number;
  contrastStdDev: number;
}

/**
 * Computes discrete 3x3 Laplacian variance on the central gridSize x gridSize region
 * (default 200x200px) of an RGBA pixel buffer. Pure and Node-safe for unit testing.
 */
export function computeCenterLaplacianVariance(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  gridSize = CENTER_LAPLACIAN_GRID_SIZE,
  minVariance = MIN_CENTER_LAPLACIAN_VAR,
): CenterSharpnessMetrics {
  const safeW = Math.max(0, Math.floor(width));
  const safeH = Math.max(0, Math.floor(height));
  if (!rgba || safeW < 4 || safeH < 4 || rgba.length < safeW * safeH * 4) {
    return { isSharp: false, laplacianVariance: 0, avgLuminance: 0, contrastStdDev: 0 };
  }

  const cropW = Math.min(safeW, Math.max(4, Math.floor(gridSize)));
  const cropH = Math.min(safeH, Math.max(4, Math.floor(gridSize)));
  const startX = Math.floor((safeW - cropW) / 2);
  const startY = Math.floor((safeH - cropH) / 2);

  const total = cropW * cropH;
  const lum = new Float32Array(total);
  let sumLum = 0;

  for (let y = 0; y < cropH; y++) {
    const rowOffset = (startY + y) * safeW;
    const outOffset = y * cropW;
    for (let x = 0; x < cropW; x++) {
      const idx = (rowOffset + startX + x) * 4;
      const l =
        0.2126 * (rgba[idx] ?? 0) +
        0.7152 * (rgba[idx + 1] ?? 0) +
        0.0722 * (rgba[idx + 2] ?? 0);
      lum[outOffset + x] = l;
      sumLum += l;
    }
  }

  const avgLuminance = sumLum / total;

  let varSum = 0;
  for (let i = 0; i < total; i++) {
    const d = lum[i] - avgLuminance;
    varSum += d * d;
  }
  const contrastStdDev = Math.sqrt(varSum / total);

  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < cropH - 1; y++) {
    const row = y * cropW;
    for (let x = 1; x < cropW - 1; x++) {
      const i = row + x;
      const lap = 4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - cropW] - lum[i + cropW];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount += 1;
    }
  }

  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const laplacianVariance =
    lapCount > 0 ? Math.max(0, lapSqSum / lapCount - lapMean * lapMean) : 0;

  const isSharp =
    avgLuminance >= 10 &&
    contrastStdDev >= 8 &&
    laplacianVariance >= minVariance;

  return {
    isSharp,
    laplacianVariance: Math.round(laplacianVariance * 10) / 10,
    avgLuminance: Math.round(avgLuminance * 10) / 10,
    contrastStdDev: Math.round(contrastStdDev * 10) / 10,
  };
}

/**
 * Mandatory Sharpness Gate: evaluates edge variance (Laplacian filter) over the
 * central 200x200px grid of a canvas before allowing any frame to reach Gemini.
 */
export function isFrameSharp(
  canvas: HTMLCanvasElement | null | undefined,
  minVariance = MIN_CENTER_LAPLACIAN_VAR,
): boolean {
  if (!canvas || canvas.width < 4 || canvas.height < 4) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;

  const cropW = Math.min(canvas.width, CENTER_LAPLACIAN_GRID_SIZE);
  const cropH = Math.min(canvas.height, CENTER_LAPLACIAN_GRID_SIZE);
  const startX = Math.floor((canvas.width - cropW) / 2);
  const startY = Math.floor((canvas.height - cropH) / 2);

  try {
    const imgData = ctx.getImageData(startX, startY, cropW, cropH);
    return computeCenterLaplacianVariance(
      imgData.data,
      cropW,
      cropH,
      CENTER_LAPLACIAN_GRID_SIZE,
      minVariance,
    ).isSharp;
  } catch {
    return false;
  }
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
