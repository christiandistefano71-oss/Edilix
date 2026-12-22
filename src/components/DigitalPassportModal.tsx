import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Award,
  Check,
  Copy,
  Download,
  FileDown,
  Loader2,
  MessageCircle,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { QuoteRecord } from '../types';
import { formatPassportSummary } from '../utils/quoteMath';
import { generatePassportPdfBlob } from '../utils/pdfExport';

interface DigitalPassportModalProps {
  isOpen: boolean;
  quote: QuoteRecord | null;
  companyName: string;
  companyVat?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyLogoDataUrl?: string;
  companySignatureDataUrl?: string;
  onUpdateQuote: (updated: QuoteRecord) => void;
  onClose: () => void;
}

const WARRANTY_OPTIONS = [12, 24, 60];

export function DigitalPassportModal({
  isOpen,
  quote,
  companyName,
  companyVat,
  companyAddress,
  companyPhone,
  companyLogoDataUrl,
  companySignatureDataUrl,
  onUpdateQuote,
  onClose,
}: DigitalPassportModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [exportedPdf, setExportedPdf] = useState<{ url: string; filename: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const warrantyMonths = quote?.garanziaMesi ?? 24;

  const passportSummary = useMemo(() => {
    if (!quote) return '';
    return formatPassportSummary(quote, companyName, warrantyMonths);
  }, [quote, companyName, warrantyMonths]);

  useEffect(() => {
    if (!isOpen || !passportSummary) return;
    let active = true;
    QRCode.toDataURL(passportSummary, {
      width: 240,
      margin: 1,
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, passportSummary]);

  useEffect(() => {
    return () => {
      if (exportedPdf?.url) {
        URL.revokeObjectURL(exportedPdf.url);
      }
    };
  }, [exportedPdf]);

  if (!isOpen || !quote) return null;

  const passportCode = `PASS-${quote.numeroPreventivo}`;

  const handleSetWarranty = (months: number) => {
    onUpdateQuote({
      ...quote,
      garanziaMesi: months,
      passaportoEmessoIl: quote.passaportoEmessoIl || new Date().toISOString(),
      aggiornatoIl: new Date().toISOString(),
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(passportSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleDownloadPdf = async () => {
    if (!quote) return;
    setIsGeneratingPdf(true);
    try {
      if (exportedPdf?.url) {
        URL.revokeObjectURL(exportedPdf.url);
      }
      const { blob, filename } = await generatePassportPdfBlob({
        quote,
        companyName,
        companyVat,
        companyAddress,
        companyPhone,
        companyLogoDataUrl,
        companySignatureDataUrl,
        qrDataUrl,
        warrantyMonths,
      });
      const blobUrl = URL.createObjectURL(blob);
      setExportedPdf({ url: blobUrl, filename });
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(passportSummary)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="passport-modal-title"
      data-testid="digital-passport-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-800 bg-[#18181b] p-5 shadow-2xl md:p-7">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-zinc-950">
              <Award className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-400">
                {passportCode} · Scheda Certificata Impianto
              </p>
              <h2 id="passport-modal-title" className="font-display text-xl font-bold text-zinc-100">
                Passaporto Digitale dell&apos;Impianto / Lavoro
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi Passaporto Digitale"
            className="rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Certificate Body: QR + Company + Warranty */}
        <div className="mt-5 grid gap-5 sm:grid-cols-12">
          <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800 bg-[#09090b] p-4 sm:col-span-5">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Code Passaporto ${passportCode}`}
                data-testid="passport-qr-img"
                className="h-40 w-40 rounded-lg bg-white p-2"
              />
            ) : (
              <div className="flex h-40 w-40 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900">
                <QrCode className="h-10 w-10 text-zinc-600" aria-hidden="true" />
              </div>
            )}
            <p className="mt-2.5 text-center font-mono text-[11px] text-zinc-400">
              Scansiona per verificare componenti installati e garanzia
            </p>
          </div>

          <div className="space-y-3.5 sm:col-span-7">
            <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-4 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Dati Intervento Certificati
              </p>
              <p className="font-display text-base font-bold text-zinc-100">{quote.titolo}</p>
              <p className="text-xs text-zinc-300">
                Esecutore: <strong className="text-zinc-100">{companyName}</strong>
                {companyVat ? ` (${companyVat})` : ''}
              </p>
              <p className="text-xs text-zinc-400">
                Cliente: {quote.clienteNome || 'Cliente privato'}
                {quote.clienteIndirizzo ? ` · ${quote.clienteIndirizzo}` : ''}
              </p>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Garanzia Lavori: {warrantyMonths} Mesi
                </span>
                <div className="flex items-center gap-1">
                  {WARRANTY_OPTIONS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSetWarranty(m)}
                      className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                        warrantyMonths === m
                          ? 'bg-emerald-500 text-zinc-950'
                          : 'bg-zinc-900 text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-emerald-200/80">
                Copertura per posa a regola d&apos;arte e materiali conformi installati in cantiere.
              </p>
            </div>
          </div>
        </div>

        {/* Before Photos ("Prima dei lavori") */}
        {quote.fotoUrls.length > 0 && (
          <div className="mt-5 rounded-xl border border-zinc-800 bg-[#09090b] p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2.5">
              Rilievi &ldquo;Prima dei lavori&rdquo; ({quote.fotoUrls.length})
            </p>
            <div className="grid grid-cols-3 gap-2.5 max-w-md">
              {quote.fotoUrls.slice(0, 3).map((url, idx) => (
                <div key={idx} className="aspect-[4/3] overflow-hidden rounded-lg border border-zinc-800">
                  <img
                    src={url}
                    alt={`Prima dei lavori ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Installed Materials */}
        <div className="mt-5 rounded-xl border border-zinc-800 bg-[#09090b] p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
            Elenco Esatto Materiali Installati ({quote.materiali.length})
          </p>
          {quote.materiali.length === 0 ? (
            <p className="text-xs text-zinc-500">Nessun materiale specificato.</p>
          ) : (
            <ul className="divide-y divide-zinc-800/80 text-xs">
              {quote.materiali.map((item, idx) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-zinc-200">
                  <span>
                    <span className="font-mono text-zinc-500 mr-2">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    {item.nome}
                  </span>
                  <span className="font-mono font-semibold text-amber-400 tabular-nums shrink-0">
                    {item.quantita} {item.unita}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {exportedPdf && (
          <div
            data-testid="passport-pdf-success"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200"
          >
            <span className="font-mono">{exportedPdf.filename} pronto</span>
            <a
              href={exportedPdf.url}
              download={exportedPdf.filename}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1 font-bold text-zinc-950"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Scarica PDF Passaporto
            </a>
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-800 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090b] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-500"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  Copiato
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copia Scheda
                </>
              )}
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-emerald-600/60 bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-900/50"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Invia al Cliente
            </a>
          </div>

          <button
            type="button"
            disabled={isGeneratingPdf}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-60"
          >
            {isGeneratingPdf ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Creazione PDF...
              </>
            ) : (
              <>
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Scarica Passaporto PDF
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
