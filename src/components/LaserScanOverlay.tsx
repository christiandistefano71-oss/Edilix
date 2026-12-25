import { AlertTriangle, Check, Compass } from 'lucide-react';
import {
  SCAN_360_SECTORS,
  getEstimatedWallPreviewLabel,
  getSpatialScanGuidanceText,
} from '../utils/scan360';

interface LaserScanOverlayProps {
  active: boolean;
  interventionLabel: string;
  currentRoomName?: string;
  totalRoomsCount?: number;
  totalFramesCaptured?: number;
  capturedSectorIndices: number[];
  currentHeadingDeg: number;
  isTooFast: boolean;
  gyroPermissionState: 'idle' | 'granted' | 'denied' | 'unsupported';
}

function buildSectorWedgePath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  centerDeg: number,
): string {
  const half = 20; // 40° visual wedge inside 45° slot leaving clean 5° gap
  const startRad = ((centerDeg - half - 90) * Math.PI) / 180;
  const endRad = ((centerDeg + half - 90) * Math.PI) / 180;

  const x1 = cx + rOuter * Math.cos(startRad);
  const y1 = cy + rOuter * Math.sin(startRad);
  const x2 = cx + rOuter * Math.cos(endRad);
  const y2 = cy + rOuter * Math.sin(endRad);
  const x3 = cx + rInner * Math.cos(endRad);
  const y3 = cy + rInner * Math.sin(endRad);
  const x4 = cx + rInner * Math.cos(startRad);
  const y4 = cy + rInner * Math.sin(startRad);

  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOuter} ${rOuter} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${rInner} ${rInner} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
}

export function LaserScanOverlay({
  active,
  interventionLabel,
  currentRoomName = 'Soggiorno',
  totalRoomsCount = 1,
  totalFramesCaptured,
  capturedSectorIndices,
  currentHeadingDeg,
  isTooFast,
  gyroPermissionState,
}: LaserScanOverlayProps) {
  if (!active) return null;

  const capturedSet = new Set(capturedSectorIndices);
  const capturedCount = capturedSet.size;
  const displayedFrames =
    typeof totalFramesCaptured === 'number' ? totalFramesCaptured : capturedCount;
  const hasCaptures = displayedFrames > 0;
  const isComplete = false;
  const guidanceText = getSpatialScanGuidanceText(
    currentRoomName,
    capturedCount,
    totalRoomsCount,
    isTooFast,
  );

  // Apple Measure-style corner pin unlock progression across the 8 sectors
  const leftCornerLocked = capturedCount >= 1;
  const rightCornerLocked = capturedCount >= 2;
  const wallNumber = Math.min(4, Math.floor(capturedCount / 2) + 1);
  const liveWallLabel = getEstimatedWallPreviewLabel(wallNumber, capturedCount);

  return (
    <>
      {/* 60fps Apple Measure Laser Grid, Floor-Wall Perimeter & Anchor Pins (pointer-events-none so 0ms tap passes through) */}
      <div
        aria-hidden="true"
        data-testid="lidar-laser-overlay"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {/* Subtle CAD perspective grid */}
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(245,158,11,0.3) 1px, transparent 1px), linear-gradient(to bottom, rgba(52,211,153,0.22) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage:
              'radial-gradient(ellipse 85% 65% at 50% 45%, rgba(0,0,0,0.95) 20%, transparent 90%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 85% 65% at 50% 45%, rgba(0,0,0,0.95) 20%, transparent 90%)',
          }}
        />

        {/* Sweeping vertical & horizontal LiDAR scan beams */}
        <div className="animate-laser-sweep-y absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-amber-400/90 to-transparent shadow-[0_0_14px_2px_rgba(245,158,11,0.6)]" />
        <div className="animate-laser-sweep-x absolute inset-y-0 left-0 w-[1.5px] bg-gradient-to-b from-transparent via-emerald-400/80 to-transparent shadow-[0_0_12px_2px_rgba(52,211,153,0.45)]" />

        {/* Apple Measure SVG Floor-Wall Perimeter + Vertical Corner Lines + Live Dimension Badges */}
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox="0 0 390 844"
          preserveAspectRatio="none"
        >
          {/* Left vertical wall-corner laser guide */}
          <line
            x1="64"
            y1="250"
            x2="64"
            y2="545"
            stroke={leftCornerLocked ? '#f59e0b' : 'rgba(245,158,11,0.4)'}
            strokeWidth="1.6"
            strokeDasharray="6 5"
          />
          {/* Right vertical wall-corner laser guide */}
          <line
            x1="326"
            y1="250"
            x2="326"
            y2="545"
            stroke={rightCornerLocked ? '#34d399' : 'rgba(245,158,11,0.4)'}
            strokeWidth="1.6"
            strokeDasharray="6 5"
          />
          {/* Floor-wall laser perimeter base line */}
          <line
            x1="18"
            y1="560"
            x2="64"
            y2="545"
            stroke="rgba(245,158,11,0.55)"
            strokeWidth="1.6"
            strokeDasharray="5 4"
          />
          <line
            x1="64"
            y1="545"
            x2="326"
            y2="545"
            stroke={isComplete ? '#34d399' : '#f59e0b'}
            strokeWidth="2.4"
            strokeDasharray="8 5"
          />
          <line
            x1="326"
            y1="545"
            x2="372"
            y2="560"
            stroke="rgba(245,158,11,0.55)"
            strokeWidth="1.6"
            strokeDasharray="5 4"
          />
          {/* Ceiling-wall subtle dashed line */}
          <line
            x1="64"
            y1="250"
            x2="326"
            y2="250"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="1.2"
            strokeDasharray="5 5"
          />

          {/* Glowing amber circular anchor pins locked onto room corners */}
          {[
            { cx: 64, cy: 545, locked: leftCornerLocked },
            { cx: 326, cy: 545, locked: rightCornerLocked },
            { cx: 64, cy: 250, locked: capturedCount >= 3 },
            { cx: 326, cy: 250, locked: capturedCount >= 4 },
          ].map((pin, idx) => (
            <g key={idx}>
              <circle
                cx={pin.cx}
                cy={pin.cy}
                r={pin.locked ? '10' : '7'}
                fill={pin.locked ? 'rgba(245,158,11,0.22)' : 'rgba(255,255,255,0.08)'}
                stroke={pin.locked ? '#f59e0b' : 'rgba(245,158,11,0.5)'}
                strokeWidth="1.5"
              />
              <circle
                cx={pin.cx}
                cy={pin.cy}
                r="3.2"
                fill={pin.locked ? '#fbbf24' : '#fde68a'}
              />
            </g>
          ))}
        </svg>

        {/* Floating Apple Measure Live Quote Pills */}
        <div
          data-testid="live-wall-measure-badge"
          className="absolute left-1/2 top-[62.5%] -translate-x-1/2 rounded-full border border-amber-400/60 bg-zinc-950/80 px-3 py-1 font-mono text-[11px] font-bold text-amber-300 shadow-lg backdrop-blur-md whitespace-nowrap"
        >
          {liveWallLabel}
        </div>
        <div
          data-testid="live-height-measure-badge"
          className="absolute left-4 top-[44%] -translate-y-1/2 rounded-full border border-white/20 bg-zinc-950/75 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-200 backdrop-blur-md whitespace-nowrap"
        >
          Altezza: ~2.70m
        </div>
      </div>

      {/* Top HUD Bar: Left Guidance / Speed Warning + Right 8-Sector 360° Compass Radar (ZERO manual shutter button!) */}
      <div
        data-hud-overlay="true"
        data-testid="guided-scan-radar"
        className="pointer-events-none absolute inset-x-0 top-[max(3.6rem,calc(env(safe-area-inset-top)+3.3rem))] z-20 mx-auto flex max-w-xl items-start justify-between gap-2.5 px-3"
      >
        {/* Left Guidance & Rotation Velocity Alert */}
        <div
          data-testid={isTooFast ? 'speed-warning-banner' : 'scan360-guidance-banner'}
          className={`min-w-0 flex-1 rounded-2xl border px-3 py-2.5 backdrop-blur-xl transition-colors duration-200 ${
            isTooFast
              ? 'border-red-500/80 bg-red-950/85 text-red-100'
              : isComplete
                ? 'border-emerald-500/60 bg-emerald-950/78 text-emerald-100'
                : 'border-amber-500/35 bg-zinc-950/78 text-zinc-100'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
            {isTooFast ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
            ) : isComplete ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <Compass className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            )}
            <span
              className={`truncate ${
                isTooFast ? 'text-red-300' : isComplete ? 'text-emerald-300' : 'text-amber-400'
              }`}
            >
              {isTooFast
                ? 'Velocità elevata'
                : `${currentRoomName} · ${totalRoomsCount} ${totalRoomsCount === 1 ? 'stanza' : 'stanze'} · ${interventionLabel}`}
            </span>
          </div>
          <p
            data-testid="guided-step-instruction"
            className="mt-0.5 text-[11.5px] font-medium leading-tight line-clamp-3"
          >
            {guidanceText}
          </p>
          {gyroPermissionState === 'denied' && !isComplete && (
            <p className="mt-1 text-[10px] text-amber-300/90">
              Sensore bussola bloccato da Safari: attiva &quot;Movimento e orientamento&quot; o ruota lentamente.
            </p>
          )}
        </div>

        {/* Right: 8-Sector 360° Compass Radar SVG */}
        <div
          data-testid="compass-radar-360"
          className="relative flex h-[78px] w-[78px] shrink-0 flex-col items-center justify-center rounded-2xl border border-white/15 bg-zinc-950/82 p-1 backdrop-blur-xl shadow-lg"
        >
          <svg viewBox="0 0 80 80" className="h-[68px] w-[68px]" aria-label="Radar Bussola 360 gradi">
            {/* Background ring */}
            <circle cx="40" cy="40" r="34" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <circle cx="40" cy="40" r="20" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="2 2" />

            {/* 8 Compass Sector Wedges */}
            {SCAN_360_SECTORS.map((sector) => {
              const isCaptured = capturedSet.has(sector.index);
              return (
                <path
                  key={sector.index}
                  data-testid={`radar-sector-${sector.index}`}
                  data-captured={isCaptured ? 'true' : 'false'}
                  d={buildSectorWedgePath(40, 40, 21, 33, sector.angleDeg)}
                  fill={isCaptured ? '#10b981' : 'rgba(255,255,255,0.12)'}
                  stroke={isCaptured ? '#34d399' : 'rgba(255,255,255,0.18)'}
                  strokeWidth="0.6"
                  className="transition-colors duration-200"
                />
              );
            })}

            {/* Live Heading Needle */}
            <g transform={`rotate(${currentHeadingDeg} 40 40)`}>
              <line x1="40" y1="40" x2="40" y2="10" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" />
              <circle cx="40" cy="10" r="2.2" fill="#fbbf24" />
            </g>

            {/* Cardinal N marker */}
            <text
              x="40"
              y="6"
              textAnchor="middle"
              fontFamily="ui-monospace, monospace"
              fontSize="6"
              fontWeight="800"
              fill="#fbbf24"
            >
              N
            </text>

            {/* Center real frame counter (zero fake percentages) */}
            <text
              data-testid="room-frames-count"
              x="40"
              y="39"
              textAnchor="middle"
              fontFamily="ui-monospace, monospace"
              fontSize="13"
              fontWeight="800"
              fill={hasCaptures ? '#34d399' : '#f4f4f5'}
            >
              {displayedFrames}
            </text>
            <text
              x="40"
              y="48"
              textAnchor="middle"
              fontFamily="ui-monospace, monospace"
              fontSize="5.5"
              fontWeight="700"
              fill="#a1a1aa"
            >
              {displayedFrames === 1 ? 'FOTO' : 'FOTO'}
            </text>
          </svg>
        </div>
      </div>
    </>
  );
}
