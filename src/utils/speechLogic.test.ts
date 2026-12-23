import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IOS_SPEECH_RESTART_DELAY_MS,
  QUICK_REPLY_PILLS,
  combinePttTranscript,
  decideSpeechRestart,
  isFatalSpeechError,
  isLikelyAiEcho,
  mergeTranscriptChunk,
} from './speechLogic';

test('decideSpeechRestart restarts after 150ms when voice active and AI not speaking', () => {
  const result = decideSpeechRestart({
    isVoiceActive: true,
    isAiSpeaking: false,
    isPushToTalkHeld: false,
  });
  assert.deepEqual(result, { action: 'restart', delayMs: IOS_SPEECH_RESTART_DELAY_MS });
  assert.equal(IOS_SPEECH_RESTART_DELAY_MS, 150);
});

test('decideSpeechRestart pauses while AI is speaking via speechSynthesis', () => {
  const result = decideSpeechRestart({
    isVoiceActive: true,
    isAiSpeaking: true,
    isPushToTalkHeld: false,
  });
  assert.deepEqual(result, { action: 'pause_for_tts' });
});

test('decideSpeechRestart stops when voice mode is off or push-to-talk is active', () => {
  assert.deepEqual(
    decideSpeechRestart({
      isVoiceActive: false,
      isAiSpeaking: false,
      isPushToTalkHeld: false,
    }),
    { action: 'stop' },
  );
  assert.deepEqual(
    decideSpeechRestart({
      isVoiceActive: true,
      isAiSpeaking: false,
      isPushToTalkHeld: true,
    }),
    { action: 'stop' },
  );
});

test('isFatalSpeechError distinguishes permission errors from transient Safari stops', () => {
  assert.equal(isFatalSpeechError('not-allowed'), true);
  assert.equal(isFatalSpeechError('service-not-allowed'), true);
  assert.equal(isFatalSpeechError('audio-capture'), true);
  assert.equal(isFatalSpeechError('no-speech'), false);
  assert.equal(isFatalSpeechError('aborted'), false);
  assert.equal(isFatalSpeechError('network'), false);
});

test('isLikelyAiEcho catches mic bleed of AI speechSynthesis replies', () => {
  assert.equal(
    isLikelyAiEcho(
      'aggiunto rasatura parete',
      'Aggiunto: rasatura parete 12 metri quadri e 4 prese.',
    ),
    true,
  );
  assert.equal(
    isLikelyAiEcho(
      'metti anche 2 interruttori',
      'Aggiunto: rasatura parete 12 metri quadri.',
    ),
    false,
  );
});

test('mergeTranscriptChunk cleanly joins finalized dictation chunks', () => {
  assert.equal(mergeTranscriptChunk('', 'Parete 4 per 3'), 'Parete 4 per 3');
  assert.equal(mergeTranscriptChunk('Parete 4 per 3', 'due mani bianco'), 'Parete 4 per 3 due mani bianco');
  assert.equal(mergeTranscriptChunk('Testo', '   '), 'Testo');
});

test('QUICK_REPLY_PILLS exposes expected one-tap job-site commands', () => {
  assert.deepEqual([...QUICK_REPLY_PILLS], [
    'Sì, confermo',
    'Quanto costa?',
    'Aggiungi manodopera',
    'Cambia misure',
  ]);
});

test('combinePttTranscript preserves finalized text and trailing interim words', () => {
  assert.equal(combinePttTranscript('', 'sostituisci sifone'), 'sostituisci sifone');
  assert.equal(combinePttTranscript('sostituisci sifone', ''), 'sostituisci sifone');
  assert.equal(
    combinePttTranscript('sostituisci sifone', 'da 40 mm'),
    'sostituisci sifone da 40 mm',
  );
  assert.equal(
    combinePttTranscript('sostituisci sifone', 'Sostituisci sifone da 40 mm'),
    'Sostituisci sifone da 40 mm',
  );
});

