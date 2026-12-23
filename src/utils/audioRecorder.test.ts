import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRecordingTimer,
  normalizeAudioMimeType,
  pickSupportedRecorderMimeType,
  stripAudioDataUrlPrefix,
} from './audioRecorder';

test('pickSupportedRecorderMimeType prefers audio/mp4 for iOS Safari and falls back to audio/webm', () => {
  assert.equal(
    pickSupportedRecorderMimeType((mime) => mime === 'audio/mp4' || mime === 'audio/webm'),
    'audio/mp4',
  );
  assert.equal(
    pickSupportedRecorderMimeType((mime) => mime === 'audio/webm;codecs=opus' || mime === 'audio/webm'),
    'audio/webm;codecs=opus',
  );
  assert.equal(pickSupportedRecorderMimeType(() => false), '');
});

test('normalizeAudioMimeType strips codec suffixes and normalizes m4a/mp4', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType(''), 'audio/mp4');
});

test('stripAudioDataUrlPrefix extracts clean base64 and normalized mimeType', () => {
  const cleaned = stripAudioDataUrlPrefix('data:audio/webm;codecs=opus;base64, UklGRg== \n');
  assert.equal(cleaned.mimeType, 'audio/webm');
  assert.equal(cleaned.base64, 'UklGRg==');

  const raw = stripAudioDataUrlPrefix('AAAAIGZ0eXA=', 'audio/mp4;codecs=mp4a.40.2');
  assert.equal(raw.mimeType, 'audio/mp4');
  assert.equal(raw.base64, 'AAAAIGZ0eXA=');
});

test('formatRecordingTimer formats MM:SS cleanly', () => {
  assert.equal(formatRecordingTimer(0), '00:00');
  assert.equal(formatRecordingTimer(9), '00:09');
  assert.equal(formatRecordingTimer(65), '01:05');
  assert.equal(formatRecordingTimer(-3), '00:00');
});
