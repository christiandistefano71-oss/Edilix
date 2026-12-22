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

  if (avgLuminance < 22) {
    return {
      isUsable: false,
      reason: 'too_dark',
      avgLuminance: Math.round(avgLuminance * 10) / 10,
      contrastStdDev: Math.round(contrastStdDev * 10) / 10,
      sharpnessScore: Math.round(sharpnessScore * 100) / 100,
      message: LOW_VISIBILITY_MESSAGE,
    };
  }

  if (contrastStdDev < 7) {
    return {
      isUsable: false,
      reason: 'covered_or_blank',
      avgLuminance: Math.round(avgLuminance * 10) / 10,
      contrastStdDev: Math.round(contrastStdDev * 10) / 10,
      sharpnessScore: Math.round(sharpnessScore * 100) / 100,
      message: LOW_VISIBILITY_MESSAGE,
    };
  }

  if (sharpnessScore < 1.35 && contrastStdDev < 18) {
    return {
      isUsable: false,
      reason: 'too_blurry',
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

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
