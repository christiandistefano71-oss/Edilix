import {
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  LIVE_VIDEO_JPEG_QUALITY,
  LIVE_VIDEO_MIN_INTERVAL_MS,
  LIVE_VIDEO_PROBE_INTERVAL_MS,
  LIVE_VIDEO_SIZE,
  LiveFrameGate,
  buildLiveWsUrl,
  computeAudioRms,
  computeCenterSquareCrop,
  downsampleFloat32,
  evaluateFrameSharpness,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
  type LiveClientSetupPayload,
  type LiveServerEvent,
  type LiveToolQuoteItem,
  type SharpnessIssue,
} from './liveEngine';
import { CENTER_LAPLACIAN_GRID_SIZE, isFrameSharp } from './visionQuality';

export interface GeminiLiveCallbacks {
  onStatusChange?: (status: 'connecting' | 'live' | 'error' | 'closed') => void;
  onReady?: (model: string) => void;
  onSpeakingChange?: (speaking: boolean) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onTurnComplete?: () => void;
  onInterrupted?: () => void;
  onToolAddQuoteItem?: (item: LiveToolQuoteItem) => void;
  onSharpnessChange?: (issue: SharpnessIssue, laplacianVariance: number) => void;
  onFrameSent?: (frame: { dataUrl: string; base64: string }) => void;
  onMicError?: (message: string) => void;
  onError?: (message: string) => void;
}

const LOCAL_BARGE_IN_RMS_THRESHOLD = 0.045;
const LOCAL_BARGE_IN_COOLDOWN_MS = 450;

export class GeminiLiveSessionClient {
  private ws: WebSocket | null = null;
  private isReady = false;
  private disposed = false;

  // Separate audio contexts: 16kHz input capture + 24kHz gapless playback
  private inputAudioCtx: AudioContext | null = null;
  private outputAudioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private micMuted = false;

  // 24kHz gapless scheduler + barge-in source registry
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private aiSpeaking = false;
  private lastBargeInAt = 0;

  // 1 FPS sharpness-gated 768x768 video capture
  private videoTimer: ReturnType<typeof setInterval> | null = null;
  private frameGate = new LiveFrameGate(LIVE_VIDEO_MIN_INTERVAL_MS);
  private probeCanvas: HTMLCanvasElement | null = null;
  private sendCanvas: HTMLCanvasElement | null = null;
  private getVideoEl: (() => HTMLVideoElement | null) | null = null;
  private lastSharpnessIssue: SharpnessIssue = 'ok';
  private playbackOutputEnabled = true;

  private readonly callbacks: GeminiLiveCallbacks;

  constructor(callbacks: GeminiLiveCallbacks) {
    this.callbacks = callbacks;
  }

  /**
   * Synchronously unlocks input & output AudioContexts inside an explicit iOS Safari
   * user click gesture so live PCM audio capture and 24kHz playback never hang.
   */
  unlockAudioContexts(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.outputAudioCtx || this.outputAudioCtx.state === 'closed') {
        try {
          this.outputAudioCtx = new AudioCtx({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
        } catch {
          this.outputAudioCtx = new AudioCtx();
        }
      }
      if (this.outputAudioCtx.state === 'suspended') {
        void this.outputAudioCtx.resume().catch(() => {});
      }
    } catch {
      // ignore unavailable audio output
    }

    try {
      if (!this.inputAudioCtx || this.inputAudioCtx.state === 'closed') {
        try {
          this.inputAudioCtx = new AudioCtx({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
        } catch {
          this.inputAudioCtx = new AudioCtx();
        }
      }
      if (this.inputAudioCtx.state === 'suspended') {
        void this.inputAudioCtx.resume().catch(() => {});
      }
    } catch {
      // ignore unavailable audio input
    }
  }

  setPlaybackEnabled(enabled: boolean): void {
    this.playbackOutputEnabled = enabled;
    if (!enabled) {
      this.interruptPlayback();
    }
  }

  setMicMuted(muted: boolean): void {
    this.micMuted = muted;
  }

  /**
   * Immediately cuts off any playing/queued AI 24kHz PCM audio (barge-in).
   */
  interruptPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped source
      }
    }
    this.activeSources.clear();
    if (this.outputAudioCtx) {
      this.nextStartTime = this.outputAudioCtx.currentTime;
    } else {
      this.nextStartTime = 0;
    }
    if (this.aiSpeaking) {
      this.aiSpeaking = false;
      this.callbacks.onSpeakingChange?.(false);
    }
  }

  private schedulePcm24kChunk(base64: string): void {
    if (!this.playbackOutputEnabled || this.disposed) return;
    if (!this.outputAudioCtx || this.outputAudioCtx.state === 'closed') {
      this.unlockAudioContexts();
    }
    const ctx = this.outputAudioCtx;
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const floats = pcm16Base64ToFloat32(base64);
    if (floats.length === 0) return;

    const buffer = ctx.createBuffer(1, floats.length, LIVE_OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(floats as Float32Array<ArrayBuffer>, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    if (this.nextStartTime < now + 0.02) {
      this.nextStartTime = now + 0.04;
    }

    const startAt = this.nextStartTime;
    this.nextStartTime += buffer.duration;
    this.activeSources.add(src);

    if (!this.aiSpeaking) {
      this.aiSpeaking = true;
      this.callbacks.onSpeakingChange?.(true);
    }

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0 && this.aiSpeaking) {
        this.aiSpeaking = false;
        this.callbacks.onSpeakingChange?.(false);
      }
    };

    try {
      src.start(startAt);
    } catch {
      this.activeSources.delete(src);
    }
  }

  /**
   * Opens the WebSocket bridge to /api/live and sends session setup configuration.
   */
  connect(setup: Omit<LiveClientSetupPayload, 'type'>, getVideoEl: () => HTMLVideoElement | null): void {
    this.disposed = false;
    this.isReady = false;
    this.getVideoEl = getVideoEl;
    this.frameGate.reset();
    this.callbacks.onStatusChange?.('connecting');

    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      this.callbacks.onStatusChange?.('error');
      this.callbacks.onError?.('WebSocket non supportato da questo browser.');
      return;
    }

    const wsUrl = buildLiveWsUrl(window.location);
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed) {
        ws.close();
        return;
      }
      const payload: LiveClientSetupPayload = { type: 'setup', ...setup };
      ws.send(JSON.stringify(payload));
    };

    ws.onmessage = (event) => {
      if (this.disposed) return;
      let msg: LiveServerEvent;
      try {
        msg = JSON.parse(String(event.data)) as LiveServerEvent;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'ready':
          this.isReady = true;
          this.callbacks.onStatusChange?.('live');
          this.callbacks.onReady?.(msg.model);
          this.startVideoLoop();
          break;
        case 'audio':
          this.schedulePcm24kChunk(msg.data);
          break;
        case 'interrupted':
          this.interruptPlayback();
          this.callbacks.onInterrupted?.();
          break;
        case 'inputTranscript':
          this.callbacks.onInputTranscript?.(msg.text);
          break;
        case 'outputTranscript':
          this.callbacks.onOutputTranscript?.(msg.text);
          break;
        case 'turnComplete':
          this.callbacks.onTurnComplete?.();
          break;
        case 'toolCall':
          if (msg.item) {
            this.callbacks.onToolAddQuoteItem?.(msg.item);
          }
          break;
        case 'error':
          this.callbacks.onStatusChange?.('error');
          this.callbacks.onError?.(msg.message);
          break;
        case 'closed':
          this.isReady = false;
          this.stopVideoLoop();
          this.callbacks.onStatusChange?.('closed');
          break;
      }
    };

    ws.onerror = () => {
      if (this.disposed) return;
      this.callbacks.onStatusChange?.('error');
      this.callbacks.onError?.('Connessione WebSocket Gemini Live interrotta.');
    };

    ws.onclose = () => {
      this.isReady = false;
      this.stopVideoLoop();
      if (!this.disposed) {
        this.callbacks.onStatusChange?.('closed');
      }
    };
  }

  /**
   * Starts streaming mono 16kHz PCM microphone audio with automatic resampling
   * (48kHz / 44.1kHz -> 16kHz on iPhone Safari) and local barge-in cutoff.
   */
  async startMicrophone(): Promise<boolean> {
    if (this.disposed) return false;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.callbacks.onMicError?.('Microfono live non supportato su questo browser.');
      return false;
    }

    this.unlockAudioContexts();
    this.stopMicrophone();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });

      if (this.disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      this.micStream = stream;
      const ctx = this.inputAudioCtx;
      if (!ctx) {
        this.callbacks.onMicError?.('AudioContext non disponibile.');
        return false;
      }
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      // ScriptProcessorNode remains the most reliable cross-browser PCM capture on iOS Safari
      const processor = ctx.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (this.disposed || this.micMuted || !this.isReady || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
          return;
        }

        const inputChannel = event.inputBuffer.getChannelData(0);
        const rms = computeAudioRms(inputChannel);

        // Local barge-in: cut queued 24kHz AI audio immediately when the user speaks over it
        const now = Date.now();
        if (
          this.aiSpeaking &&
          rms > LOCAL_BARGE_IN_RMS_THRESHOLD &&
          now - this.lastBargeInAt > LOCAL_BARGE_IN_COOLDOWN_MS
        ) {
          this.lastBargeInAt = now;
          this.interruptPlayback();
          this.callbacks.onInterrupted?.();
        }

        const resampled = downsampleFloat32(inputChannel, ctx.sampleRate, LIVE_INPUT_SAMPLE_RATE);
        const pcmBase64 = float32ToPcm16Base64(resampled);
        try {
          this.ws.send(
            JSON.stringify({
              type: 'realtimeInput',
              audio: {
                data: pcmBase64,
                mimeType: `audio/pcm;rate=${LIVE_INPUT_SAMPLE_RATE}`,
              },
            }),
          );
        } catch {
          // ignore closing socket
        }
      };

      // Route through a silent gain node so iOS Safari keeps firing onaudioprocess without mic echo
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      this.micSource = source;
      this.micProcessor = processor;
      return true;
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.callbacks.onMicError?.('Permesso microfono negato. Usa la tastiera o concedi accesso su Safari.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.callbacks.onMicError?.('Nessun microfono rilevato · usa la tastiera.');
      } else {
        this.callbacks.onMicError?.(
          err instanceof Error ? err.message : 'Impossibile attivare il microfono live.',
        );
      }
      return false;
    }
  }

  private startVideoLoop(): void {
    this.stopVideoLoop();
    if (this.disposed) return;

    this.videoTimer = setInterval(() => {
      if (this.disposed || !this.isReady || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const video = this.getVideoEl?.();
      if (!video || video.readyState < 2 || video.videoWidth < 64 || video.videoHeight < 64) {
        return;
      }

      if (!this.probeCanvas) {
        this.probeCanvas = document.createElement('canvas');
        this.probeCanvas.width = CENTER_LAPLACIAN_GRID_SIZE;
        this.probeCanvas.height = CENTER_LAPLACIAN_GRID_SIZE;
      }
      const pCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });
      if (!pCtx) return;

      const crop = computeCenterSquareCrop(video.videoWidth, video.videoHeight);
      pCtx.drawImage(
        video,
        crop.sx,
        crop.sy,
        crop.sw,
        crop.sh,
        0,
        0,
        CENTER_LAPLACIAN_GRID_SIZE,
        CENTER_LAPLACIAN_GRID_SIZE,
      );
      const sharpGatePassed = isFrameSharp(this.probeCanvas);
      const imgData = pCtx.getImageData(
        0,
        0,
        CENTER_LAPLACIAN_GRID_SIZE,
        CENTER_LAPLACIAN_GRID_SIZE,
      );
      const sharpness = evaluateFrameSharpness(
        imgData.data,
        CENTER_LAPLACIAN_GRID_SIZE,
        CENTER_LAPLACIAN_GRID_SIZE,
      );

      if (sharpness.reason !== this.lastSharpnessIssue) {
        this.lastSharpnessIssue = sharpness.reason;
        this.callbacks.onSharpnessChange?.(sharpness.reason, sharpness.laplacianVariance);
      }

      if (!sharpGatePassed) {
        if (this.lastSharpnessIssue !== 'motion_blur') {
          this.lastSharpnessIssue = 'motion_blur';
          this.callbacks.onSharpnessChange?.('motion_blur', sharpness.laplacianVariance);
        }
        return;
      }

      const decision = this.frameGate.evaluate(sharpness, Date.now());
      if (!decision.send) return;

      if (!this.sendCanvas) {
        this.sendCanvas = document.createElement('canvas');
        this.sendCanvas.width = LIVE_VIDEO_SIZE;
        this.sendCanvas.height = LIVE_VIDEO_SIZE;
      }
      const sCtx = this.sendCanvas.getContext('2d');
      if (!sCtx) return;

      sCtx.drawImage(
        video,
        crop.sx,
        crop.sy,
        crop.sw,
        crop.sh,
        0,
        0,
        LIVE_VIDEO_SIZE,
        LIVE_VIDEO_SIZE,
      );
      const dataUrl = this.sendCanvas.toDataURL('image/jpeg', LIVE_VIDEO_JPEG_QUALITY);
      const base64 = dataUrl.split(',')[1] || '';
      if (!base64) return;

      try {
        this.ws.send(
          JSON.stringify({
            type: 'realtimeInput',
            video: {
              data: base64,
              mimeType: 'image/jpeg',
            },
          }),
        );
        this.callbacks.onFrameSent?.({ dataUrl, base64 });
      } catch {
        // ignore closing socket
      }
    }, LIVE_VIDEO_PROBE_INTERVAL_MS);
  }

  private stopVideoLoop(): void {
    if (this.videoTimer) {
      clearInterval(this.videoTimer);
      this.videoTimer = null;
    }
  }

  private stopMicrophone(): void {
    if (this.micProcessor) {
      try {
        this.micProcessor.onaudioprocess = null;
        this.micProcessor.disconnect();
      } catch {
        // ignore
      }
      this.micProcessor = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  sendTextTurn(text: string): boolean {
    const clean = (text || '').trim();
    if (!clean || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isReady) {
      return false;
    }
    this.interruptPlayback();
    try {
      this.ws.send(JSON.stringify({ type: 'text', text: clean }));
      return true;
    } catch {
      return false;
    }
  }

  sendContextUpdate(text: string): boolean {
    const clean = (text || '').trim();
    if (!clean || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isReady) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify({ type: 'contextUpdate', text: clean }));
      return true;
    } catch {
      return false;
    }
  }

  disconnect(): void {
    this.disposed = true;
    this.isReady = false;
    this.stopVideoLoop();
    this.stopMicrophone();
    this.interruptPlayback();

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    if (this.inputAudioCtx && this.inputAudioCtx.state !== 'closed') {
      void this.inputAudioCtx.close().catch(() => {});
      this.inputAudioCtx = null;
    }
    if (this.outputAudioCtx && this.outputAudioCtx.state !== 'closed') {
      void this.outputAudioCtx.close().catch(() => {});
      this.outputAudioCtx = null;
    }
  }
}
