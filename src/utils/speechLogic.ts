export const IOS_SPEECH_RESTART_DELAY_MS = 150;

export type SpeechRestartDecision =
  | { action: 'restart'; delayMs: number }
  | { action: 'pause_for_tts' }
  | { action: 'stop' };

export interface SpeechLoopState {
  isVoiceActive: boolean;
  isAiSpeaking: boolean;
  isPushToTalkHeld: boolean;
}

/**
 * Pure decision helper for iOS Safari continuous SpeechRecognition lifecycle.
 * Safari stops recognition after every phrase; this ensures a 150ms auto-restart
 * loop while keeping the mic strictly paused while speechSynthesis is speaking.
 */
export function decideSpeechRestart(state: SpeechLoopState): SpeechRestartDecision {
  if (!state.isVoiceActive || state.isPushToTalkHeld) {
    return { action: 'stop' };
  }
  if (state.isAiSpeaking) {
    return { action: 'pause_for_tts' };
  }
  return { action: 'restart', delayMs: IOS_SPEECH_RESTART_DELAY_MS };
}

export function isFatalSpeechError(errorCode: string): boolean {
  const code = (errorCode || '').toLowerCase();
  return (
    code === 'not-allowed' ||
    code === 'service-not-allowed' ||
    code === 'audio-capture' ||
    code === 'language-not-supported'
  );
}

/**
 * Filters out echoes where iOS mic accidentally catches the end of the AI's own TTS reply.
 */
export function isLikelyAiEcho(heardText: string, lastAiReply: string): boolean {
  const heard = heardText.trim().toLowerCase().replace(/[^a-zàèéìòù0-9\s]/g, '');
  const reply = lastAiReply.trim().toLowerCase().replace(/[^a-zàèéìòù0-9\s]/g, '');
  if (!heard || !reply || heard.length < 10) return false;
  if (reply.includes(heard)) return true;
  return false;
}

export function mergeTranscriptChunk(existing: string, chunk: string): string {
  const cleanChunk = chunk.trim();
  if (!cleanChunk) return existing;
  const cleanExisting = existing.trim();
  return cleanExisting ? `${cleanExisting} ${cleanChunk}` : cleanChunk;
}
