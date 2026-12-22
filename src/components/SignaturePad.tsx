import { useEffect, useRef, useState } from 'react';
import { Eraser, CheckCircle2, PenTool } from 'lucide-react';

interface SignaturePadProps {
  value?: string;
  signerName: string;
  signedAt?: string;
  title?: string;
  subtitle?: string;
  hideSignerName?: boolean;
  onSignerNameChange: (name: string) => void;
  onChange: (dataUrl: string | undefined) => void;
}

export function SignaturePad({
  value,
  signerName,
  signedAt,
  title = 'Accettazione e Firma Cliente',
  subtitle = 'Il cliente può firmare direttamente con dito o mouse per approvare lavori e importo.',
  hideSignerName = false,
  onSignerNameChange,
  onChange,
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasStrokeRef = useRef(Boolean(value));
  const [hasStroke, setHasStroke] = useState(Boolean(value));

  useEffect(() => {
    hasStrokeRef.current = Boolean(value);
    setHasStroke(Boolean(value));
  }, [value]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    const width = Math.max(Math.floor(rect.width), 300);
    const height = 160;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#f59e0b';

    ctx.clearRect(0, 0, width, height);

    if (value) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, width, height);
      };
      img.src = value;
    }
  }, [value]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
    hasStrokeRef.current = true;
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer capture release failures
    }
    if (hasStrokeRef.current) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    hasStrokeRef.current = false;
    setHasStroke(false);
    onChange(undefined);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-zinc-100">{title}</h3>
          <p className="text-xs text-zinc-400">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-xs font-medium">
          {hasStroke ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Firma acquisita
              {signedAt ? ` · ${new Date(signedAt).toLocaleDateString('it-IT')}` : ''}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-zinc-400">
              <PenTool className="h-4 w-4" aria-hidden="true" />
              In attesa di firma
            </span>
          )}
        </div>
      </div>

      <div className={`grid gap-4 ${hideSignerName ? 'justify-end' : 'md:grid-cols-[1fr_auto] md:items-end'}`}>
        {!hideSignerName && (
          <div>
            <label htmlFor="firma-cliente-nome" className="block text-xs font-medium text-zinc-400 mb-1.5">
              Nome e Cognome Firmatario
            </label>
            <input
              id="firma-cliente-nome"
              type="text"
              value={signerName}
              onChange={(e) => onSignerNameChange(e.target.value)}
              placeholder="Es. Mario Rossi"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
            />
          </div>
        )}
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-zinc-800 whitespace-nowrap shrink-0"
        >
          <Eraser className="h-4 w-4" aria-hidden="true" />
          Pulisci Firma
        </button>
      </div>

      <div className="relative overflow-hidden rounded-lg border border-dashed border-zinc-700 bg-[#09090b]">
        <canvas
          ref={canvasRef}
          data-testid="signature-canvas"
          aria-label="Riquadro firma digitale cliente"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block h-40 w-full cursor-crosshair touch-none"
        />
        {!hasStroke && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="text-xs font-medium text-zinc-600">
              Firma qui con il dito o con il mouse
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
