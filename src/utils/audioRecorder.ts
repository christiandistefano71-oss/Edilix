export interface CleanedAudioData {
  base64: string;
  mimeType: string;
}

const IOS_AND_CROSS_PLATFORM_MIME_CANDIDATES = [
  'audio/mp4',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
] as const;

/**
 * Selects the best MediaRecorder MIME type supported by the current browser,
 * preferring audio/mp4 on iOS Safari and audio/webm on Chromium/Android.
 */
export function pickSupportedRecorderMimeType(
  isTypeSupported?: (mime: string) => boolean,
): string {
  if (typeof isTypeSupported !== 'function') return '';
  for (const candidate of IOS_AND_CROSS_PLATFORM_MIME_CANDIDATES) {
    try {
      if (isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore browser-specific errors from isTypeSupported
    }
  }
  return '';
}

/**
 * Normalizes recorder MIME types (e.g. "audio/webm;codecs=opus" -> "audio/webm",
 * "audio/x-m4a" -> "audio/mp4") so Gemini multimodal API accepts inline audio reliably.
 */
export function normalizeAudioMimeType(raw?: string): string {
  const base = (raw || '').split(';')[0].trim().toLowerCase();
  if (!base) return 'audio/mp4';
  if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'video/mp4') {
    return 'audio/mp4';
  }
  if (base === 'video/webm') {
    return 'audio/webm';
  }
  if (base.startsWith('audio/')) {
    return base;
  }
  return 'audio/mp4';
}

/**
 * Strips any `data:audio/...;base64,` prefix and whitespace so Gemini receives
 * strictly clean base64 audio bytes paired with a normalized audio MIME type.
 */
export function stripAudioDataUrlPrefix(raw: string, fallbackMime = 'audio/mp4'): CleanedAudioData {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { base64: '', mimeType: normalizeAudioMimeType(fallbackMime) };
  }
  const match = /^data:([a-zA-Z0-9.+/-]+)(?:;[^,]*)?;base64,(.+)$/s.exec(trimmed);
  if (match) {
    return {
      mimeType: normalizeAudioMimeType(match[1]),
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    mimeType: normalizeAudioMimeType(fallbackMime),
    base64: trimmed.replace(/\s+/g, ''),
  };
}

/**
 * Formats elapsed recording seconds as MM:SS for the native voice button timer.
 */
export function formatRecordingTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
