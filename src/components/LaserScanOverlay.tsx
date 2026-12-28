import { useEffect, useMemo, useRef } from 'react';
import { Radio } from 'lucide-react';
import type { SpatialAnchor } from '../types';
import {
  extractSobelEdgeCloud,
  formatSpatialMemoryPillText,
  getSpatialAnchorGlyph,
  projectSpatialAnchorToScreen,
  type ExtractedEdgeCloud,
} from '../utils/spatialEngine';

interface LaserScanOverlayProps {
  active: boolean;
  videoElement: HTMLVideoElement | null;
  staticPhotoUrl?: string | null;
  currentRoomName: string;
  totalRoomsCount: number;
  spatialAnchors: SpatialAnchor[];
  currentHeadingDeg: number;
  currentPitchDeg: number;
  isProbingBackground: boolean;
  gyroPermissionState: 'idle' | 'granted' | 'denied' | 'unsupported';
}

const SAMPLE_WIDTH = 96;
const SAMPLE_HEIGHT = 128;

export function LaserScanOverlay({
  active,
  videoElement,
  staticPhotoUrl,
  currentRoomName,
  totalRoomsCount,
  spatialAnchors,
  currentHeadingDeg,
  currentPitchDeg,
  isProbingBackground,
  gyroPermissionState,
}: LaserScanOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const edgeCloudRef = useRef<ExtractedEdgeCloud>({ points: [], segments: [] });
  const headingRef = useRef<number>(currentHeadingDeg);
  const pitchRef = useRef<number>(currentPitchDeg);
  const videoRef = useRef<HTMLVideoElement | null>(videoElement);
  const staticImgRef = useRef<HTMLImageElement | null>(null);
  const lastSampleTsRef = useRef<number>(0);

  useEffect(() => {
    headingRef.current = currentHeadingDeg;
  }, [currentHeadingDeg]);

  useEffect(() => {
    pitchRef.current = currentPitchDeg;
  }, [currentPitchDeg]);

  useEffect(() => {
    videoRef.current = videoElement;
  }, [videoElement]);

  // Decode static photo once if photo fallback is active
  useEffect(() => {
    if (!staticPhotoUrl) {
      staticImgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      staticImgRef.current = img;
      // Extract initial edges from loaded photo immediately
      const sampler = samplerCanvasRef.current ?? document.createElement('canvas');
      samplerCanvasRef.current = sampler;
      sampler.width = SAMPLE_WIDTH;
      sampler.height = SAMPLE_HEIGHT;
      const sctx = sampler.getContext('2d', { willReadFrequently: true });
      if (!sctx) return;
      sctx.drawImage(img, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const data = sctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
      edgeCloudRef.current = extractSobelEdgeCloud(data, SAMPLE_WIDTH, SAMPLE_HEIGHT, 44, 170);
    };
    img.src = staticPhotoUrl;
  }, [staticPhotoUrl]);

  // 60fps real-time spatial LiDAR canvas loop: Sobel edge lines + glowing depth micro-points
  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!samplerCanvasRef.current) {
      samplerCanvasRef.current = document.createElement('canvas');
      samplerCanvasRef.current.width = SAMPLE_WIDTH;
      samplerCanvasRef.current.height = SAMPLE_HEIGHT;
    }
    const sampler = samplerCanvasRef.current;
    const sctx = sampler.getContext('2d', { willReadFrequently: true });

    let rafId = 0;
    const startTs = performance.now();

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = parent.clientWidth || window.innerWidth;
      const h = parent.clientHeight || window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    window.addEventListener('resize', resize);

    const drawFrame = (now: number) => {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;

      // Sample real video frames at ~12Hz for smooth low-power edge detection
      const vid = videoRef.current;
      if (
        sctx &&
        vid &&
        vid.readyState >= 2 &&
        vid.videoWidth > 0 &&
        vid.videoHeight > 0 &&
        now - lastSampleTsRef.current >= 82
      ) {
        lastSampleTsRef.current = now;
        try {
          sctx.drawImage(vid, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
          const pixels = sctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
          edgeCloudRef.current = extractSobelEdgeCloud(
            pixels,
            SAMPLE_WIDTH,
            SAMPLE_HEIGHT,
            46,
            165,
          );
        } catch {
          // ignore tainted frame errors gracefully
        }
      }

      ctx.clearRect(0, 0, w, h);

      const elapsedSec = (now - startTs) / 1000;
      const sweepY = ((elapsedSec * 0.28) % 1) * h;

      // 1. Subtle breathing spatial scan wave line
      const waveGrad = ctx.createLinearGradient(0, sweepY - 36, 0, sweepY + 36);
      waveGrad.addColorStop(0, 'rgba(52, 211, 153, 0)');
      waveGrad.addColorStop(0.5, 'rgba(245, 158, 11, 0.16)');
      waveGrad.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = waveGrad;
      ctx.fillRect(0, sweepY - 36, w, 72);

      // Compute exact rendered media rectangle (object-cover for live video, object-contain for static photo)
      let drawX = 0;
      let drawY = 0;
      let drawW = w;
      let drawH = h;
      const vidForBounds = videoRef.current;
      const staticImg = staticImgRef.current;
      if (staticImg && staticImg.naturalWidth > 0 && staticImg.naturalHeight > 0) {
        const scale = Math.min(w / staticImg.naturalWidth, h / staticImg.naturalHeight);
        drawW = staticImg.naturalWidth * scale;
        drawH = staticImg.naturalHeight * scale;
        drawX = (w - drawW) / 2;
        drawY = (h - drawH) / 2;
      } else if (vidForBounds && vidForBounds.videoWidth > 0 && vidForBounds.videoHeight > 0) {
        const scale = Math.max(w / vidForBounds.videoWidth, h / vidForBounds.videoHeight);
        drawW = vidForBounds.videoWidth * scale;
        drawH = vidForBounds.videoHeight * scale;
        drawX = (w - drawW) / 2;
        drawY = (h - drawH) / 2;
      }

      const cloud = edgeCloudRef.current;

      // 2. Real detected edge laser segments (thin amber vertical + emerald horizontal)
      if (cloud.segments.length > 0) {
        ctx.lineCap = 'round';
        for (const seg of cloud.segments) {
          const x1 = drawX + seg.x1 * drawW;
          const y1 = drawY + seg.y1 * drawH;
          const x2 = drawX + seg.x2 * drawW;
          const y2 = drawY + seg.y2 * drawH;
          const distToWave = Math.abs((y1 + y2) / 2 - sweepY);
          const boost = distToWave < 90 ? 0.35 * (1 - distToWave / 90) : 0;
          const alpha = Math.min(0.9, 0.34 + seg.strength * 0.34 + boost);

          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineWidth = 1.2 + seg.strength * 1.0;
          ctx.strokeStyle =
            seg.orientation === 'v'
              ? `rgba(245, 158, 11, ${alpha.toFixed(2)})`
              : `rgba(52, 211, 153, ${alpha.toFixed(2)})`;
          ctx.stroke();
        }
      }

      // 3. LiDAR micro-point cloud along real structural edges
      if (cloud.points.length > 0) {
        for (let i = 0; i < cloud.points.length; i++) {
          const pt = cloud.points[i];
          const px = drawX + pt.x * drawW;
          const py = drawY + pt.y * drawH;
          const distToWave = Math.abs(py - sweepY);
          const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 4 + i * 0.7);
          const nearWave = distToWave < 75 ? 1 - distToWave / 75 : 0;
          const r = 1.3 + pt.strength * 1.25 + nearWave * 1.3;
          const alpha = Math.min(0.96, 0.32 + pt.strength * 0.4 + nearWave * 0.28 + pulse * 0.08);

          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fillStyle =
            pt.orientation === 'v'
              ? `rgba(251, 191, 36, ${alpha.toFixed(2)})`
              : `rgba(52, 211, 153, ${alpha.toFixed(2)})`;
          ctx.fill();
        }
      } else {
        // Minimal ambient spatial reticle dots when camera surface is flat/empty
        const driftX = (headingRef.current % 36) - 18;
        const driftY = Math.max(-18, Math.min(18, pitchRef.current * 0.4));
        const cols = 7;
        const rows = 9;
        for (let r = 1; r < rows; r++) {
          for (let c = 1; c < cols; c++) {
            const px = (c / cols) * w + driftX;
            const py = (r / rows) * h + driftY;
            const distToWave = Math.abs(py - sweepY);
            const near = distToWave < 95 ? 1 - distToWave / 95 : 0;
            ctx.beginPath();
            ctx.arc(px, py, 1.0 + near * 1.4, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(245, 158, 11, ${(0.14 + near * 0.45).toFixed(2)})`;
            ctx.fill();
          }
        }
      }

      // 4. Center precision spatial horizon brackets (ultra thin, unobtrusive)
      const cx = w / 2;
      const cy = h * 0.46;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx - 18, cy);
      ctx.lineTo(cx - 6, cy);
      ctx.moveTo(cx + 6, cy);
      ctx.lineTo(cx + 18, cy);
      ctx.moveTo(cx, cy - 18);
      ctx.lineTo(cx, cy - 6);
      ctx.moveTo(cx, cy + 6);
      ctx.lineTo(cx, cy + 18);
      ctx.stroke();

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active]);

  const projectedAnchors = useMemo(() => {
    return spatialAnchors
      .map((anchor) =>
        projectSpatialAnchorToScreen(anchor, currentHeadingDeg, currentPitchDeg),
      )
      .filter((p) => p.visible);
  }, [spatialAnchors, currentHeadingDeg, currentPitchDeg]);

  const memoryPillText = useMemo(
    () => formatSpatialMemoryPillText(spatialAnchors),
    [spatialAnchors],
  );

  if (!active) return null;

  return (
    <>
      {/* 60fps Transparent Real-Time LiDAR Edge & Micro-Point Cloud Canvas */}
      <div
        aria-hidden="true"
        data-testid="lidar-laser-overlay"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          data-testid="spatial-lidar-canvas"
          className="h-full w-full"
        />
      </div>

      {/* Gyro + Optical World-Locked Floating 3D Badges */}
      <div
        aria-hidden="true"
        data-testid="spatial-anchors-layer"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {projectedAnchors.map((item) => {
          const isWater = item.anchor.type === 'punto_acqua';
          const isElec =
            item.anchor.type === 'scatoletta' || item.anchor.type === 'quadro_elettrico';
          const badgeColors = isWater
            ? 'border-sky-400/80 bg-zinc-950/88 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.28)]'
            : isElec
              ? 'border-amber-400/85 bg-zinc-950/88 text-amber-200 shadow-[0_0_18px_rgba(245,158,11,0.3)]'
              : 'border-emerald-400/85 bg-zinc-950/88 text-emerald-200 shadow-[0_0_18px_rgba(52,211,153,0.28)]';
          const dotColor = isWater
            ? 'bg-sky-400'
            : isElec
              ? 'bg-amber-400'
              : 'bg-emerald-400';

          return (
            <div
              key={item.anchor.id}
              data-testid="spatial-floating-badge"
              className="absolute -translate-x-1/2 -translate-y-1/2 transition-opacity duration-150"
              style={{
                left: `${item.xPct}%`,
                top: `${item.yPct}%`,
                opacity: Math.max(0.25, item.edgeWeight),
              }}
            >
              <div className="flex flex-col items-center">
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold backdrop-blur-md whitespace-nowrap ${badgeColors}`}
                >
                  <span aria-hidden="true">{getSpatialAnchorGlyph(item.anchor.type)}</span>
                  <span>{item.anchor.label}</span>
                </div>
                <div className="h-3 w-[1.5px] bg-white/60" />
                <span className={`h-2.5 w-2.5 rounded-full ring-2 ring-white/80 ${dotColor}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Non-overlapping top status row: Room chip (left) + Silent Spatial Memory Pill (right) */}
      <div
        data-hud-overlay="true"
        className="pointer-events-none absolute inset-x-3 top-[max(3.6rem,calc(env(safe-area-inset-top)+3.25rem))] z-20 flex items-center justify-between gap-2"
      >
        <div
          data-testid="spatial-room-chip"
          title={gyroPermissionState === 'denied' ? 'Bussola non attiva' : undefined}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-zinc-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-100 backdrop-blur-xl whitespace-nowrap"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isProbingBackground ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'
            }`}
            aria-hidden="true"
          />
          <span>{currentRoomName}</span>
          {totalRoomsCount > 1 && (
            <span className="text-zinc-400">· {totalRoomsCount}</span>
          )}
        </div>

        {(memoryPillText || isProbingBackground) && (
          <div
            data-testid="spatial-memory-pill"
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-emerald-500/35 bg-zinc-950/82 px-2.5 py-1.5 text-[10.5px] font-semibold text-emerald-200 backdrop-blur-xl"
          >
            <Radio
              className={`h-3 w-3 shrink-0 ${
                isProbingBackground ? 'animate-pulse text-emerald-400' : 'text-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="truncate whitespace-nowrap">
              {memoryPillText || 'Scansione live'}
            </span>
          </div>
        )}
      </div>
    </>
  );
}
