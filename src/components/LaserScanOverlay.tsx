import { useEffect, useMemo, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import type { ScannedElementRecord, SpatialAnchor } from '../types';
import {
  extractSobelEdgeCloud,
  formatScannedElementsPillText,
  formatSpatialMemoryPillText,
  getSpatialAnchorGlyph,
  mapBoxToScreen,
  projectSpatialAnchorToScreen,
  resolveArCategoryPalette,
  type ExtractedEdgeCloud,
} from '../utils/spatialEngine';

interface LaserScanOverlayProps {
  active: boolean;
  videoElement: HTMLVideoElement | null;
  staticPhotoUrl?: string | null;
  currentRoomName: string;
  totalRoomsCount: number;
  spatialAnchors: SpatialAnchor[];
  scannedElements?: Record<string, ScannedElementRecord>;
  currentHeadingDeg: number;
  currentPitchDeg: number;
  isProbingBackground: boolean;
  gyroPermissionState: 'idle' | 'granted' | 'denied' | 'unsupported';
  focusState?: 'sharp' | 'focusing' | 'idle';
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
  scannedElements = {},
  currentHeadingDeg,
  currentPitchDeg,
  isProbingBackground,
  gyroPermissionState,
  focusState = 'idle',
}: LaserScanOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const edgeCloudRef = useRef<ExtractedEdgeCloud>({ points: [], segments: [] });
  const headingRef = useRef<number>(currentHeadingDeg);
  const pitchRef = useRef<number>(currentPitchDeg);
  const videoRef = useRef<HTMLVideoElement | null>(videoElement);
  const staticImgRef = useRef<HTMLImageElement | null>(null);
  const lastSampleTsRef = useRef<number>(0);

  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [staticPhotoDims, setStaticPhotoDims] = useState<{ w: number; h: number } | null>(null);

  const roomScannedElements = useMemo(() => {
    const normRoom = (currentRoomName || 'stanza').trim().toLowerCase();
    return Object.values(scannedElements)
      .filter((el) => el.roomName.trim().toLowerCase() === normRoom)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, 8);
  }, [currentRoomName, scannedElements]);

  const roomScannedElementsRef = useRef<ScannedElementRecord[]>(roomScannedElements);

  useEffect(() => {
    roomScannedElementsRef.current = roomScannedElements;
  }, [roomScannedElements]);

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
      setStaticPhotoDims(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      staticImgRef.current = img;
      setStaticPhotoDims({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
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

  // 60fps real-time spatial LiDAR canvas loop:
  // Sobel edge lines + micro-point cloud + exact object-cover box_2d LiDAR corner brackets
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
      setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    window.addEventListener('resize', resize);

    const drawCornerBracketBox = (
      x: number,
      y: number,
      bw: number,
      bh: number,
      strokeHex: string,
      fillRgba: string,
      glowRgba: string,
      pulse: number,
    ) => {
      const corner = Math.max(12, Math.min(26, Math.min(bw, bh) * 0.24));
      ctx.save();
      // Subtle holographic tint inside detected object bounds
      ctx.fillStyle = fillRgba;
      ctx.fillRect(x, y, bw, bh);

      // Hairline dashed perimeter
      ctx.strokeStyle = strokeHex;
      ctx.globalAlpha = 0.26 + pulse * 0.14;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(x, y, bw, bh);
      ctx.setLineDash([]);

      // Luminous LiDAR corner brackets
      ctx.globalAlpha = 0.88 + pulse * 0.12;
      ctx.strokeStyle = strokeHex;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.shadowColor = glowRgba;
      ctx.shadowBlur = 10 + pulse * 6;

      ctx.beginPath();
      // Top-left
      ctx.moveTo(x, y + corner);
      ctx.lineTo(x, y);
      ctx.lineTo(x + corner, y);
      // Top-right
      ctx.moveTo(x + bw - corner, y);
      ctx.lineTo(x + bw, y);
      ctx.lineTo(x + bw, y + corner);
      // Bottom-left
      ctx.moveTo(x, y + bh - corner);
      ctx.lineTo(x, y + bh);
      ctx.lineTo(x + corner, y + bh);
      // Bottom-right
      ctx.moveTo(x + bw - corner, y + bh);
      ctx.lineTo(x + bw, y + bh);
      ctx.lineTo(x + bw, y + bh - corner);
      ctx.stroke();

      // Tiny center lock crosshair
      const cx = x + bw / 2;
      const cy = y + bh / 2;
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy);
      ctx.lineTo(cx + 5, cy);
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx, cy + 5);
      ctx.stroke();
      ctx.restore();
    };

    const drawFrame = (now: number) => {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;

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
      waveGrad.addColorStop(0.5, 'rgba(245, 158, 11, 0.14)');
      waveGrad.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = waveGrad;
      ctx.fillRect(0, sweepY - 36, w, 72);

      // Compute exact rendered media rectangle (object-cover for live video, object-contain for static photo)
      let drawX = 0;
      let drawY = 0;
      let drawW = w;
      let drawH = h;
      const staticImg = staticImgRef.current;
      const useStatic = Boolean(staticImg && staticImg.naturalWidth > 0 && staticImg.naturalHeight > 0);
      const mediaW = useStatic
        ? staticImg!.naturalWidth
        : vid && vid.videoWidth > 0
          ? vid.videoWidth
          : 0;
      const mediaH = useStatic
        ? staticImg!.naturalHeight
        : vid && vid.videoHeight > 0
          ? vid.videoHeight
          : 0;
      const fitMode: 'cover' | 'contain' = useStatic ? 'contain' : 'cover';

      if (mediaW > 0 && mediaH > 0) {
        const mappedFull = mapBoxToScreen(
          [0, 0, 1000, 1000],
          { videoWidth: mediaW, videoHeight: mediaH },
          { clientWidth: w, clientHeight: h },
          fitMode,
        );
        drawX = mappedFull.x;
        drawY = mappedFull.y;
        drawW = mappedFull.width;
        drawH = mappedFull.height;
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
          const alpha = Math.min(0.75, 0.24 + seg.strength * 0.28 + boost);

          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineWidth = 1.05 + seg.strength * 0.85;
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
          const r = 1.15 + pt.strength * 1.1 + nearWave * 1.15;
          const alpha = Math.min(0.88, 0.22 + pt.strength * 0.35 + nearWave * 0.25 + pulse * 0.08);

          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fillStyle =
            pt.orientation === 'v'
              ? `rgba(251, 191, 36, ${alpha.toFixed(2)})`
              : `rgba(52, 211, 153, ${alpha.toFixed(2)})`;
          ctx.fill();
        }
      }

      // 4. Exact box_2d futuristic LiDAR corner brackets (Amber elettrico / Azure idraulico-sanitari / Red criticità)
      const activeBoxes = roomScannedElementsRef.current;
      if (activeBoxes.length > 0 && mediaW > 0 && mediaH > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 4.2);
        for (const item of activeBoxes) {
          const mapped = mapBoxToScreen(
            item.box_2d,
            { videoWidth: mediaW, videoHeight: mediaH },
            { clientWidth: w, clientHeight: h },
            fitMode,
          );
          if (mapped.width < 12 || mapped.height < 12) continue;
          const palette = resolveArCategoryPalette(item.category, item.label);
          drawCornerBracketBox(
            mapped.x,
            mapped.y,
            mapped.width,
            mapped.height,
            palette.strokeHex,
            palette.fillRgba,
            palette.glowRgba,
            pulse,
          );
        }
      }

      // 5. Center precision spatial horizon brackets (ultra thin, unobtrusive)
      const cx = w / 2;
      const cy = h * 0.46;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 16, cy);
      ctx.lineTo(cx - 5, cy);
      ctx.moveTo(cx + 5, cy);
      ctx.lineTo(cx + 16, cy);
      ctx.moveTo(cx, cy - 16);
      ctx.lineTo(cx, cy - 5);
      ctx.moveTo(cx, cy + 5);
      ctx.lineTo(cx, cy + 16);
      ctx.stroke();

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active]);

  // Compute exact DOM badge positions mapped over live object-cover video or static object-contain photo
  const renderedArBoxes = useMemo(() => {
    const cW = viewportSize.w || containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 390);
    const cH = viewportSize.h || containerRef.current?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 844);
    const useStatic = Boolean(staticPhotoUrl && staticPhotoDims);
    const vW = useStatic
      ? staticPhotoDims!.w
      : videoElement && videoElement.videoWidth > 0
        ? videoElement.videoWidth
        : cW;
    const vH = useStatic
      ? staticPhotoDims!.h
      : videoElement && videoElement.videoHeight > 0
        ? videoElement.videoHeight
        : cH;
    const fitMode: 'cover' | 'contain' = useStatic ? 'contain' : 'cover';

    const badgeMaxW = 176;
    const badgeEstH = 40;
    const rawBoxes = roomScannedElements
      .map((item) => {
        const mapped = mapBoxToScreen(
          item.box_2d,
          { videoWidth: vW, videoHeight: vH },
          { clientWidth: cW, clientHeight: cH },
          fitMode,
        );
        const palette = resolveArCategoryPalette(item.category, item.label);
        const badgeLeft = Math.max(8, Math.min(cW - badgeMaxW - 8, mapped.x));
        const badgeTop =
          mapped.y >= 104 ? mapped.y - (badgeEstH + 6) : Math.min(cH - 220, mapped.y + 6);
        return { item, mapped, palette, badgeLeft, badgeTop };
      })
      .filter((entry) => entry.mapped.width >= 10 && entry.mapped.height >= 10);

    // Light vertical de-overlap so adjacent badges (e.g. Lavabo + Termosifone) stay crisp and readable
    const placed: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    const sorted = [...rawBoxes].sort((a, b) => a.badgeTop - b.badgeTop || a.badgeLeft - b.badgeLeft);
    for (const entry of sorted) {
      const w = badgeMaxW;
      let top = Math.max(88, Math.min(cH - 220, entry.badgeTop));
      const left = entry.badgeLeft;
      const right = left + w;
      for (let attempt = 0; attempt < 4; attempt++) {
        const hit = placed.find(
          (p) => left < p.right + 4 && right > p.left - 4 && top < p.bottom + 4 && top + badgeEstH > p.top - 4,
        );
        if (!hit) break;
        const above = hit.top - badgeEstH - 6;
        const below = hit.bottom + 6;
        if (below + badgeEstH <= cH - 180) {
          top = below;
        } else if (above >= 88) {
          top = above;
        } else {
          break;
        }
      }
      entry.badgeTop = top;
      placed.push({ left, right, top, bottom: top + badgeEstH });
    }

    return rawBoxes;
  }, [roomScannedElements, staticPhotoDims, staticPhotoUrl, videoElement, viewportSize]);

  // Fallback gyro-projected badges when no box_2d detections are active yet
  const projectedAnchors = useMemo(() => {
    if (renderedArBoxes.length > 0) return [];
    return spatialAnchors
      .map((anchor) => projectSpatialAnchorToScreen(anchor, currentHeadingDeg, currentPitchDeg))
      .filter((p) => p.visible);
  }, [renderedArBoxes.length, spatialAnchors, currentHeadingDeg, currentPitchDeg]);

  const memoryPillText = useMemo(() => {
    const arText = formatScannedElementsPillText(scannedElements);
    return arText || formatSpatialMemoryPillText(spatialAnchors);
  }, [scannedElements, spatialAnchors]);

  if (!active) return null;

  return (
    <>
      {/* 60fps Transparent Real-Time LiDAR Edge + Exact box_2d Corner Bracket Canvas */}
      <div
        ref={containerRef}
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

      {/* Exact Millimeter-Aligned Floating AR Badges (name + technical_spec) */}
      <div
        aria-hidden="true"
        data-testid="ar-boxes-layer"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {renderedArBoxes.map(({ item, mapped, palette, badgeLeft, badgeTop }) => (
          <div key={item.key}>
            <div
              data-testid="ar-precision-box"
              data-ar-category={item.isCritical ? 'critico' : item.category}
              data-ar-color={palette.strokeHex}
              className="pointer-events-none absolute"
              style={{
                left: `${mapped.x}px`,
                top: `${mapped.y}px`,
                width: `${mapped.width}px`,
                height: `${mapped.height}px`,
              }}
            />
            <div
              data-testid="ar-precision-badge"
              className={`pointer-events-none absolute max-w-[176px] rounded-lg border bg-zinc-950/90 px-2 py-1 shadow-lg backdrop-blur-md ${palette.badgeBorderClass}`}
              style={{ left: `${badgeLeft}px`, top: `${badgeTop}px` }}
            >
              <div className={`flex items-center gap-1.5 text-[10.5px] font-bold leading-tight ${palette.badgeTextClass}`}>
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${palette.accentDotClass}`} />
                <span className="truncate">{item.label}</span>
              </div>
              {item.technical_spec && (
                <p className="mt-0.5 truncate text-[9.5px] leading-tight text-zinc-300">
                  {item.technical_spec}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Fallback Gyro-Tracked 3D Floating Badges */}
      {projectedAnchors.length > 0 && (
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
      )}

      {/* Non-overlapping top status row: Room chip (left) + Fuoco Nitido / Memory Pill (right) */}
      <div
        data-hud-overlay="true"
        className="pointer-events-none absolute inset-x-3 top-[max(3.6rem,calc(env(safe-area-inset-top)+3.25rem))] z-20 flex flex-wrap items-center justify-between gap-1.5"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <div
            data-testid="spatial-room-chip"
            title={gyroPermissionState === 'denied' ? 'Bussola non attiva' : undefined}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-zinc-950/80 px-2.5 py-1 text-[10.5px] font-semibold text-zinc-100 backdrop-blur-xl whitespace-nowrap"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isProbingBackground ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <span>{currentRoomName}</span>
            {totalRoomsCount > 1 && (
              <span className="text-zinc-400">· {totalRoomsCount}</span>
            )}
          </div>

          {focusState !== 'idle' && (
            <div
              data-testid="focus-sharp-indicator"
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold backdrop-blur-xl whitespace-nowrap transition-colors duration-200 ${
                focusState === 'sharp'
                  ? 'border-emerald-400/50 bg-zinc-950/85 text-emerald-300'
                  : 'border-amber-400/45 bg-zinc-950/85 text-amber-200'
              }`}
            >
              <span aria-hidden="true">{focusState === 'sharp' ? '🎯' : '◎'}</span>
              <span>{focusState === 'sharp' ? 'Fuoco Nitido' : 'Messa a fuoco...'}</span>
            </div>
          )}
        </div>

        {(memoryPillText || isProbingBackground) && (
          <div
            data-testid="spatial-memory-pill"
            className="inline-flex min-w-0 max-w-[160px] items-center gap-1 rounded-full border border-emerald-500/35 bg-zinc-950/82 px-2 py-1 text-[10px] font-semibold text-emerald-200 backdrop-blur-xl"
          >
            <Radio
              className={`h-2.5 w-2.5 shrink-0 ${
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
