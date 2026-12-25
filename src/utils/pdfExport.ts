import { jsPDF } from 'jspdf';
import type { FiscalRegime, QuoteRecord } from '../types';
import {
  calculateMaterialLineTotal,
  calculateQuoteTotals,
  formatEuro,
  getFiscalRegimeLegalNotice,
  TECHNICAL_ESTIMATE_PDF_DISCLAIMER,
} from './quoteMath';
import { getSupplierDisplayLabel } from './suppliers';
import { renderFloorPlanSvgString } from './floorPlan';
import type { FloorPlan2D } from '../types';

export interface ExportQuotePdfParams {
  quote: QuoteRecord;
  companyName: string;
  companyVat?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyIban?: string;
  companyLogoDataUrl?: string;
  companySignatureDataUrl?: string;
  fiscalRegime?: FiscalRegime;
  customSupplierName?: string;
  watermarkFloorPlan?: boolean;
}

interface NormalizedPdfImage {
  dataUrl: string;
  width: number;
  height: number;
  format: 'PNG' | 'JPEG';
}

async function normalizeImageForPdf(
  src: string,
  preferPng = false,
): Promise<NormalizedPdfImage | null> {
  if (!src || typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxW = 900;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        if (!preferPng) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(img, 0, 0, width, height);
        const format = preferPng ? 'PNG' : 'JPEG';
        const dataUrl = canvas.toDataURL(preferPng ? 'image/png' : 'image/jpeg', 0.88);
        resolve({ dataUrl, width, height, format });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function rasterizeFloorPlanForPdf(
  plan: FloorPlan2D,
  watermark = false,
): Promise<NormalizedPdfImage | null> {
  if (typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const svgString = renderFloorPlanSvgString(plan, 'print', { watermark });
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
    const img = new Image();
    img.onload = () => {
      try {
        const width = 1120;
        const height = 760;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/png');
        resolve({ dataUrl, width, height, format: 'PNG' });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = svgUrl;
  });
}

function drawForgeEmblem(doc: jsPDF, x: number, y: number, size: number) {
  doc.setFillColor(245, 158, 11);
  doc.roundedRect(x, y, size, size, 2.5, 2.5, 'F');
  doc.setFillColor(24, 24, 27);
  // Stylized anvil silhouette inside emblem
  doc.rect(x + size * 0.2, y + size * 0.34, size * 0.6, size * 0.18, 'F');
  doc.rect(x + size * 0.36, y + size * 0.52, size * 0.28, size * 0.16, 'F');
  doc.rect(x + size * 0.26, y + size * 0.68, size * 0.48, size * 0.12, 'F');
}

export async function generateQuotePdfBlob(
  params: ExportQuotePdfParams,
): Promise<{ blob: Blob; filename: string }> {
  const {
    quote,
    companyName,
    companyVat,
    companyAddress,
    companyPhone,
    companyIban,
    companyLogoDataUrl,
    companySignatureDataUrl,
    fiscalRegime,
    customSupplierName,
    watermarkFloorPlan = false,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = 0;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // Top Amber Accent Bar
  doc.setFillColor(245, 158, 11);
  doc.rect(0, 0, pageWidth, 3.5, 'F');
  y = 13;

  // Header Left: Custom Company Logo OR EDILIX Emblem + Company Info
  let headerTextX = margin;
  if (companyLogoDataUrl) {
    const logoImg = await normalizeImageForPdf(companyLogoDataUrl, true);
    if (logoImg) {
      const boxH = 16;
      const aspect = logoImg.width / Math.max(1, logoImg.height);
      const drawW = Math.min(28, boxH * aspect);
      const drawH = drawW / aspect;
      doc.addImage(logoImg.dataUrl, logoImg.format, margin, y, drawW, drawH);
      headerTextX = margin + drawW + 4;
    } else {
      drawForgeEmblem(doc, margin, y, 13);
      headerTextX = margin + 17;
    }
  } else {
    drawForgeEmblem(doc, margin, y, 13);
    headerTextX = margin + 17;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(24, 24, 27);
  doc.text(companyName || 'Impresa Artigiana', headerTextX, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 82, 91);
  const subLines: string[] = [];
  if (companyVat) subLines.push(companyVat);
  if (companyAddress) subLines.push(companyAddress);
  if (companyPhone) subLines.push(`Tel: ${companyPhone}`);
  if (subLines.length === 0) subLines.push('Documento elaborato con EDILIX');
  doc.text(subLines.slice(0, 3), headerTextX, y + 10.5);

  // Header Right: Quote Number & Mode
  const modeTitle =
    quote.mode === 'diagnostica'
      ? 'REFERTO DIAGNOSTICO & PREVENTIVO'
      : quote.mode === 'pro_scan'
        ? 'PREVENTIVO PRO SCAN LIVE'
        : 'PREVENTIVO LAVORI';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(180, 83, 9);
  doc.text(modeTitle, pageWidth - margin, y + 3.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(24, 24, 27);
  doc.text(quote.numeroPreventivo, pageWidth - margin, y + 9.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 82, 91);
  doc.text(
    `Data: ${new Date(quote.creatoIl).toLocaleDateString('it-IT')}`,
    pageWidth - margin,
    y + 14.5,
    { align: 'right' },
  );

  y = Math.max(y + 22, 36);
  doc.setDrawColor(228, 228, 231);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Client & Work Info Box
  const supplierLabel = getSupplierDisplayLabel(
    quote.fornitorePreferito ?? 'Leroy Merlin',
    customSupplierName,
  );
  doc.setFillColor(244, 244, 245);
  doc.roundedRect(margin, y, contentWidth, 23, 2, 2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(113, 113, 122);
  doc.text('SPETT.LE CLIENTE', margin + 4, y + 5.5);
  doc.text('OGGETTO INTERVENTO', margin + contentWidth / 2 + 2, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(24, 24, 27);
  const clientLines = doc.splitTextToSize(
    quote.clienteNome || 'Cliente privato / da indicare',
    contentWidth / 2 - 8,
  );
  doc.text(clientLines[0], margin + 4, y + 11.5);

  const titleLines = doc.splitTextToSize(quote.titolo, contentWidth / 2 - 8);
  doc.text(titleLines[0], margin + contentWidth / 2 + 2, y + 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 82, 91);
  if (quote.clienteIndirizzo) {
    const addrLines = doc.splitTextToSize(quote.clienteIndirizzo, contentWidth / 2 - 8);
    doc.text(addrLines[0], margin + 4, y + 17.5);
  }
  doc.text(
    `Settore: ${quote.categoria} · Rif.: ${supplierLabel}`,
    margin + contentWidth / 2 + 2,
    y + 17.5,
  );
  y += 29;

  // Diagnostic Report Box if applicable
  if (quote.mode === 'diagnostica' && quote.diagnosi) {
    const diagText = `Causa probabile: ${quote.diagnosi.causaProbabile}  |  Sicurezza: ${quote.diagnosi.sicurezza}`;
    const wrappedDiag = doc.splitTextToSize(diagText, contentWidth - 8);
    const boxH = 12 + wrappedDiag.length * 4.2;
    ensureSpace(boxH + 4);
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(margin, y, contentWidth, boxH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(146, 64, 14);
    doc.text(
      `DIAGNOSTICA TECNICA — URGENZA: ${quote.diagnosi.livelloUrgenza.toUpperCase()}`,
      margin + 4,
      y + 6,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(39, 39, 42);
    doc.text(wrappedDiag, margin + 4, y + 11.5);
    y += boxH + 6;
  }

  // Analyzed Photos Row (up to 3)
  if (quote.fotoUrls.length > 0) {
    const photoTargets = quote.fotoUrls.slice(0, 3);
    const loadedPhotos = (
      await Promise.all(photoTargets.map((url) => normalizeImageForPdf(url, false)))
    ).filter((p): p is NormalizedPdfImage => p !== null);

    if (loadedPhotos.length > 0) {
      ensureSpace(46);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(113, 113, 122);
      doc.text(`RILIEVI FOTOGRAFICI ANALIZZATI (${loadedPhotos.length})`, margin, y + 3);
      y += 6;

      const gap = 4;
      const thumbW = (contentWidth - gap * 2) / 3;
      const thumbH = 34;

      loadedPhotos.forEach((photo, idx) => {
        const px = margin + idx * (thumbW + gap);
        doc.setDrawColor(212, 212, 216);
        doc.rect(px, y, thumbW, thumbH);
        doc.addImage(photo.dataUrl, photo.format, px + 0.5, y + 0.5, thumbW - 1, thumbH - 1);
      });
      y += thumbH + 7;
    }
  }

  // Quoted Architectural 2D Floor Plan (when available from PRO SCAN)
  if (quote.planimetria) {
    const planImg = await rasterizeFloorPlanForPdf(quote.planimetria, watermarkFloorPlan);
    if (planImg) {
      const drawW = Math.min(contentWidth, 148);
      const drawH = (drawW * planImg.height) / Math.max(1, planImg.width);
      ensureSpace(drawH + 14);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(113, 113, 122);
      doc.text(
        `PLANIMETRIA 2D QUOTATA (${quote.planimetria.areaMq.toFixed(2)} m² · Perimetro ${quote.planimetria.perimeterMl.toFixed(2)} ml · Pareti nette ${quote.planimetria.wallSurfaceMq.toFixed(1)} m²)`,
        margin,
        y + 3,
      );
      y += 5.5;
      const drawX = margin + (contentWidth - drawW) / 2;
      doc.setDrawColor(212, 212, 216);
      doc.rect(drawX, y, drawW, drawH);
      doc.addImage(planImg.dataUrl, planImg.format, drawX + 0.5, y + 0.5, drawW - 1, drawH - 1);
      y += drawH + 7;
    }
  }

  // Materials Table Header
  ensureSpace(22);
  doc.setFillColor(24, 24, 27);
  doc.rect(margin, y, contentWidth, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('Descrizione Materiale / Ricambio', margin + 3, y + 5.7);
  doc.text('Q.tà', margin + 108, y + 5.7, { align: 'right' });
  doc.text('Unità', margin + 122, y + 5.7, { align: 'center' });
  doc.text('Prezzo Unit.', margin + 150, y + 5.7, { align: 'right' });
  doc.text('Importo', pageWidth - margin - 3, y + 5.7, { align: 'right' });
  y += 9;

  if (quote.materiali.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(113, 113, 122);
    doc.text('Nessun materiale specificato in elenco.', margin + 3, y + 6);
    y += 10;
  } else {
    quote.materiali.forEach((item, index) => {
      const nameLines = doc.splitTextToSize(item.nome, 86);
      const rowH = Math.max(8, nameLines.length * 4.4 + 3.5);
      ensureSpace(rowH + 2);

      if (index % 2 === 1) {
        doc.setFillColor(250, 250, 250);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(228, 228, 231);
      doc.line(margin, y + rowH, pageWidth - margin, y + rowH);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(24, 24, 27);
      doc.text(nameLines, margin + 3, y + 5.2);
      doc.text(String(item.quantita), margin + 108, y + 5.2, { align: 'right' });
      doc.text(item.unita, margin + 122, y + 5.2, { align: 'center' });
      doc.text(formatEuro(item.prezzoUnitario), margin + 150, y + 5.2, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(formatEuro(calculateMaterialLineTotal(item)), pageWidth - margin - 3, y + 5.2, {
        align: 'right',
      });
      y += rowH;
    });
  }

  y += 7;

  // Totals Summary Box
  const totals = calculateQuoteTotals(quote);
  ensureSpace(48);
  const summaryW = 86;
  const summaryX = pageWidth - margin - summaryW;

  const summaryRows: Array<{ label: string; value: string; accent?: boolean }> = [
    {
      label: `Materiali (incl. ricarico ${quote.ricaricoPercentuale}%)`,
      value: formatEuro(totals.materialiConRicarico),
    },
    {
      label: `Manodopera (${quote.oreManodopera}h × ${formatEuro(quote.tariffaOraria)})`,
      value: formatEuro(totals.subtotaleManodopera),
    },
  ];
  if (totals.importoSconto > 0) {
    summaryRows.push({
      label: `Sconto cliente (${quote.scontoPercentuale}%)`,
      value: `-${formatEuro(totals.importoSconto)}`,
      accent: true,
    });
  }
  summaryRows.push({ label: 'Imponibile', value: formatEuro(totals.imponibile) });
  summaryRows.push({ label: `IVA (${quote.aliquotaIva}%)`, value: formatEuro(totals.importoIva) });

  summaryRows.forEach((row) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(row.accent ? 5 : 82, row.accent ? 150 : 82, row.accent ? 105 : 91);
    doc.text(row.label, summaryX, y);
    doc.setFont('helvetica', 'bold');
    doc.text(row.value, pageWidth - margin, y, { align: 'right' });
    y += 5.5;
  });

  // Grand Total Highlight Bar
  y += 1.5;
  doc.setFillColor(245, 158, 11);
  doc.roundedRect(summaryX - 3, y, summaryW + 3, 10, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(24, 24, 27);
  doc.text('TOTALE PREVENTIVO', summaryX, y + 6.6);
  doc.text(formatEuro(totals.totaleFinale), pageWidth - margin - 2, y + 6.6, { align: 'right' });
  y += 15;

  // Legal Notice for Forfettario / Agevolato
  const legalNotice = getFiscalRegimeLegalNotice(quote.aliquotaIva, fiscalRegime);
  if (legalNotice) {
    const legalLines = doc.splitTextToSize(legalNotice, contentWidth);
    ensureSpace(legalLines.length * 4.5 + 4);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(82, 82, 91);
    doc.text(legalLines, margin, y);
    y += legalLines.length * 4.2 + 4;
  }

  // Technical Notes & IBAN
  if (quote.noteTecniche.trim() || companyIban) {
    const noteContent = [
      quote.noteTecniche.trim(),
      companyIban ? `Coordinate Bancarie per Bonifico (IBAN): ${companyIban}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const noteLines = doc.splitTextToSize(noteContent, contentWidth);
    ensureSpace(noteLines.length * 4.3 + 12);
    doc.setDrawColor(228, 228, 231);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(82, 82, 91);
    doc.text('NOTE TECNICHE, CONDIZIONI & PAGAMENTO', margin, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(39, 39, 42);
    doc.text(noteLines, margin, y);
    y += noteLines.length * 4.3 + 6;
  }

  // Signatures Block (Artisan Default Signature + Client Digital Signature)
  ensureSpace(36);
  doc.setDrawColor(212, 212, 216);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  const sigLeftX = margin;
  const sigRightX = margin + contentWidth / 2 + 6;
  const sigWidth = contentWidth / 2 - 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  doc.text('TIMBRO / FIRMA ESECUTORE', sigLeftX, y);
  doc.text('FIRMA PER ACCETTAZIONE CLIENTE', sigRightX, y);

  const artisanSig = companySignatureDataUrl
    ? await normalizeImageForPdf(companySignatureDataUrl, true)
    : null;
  const clientSig = quote.firmaDataUrl
    ? await normalizeImageForPdf(quote.firmaDataUrl, true)
    : null;

  if (artisanSig) {
    const aspect = artisanSig.width / Math.max(1, artisanSig.height);
    const drawH = 14;
    const drawW = Math.min(sigWidth - 4, drawH * aspect);
    doc.addImage(artisanSig.dataUrl, artisanSig.format, sigLeftX, y + 2, drawW, drawH);
  }

  if (clientSig) {
    const aspect = clientSig.width / Math.max(1, clientSig.height);
    const drawH = 14;
    const drawW = Math.min(sigWidth - 4, drawH * aspect);
    doc.addImage(clientSig.dataUrl, clientSig.format, sigRightX, y + 2, drawW, drawH);
  }

  const lineY = y + 19;
  doc.setDrawColor(161, 161, 170);
  doc.line(sigLeftX, lineY, sigLeftX + sigWidth, lineY);
  doc.line(sigRightX, lineY, sigRightX + sigWidth, lineY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(39, 39, 42);
  doc.text(companyName || 'Impresa Artigiana', sigLeftX, lineY + 4.5);

  const clientSigCaption = quote.firmaDataUrl
    ? `${quote.firmaClienteNome || quote.clienteNome || 'Firmato digitalmente'}${
        quote.firmatoIl ? ` · ${new Date(quote.firmatoIl).toLocaleDateString('it-IT')}` : ''
      }`
    : 'Data e firma cliente';
  doc.text(clientSigCaption, sigRightX, lineY + 4.5);

  const disclaimerLines = doc.splitTextToSize(TECHNICAL_ESTIMATE_PDF_DISCLAIMER, contentWidth);
  const disclaimerY = Math.max(lineY + 11, pageHeight - 14);
  doc.setDrawColor(228, 228, 231);
  doc.line(margin, disclaimerY - 3.5, pageWidth - margin, disclaimerY - 3.5);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  doc.setTextColor(113, 113, 122);
  doc.text(disclaimerLines, pageWidth / 2, disclaimerY, { align: 'center' });

  const blob = doc.output('blob');
  const safeNum = (quote.numeroPreventivo || 'EDILIX').replace(/[^A-Za-z0-9_-]/g, '_');
  const filename = `EDILIX_${safeNum}.pdf`;
  return { blob, filename };
}

export interface ExportPassportPdfParams {
  quote: QuoteRecord;
  companyName: string;
  companyVat?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyLogoDataUrl?: string;
  companySignatureDataUrl?: string;
  qrDataUrl?: string;
  warrantyMonths: number;
}

export async function generatePassportPdfBlob(
  params: ExportPassportPdfParams,
): Promise<{ blob: Blob; filename: string }> {
  const {
    quote,
    companyName,
    companyVat,
    companyAddress,
    companyPhone,
    companyLogoDataUrl,
    companySignatureDataUrl,
    qrDataUrl,
    warrantyMonths,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = 14;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // Top Amber + Emerald Accent Bar
  doc.setFillColor(245, 158, 11);
  doc.rect(0, 0, pageWidth, 4, 'F');

  // Left: Company Logo or Emblem
  let textX = margin;
  if (companyLogoDataUrl) {
    const logoImg = await normalizeImageForPdf(companyLogoDataUrl, true);
    if (logoImg) {
      const aspect = logoImg.width / Math.max(1, logoImg.height);
      const drawW = Math.min(26, 15 * aspect);
      doc.addImage(logoImg.dataUrl, logoImg.format, margin, y, drawW, drawW / aspect);
      textX = margin + drawW + 4;
    } else {
      drawForgeEmblem(doc, margin, y, 13);
      textX = margin + 17;
    }
  } else {
    drawForgeEmblem(doc, margin, y, 13);
    textX = margin + 17;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(180, 83, 9);
  doc.text("PASSAPORTO DIGITALE DELL'IMPIANTO / LAVORO", textX, y + 3.5);

  doc.setFontSize(14);
  doc.setTextColor(24, 24, 27);
  doc.text(companyName || 'Impresa Artigiana', textX, y + 9.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(82, 82, 91);
  const sub = [companyVat, companyAddress, companyPhone ? `Tel: ${companyPhone}` : '']
    .filter(Boolean)
    .join(' · ');
  if (sub) {
    doc.text(doc.splitTextToSize(sub, 108), textX, y + 14.5);
  }

  // Right: Scannable QR Code
  if (qrDataUrl) {
    const qrImg = await normalizeImageForPdf(qrDataUrl, true);
    if (qrImg) {
      doc.setDrawColor(228, 228, 231);
      doc.rect(pageWidth - margin - 28, y - 1, 28, 28);
      doc.addImage(qrImg.dataUrl, qrImg.format, pageWidth - margin - 27, y, 26, 26);
    }
  }

  y += 32;
  doc.setDrawColor(228, 228, 231);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Certification Info + Warranty Badge
  doc.setFillColor(244, 244, 245);
  doc.roundedRect(margin, y, contentWidth, 24, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text(`CERTIFICATO PASS-${quote.numeroPreventivo}`, margin + 4, y + 6);
  doc.text(`GARANZIA CERTIFICATA: ${warrantyMonths} MESI`, pageWidth - margin - 4, y + 6, {
    align: 'right',
  });

  doc.setFontSize(11);
  doc.setTextColor(24, 24, 27);
  doc.text(doc.splitTextToSize(quote.titolo, contentWidth - 10)[0], margin + 4, y + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(63, 63, 70);
  const clientRow = `Cliente: ${quote.clienteNome || 'Da indicare'}  |  Cantiere: ${
    quote.clienteIndirizzo || 'Da indicare'
  }  |  Data: ${new Date(quote.creatoIl).toLocaleDateString('it-IT')}`;
  doc.text(doc.splitTextToSize(clientRow, contentWidth - 8)[0], margin + 4, y + 19);
  y += 30;

  // Before Photos ("Prima dei lavori")
  if (quote.fotoUrls.length > 0) {
    const loadedPhotos = (
      await Promise.all(quote.fotoUrls.slice(0, 3).map((url) => normalizeImageForPdf(url, false)))
    ).filter((p): p is NormalizedPdfImage => p !== null);

    if (loadedPhotos.length > 0) {
      ensureSpace(46);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(113, 113, 122);
      doc.text('DOCUMENTAZIONE FOTOGRAFICA "PRIMA DEI LAVORI"', margin, y + 3);
      y += 6;
      const gap = 4;
      const thumbW = (contentWidth - gap * 2) / 3;
      const thumbH = 34;
      loadedPhotos.forEach((p, idx) => {
        const px = margin + idx * (thumbW + gap);
        doc.setDrawColor(212, 212, 216);
        doc.rect(px, y, thumbW, thumbH);
        doc.addImage(p.dataUrl, p.format, px + 0.5, y + 0.5, thumbW - 1, thumbH - 1);
      });
      y += thumbH + 7;
    }
  }

  // Installed Materials List
  ensureSpace(20);
  doc.setFillColor(24, 24, 27);
  doc.rect(margin, y, contentWidth, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('Cod.', margin + 3, y + 5.7);
  doc.text('Materiale / Componente Installato', margin + 22, y + 5.7);
  doc.text('Quantità Installata', pageWidth - margin - 3, y + 5.7, { align: 'right' });
  y += 9;

  quote.materiali.forEach((item, index) => {
    const lines = doc.splitTextToSize(item.nome, 120);
    const rowH = Math.max(8, lines.length * 4.4 + 3.2);
    ensureSpace(rowH + 2);
    if (index % 2 === 1) {
      doc.setFillColor(250, 250, 250);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }
    doc.setDrawColor(228, 228, 231);
    doc.line(margin, y + rowH, pageWidth - margin, y + rowH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(82, 82, 91);
    doc.text(`MAT-${String(index + 1).padStart(2, '0')}`, margin + 3, y + 5.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(24, 24, 27);
    doc.text(lines, margin + 22, y + 5.2);
    doc.setFont('helvetica', 'bold');
    doc.text(`${item.quantita} ${item.unita}`, pageWidth - margin - 3, y + 5.2, { align: 'right' });
    y += rowH;
  });

  y += 10;
  ensureSpace(34);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91);
  doc.text('TIMBRO E FIRMA INSTALLATORE CERTIFICATO', margin, y);
  if (companySignatureDataUrl) {
    const sigImg = await normalizeImageForPdf(companySignatureDataUrl, true);
    if (sigImg) {
      const aspect = sigImg.width / Math.max(1, sigImg.height);
      doc.addImage(sigImg.dataUrl, sigImg.format, margin, y + 2, Math.min(58, 14 * aspect), 14);
    }
  }
  doc.line(margin, y + 19, margin + 75, y + 19);
  doc.setFont('helvetica', 'normal');
  doc.text(companyName || 'Impresa Artigiana', margin, y + 23.5);

  const passportDisclaimerLines = doc.splitTextToSize(
    TECHNICAL_ESTIMATE_PDF_DISCLAIMER,
    contentWidth,
  );
  const passportDisclaimerY = Math.max(y + 30, pageHeight - 14);
  doc.setDrawColor(228, 228, 231);
  doc.line(margin, passportDisclaimerY - 3.5, pageWidth - margin, passportDisclaimerY - 3.5);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  doc.setTextColor(113, 113, 122);
  doc.text(passportDisclaimerLines, pageWidth / 2, passportDisclaimerY, { align: 'center' });

  const blob = doc.output('blob');
  const safeNum = (quote.numeroPreventivo || 'EDILIX').replace(/[^A-Za-z0-9_-]/g, '_');
  return { blob, filename: `PASSAPORTO_${safeNum}.pdf` };
}
