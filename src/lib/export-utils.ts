import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { renderPdfFirstPageToDataUrl } from './pdf-renderer.ts';
import { computeCostingTemplate, CostingTemplateData } from './costing-template.ts';
import {
  AYNGARAN_COMPANY_PROFILE,
  computeAccessoryPoTotals,
  DEFAULT_PO_DECLARATION,
  formatDateDdMmYyyy,
  formatPrintedTimestamp,
  getDefaultDocumentTitle,
  resolveQtyHeaderLabel,
  type PoDocumentMeta,
  type PoLineItem,
} from './po-templates.ts';

const LOGO_URL = '/assets/aistudio/ayngaran_logo_1bf2023c.jpeg';
let cachedLogoDataUrl: string | null | undefined = undefined;
let logoLoadPromise: Promise<string | null> | null = null;

function loadCircularLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) return Promise.resolve(cachedLogoDataUrl);
  if (logoLoadPromise) return logoLoadPromise;
  logoLoadPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cachedLogoDataUrl = null;
          resolve(null);
          return;
        }
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);
        cachedLogoDataUrl = canvas.toDataURL('image/png');
        resolve(cachedLogoDataUrl);
      } catch {
        cachedLogoDataUrl = null;
        resolve(null);
      }
    };
    img.onerror = () => {
      cachedLogoDataUrl = null;
      resolve(null);
    };
    img.src = LOGO_URL;
  });
  return logoLoadPromise;
}

// Kick off background preload so PDF exports have the logo ready immediately
if (typeof window !== 'undefined') {
  void loadCircularLogoDataUrl();
}

function drawPdfHeader(
  doc: jsPDF,
  bannerHeight: number,
  subtitleText: string,
  titleSize: number,
  logoDataUrl: string | null,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 34, 61);
  doc.rect(0, 0, pageWidth, bannerHeight, 'F');

  let textX = 14;
  if (logoDataUrl) {
    try {
      const logoSize = bannerHeight - 8;
      doc.addImage(logoDataUrl, 'PNG', 12, 4, logoSize, logoSize);
      textX = 34;
    } catch {
      textX = 14;
    }
  }
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(titleSize);
  doc.text('AYNGARAN APPARELS', textX, bannerHeight * 0.45);
  doc.setFontSize(8.5);
  doc.text(subtitleText, textX, bannerHeight * 0.74);
}

export function exportToCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escapeCell = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(',')),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportTableToPdf(
  title: string,
  subtitle: string,
  columns: string[],
  rows: Array<Array<string | number>>,
  filename: string,
) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF({ orientation: rows[0]?.length > 6 ? 'landscape' : 'portrait' });
  drawPdfHeader(
    doc,
    24,
    'Garment Manufacturing ERP · Tiruppur, Tamil Nadu, India',
    14,
    logoDataUrl,
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.text(title, 14, 35);
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`${subtitle} · Generated ${new Date().toLocaleDateString('en-IN')}`, 14, 41);

  autoTable(doc, {
    startY: 46,
    head: [columns],
    body: rows,
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 34, 61], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export async function exportOrderSheetPdf(order: {
  orderNo: string;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  description: string;
  category: string;
  fabricComposition: string;
  gsm: number;
  colour: string;
  sizeRatio: string;
  orderQty: number;
  unitPrice: number;
  currency: string;
  deliveryDate: string;
  shipmentDate: string;
  status: string;
  merchandiserName: string;
  notes: string;
  items?: Array<{ styleNumber: string; colour: string; size: string; qty: number; unitPrice: number }>;
}) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF();
  drawPdfHeader(
    doc,
    28,
    'ORDER CONFIRMATION & PRODUCTION SHEET · TIRUPPUR, TAMIL NADU',
    15,
    logoDataUrl,
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.text(`Order No: ${order.orderNo}`, 14, 39);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Status: ${order.status}  |  Buyer PO: ${order.buyerPoNumber || '—'}  |  Date: ${new Date().toLocaleDateString('en-IN')}`, 14, 45);

  autoTable(doc, {
    startY: 51,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42] },
    body: [
      ['Buyer', order.buyerName, 'Style Number', order.styleNumber],
      ['Description', order.description || '—', 'Category', order.category],
      ['Fabric', order.fabricComposition || '—', 'GSM', String(order.gsm)],
      ['Colour', order.colour, 'Size Ratio', order.sizeRatio],
      ['Order Qty', `${order.orderQty.toLocaleString()} pcs`, 'Unit Price', `${order.currency} ${order.unitPrice}`],
      ['Total Value', `${order.currency} ${(order.orderQty * order.unitPrice).toLocaleString()}`, 'Merchandiser', order.merchandiserName || '—'],
      ['Delivery Date', order.deliveryDate || '—', 'Shipment Date', order.shipmentDate || '—'],
    ],
  });

  if (order.items && order.items.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Colour & Size Breakdown', 14, finalY + 10);
    autoTable(doc, {
      startY: finalY + 14,
      head: [['Style', 'Colour', 'Size', 'Quantity', 'Unit Price']],
      body: order.items.map((it) => [it.styleNumber, it.colour, it.size, it.qty, `${order.currency} ${it.unitPrice}`]),
      headStyles: { fillColor: [15, 34, 61], textColor: 255 },
      styles: { fontSize: 8.5 },
    });
  }

  if (order.notes) {
    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${order.notes}`, 14, lastY + 12, { maxWidth: 180 });
  }

  doc.save(`${order.orderNo}_OrderSheet.pdf`);
}

export async function exportPurchaseOrderPdf(po: {
  poNumber: string;
  prNumber?: string;
  department: string;
  category: string;
  orderNo: string;
  buyerPoNumber?: string;
  styleNumber?: string;
  supplierName: string;
  supplierAddress?: string;
  supplierCity?: string;
  supplierGst?: string;
  supplierContact?: string;
  supplierPhone?: string;
  supplierEmail?: string;
  supplierPaymentTerms?: string;
  subtotal: number;
  taxPct: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  status: string;
  expectedDelivery: string;
  approvedBy?: string;
  notes?: string;
  createdAt?: string;
  poMeta?: PoDocumentMeta;
  items: PoLineItem[];
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 10;
  const contentW = pageWidth - marginX * 2; // 190mm
  const meta: PoDocumentMeta = po.poMeta ?? {};
  const title = (meta.documentTitle || getDefaultDocumentTitle(po.department, po.category)).toUpperCase();
  const poDateStr = formatDateDdMmYyyy(meta.poDate || po.createdAt || new Date()) || '';
  const deliveryDateStr = formatDateDdMmYyyy(po.expectedDelivery) || '';
  const deliveryToName = meta.deliveryToName || AYNGARAN_COMPANY_PROFILE.deliveryToName;
  const deliveryToAddress = meta.deliveryToAddress || AYNGARAN_COMPANY_PROFILE.deliveryToAddress;
  const declaration = meta.declarationText?.trim() || DEFAULT_PO_DECLARATION;
  const qtyHeader = resolveQtyHeaderLabel(po.items, meta);

  const totals = computeAccessoryPoTotals({
    items: po.items,
    defaultTaxPct: po.taxPct,
    supplierGst: po.supplierGst,
    gstMode: meta.gstMode ?? 'AUTO',
    autoRoundOff: Boolean(meta.autoRoundOff),
    manualRoundOff: Number(meta.roundOff ?? 0),
    currency: po.currency || 'INR',
  });

  // Centered bold underlined title above outer box
  doc.setTextColor(0, 0, 0);
  doc.setFont('times', 'bold');
  doc.setFontSize(11.5);
  const titleY = 12.5;
  doc.text(title, pageWidth / 2, titleY, { align: 'center' });
  const titleW = doc.getTextWidth(title);
  doc.setLineWidth(0.35);
  doc.line(pageWidth / 2 - titleW / 2, titleY + 0.8, pageWidth / 2 + titleW / 2, titleY + 0.8);

  const boxTop = 15.5;
  const boxBottom = pageHeight - 17; // 280mm
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.4);
  doc.rect(marginX, boxTop, contentW, boxBottom - boxTop);

  // Row 1: Company Header (left 112mm) | PO Meta (right 78mm)
  const r1H = 31;
  const r1SplitX = marginX + 112;
  doc.setLineWidth(0.28);
  doc.line(marginX, boxTop + r1H, marginX + contentW, boxTop + r1H);
  doc.line(r1SplitX, boxTop, r1SplitX, boxTop + r1H);

  doc.setFont('times', 'bold');
  doc.setFontSize(17.5);
  doc.text(AYNGARAN_COMPANY_PROFILE.name, marginX + 2.5, boxTop + 7.2);
  doc.setFont('times', 'normal');
  doc.setFontSize(9.2);
  doc.text(`${AYNGARAN_COMPANY_PROFILE.tagline} ${AYNGARAN_COMPANY_PROFILE.addressLine1}`, marginX + 2.5, boxTop + 12.2);
  doc.text(AYNGARAN_COMPANY_PROFILE.addressLine2, marginX + 2.5, boxTop + 16.5);
  doc.text(`Phone No : ${AYNGARAN_COMPANY_PROFILE.phone}`, marginX + 2.5, boxTop + 20.8);
  doc.text(`Mail Id : ${AYNGARAN_COMPANY_PROFILE.email}`, marginX + 2.5, boxTop + 25.0);
  doc.setFont('times', 'bold');
  doc.text(`GST No.: ${AYNGARAN_COMPANY_PROFILE.gstNo}`, marginX + 2.5, boxTop + 29.1);

  doc.setFontSize(9.6);
  doc.setFont('times', 'bold');
  doc.text(`PO No.: ${po.poNumber || ''}`, r1SplitX + 3, boxTop + 7.5);
  doc.text(`PO Date.: ${poDateStr}`, r1SplitX + 3, boxTop + 17.0);
  doc.text(`Delivery Date.: ${deliveryDateStr}`, r1SplitX + 3, boxTop + 26.5);

  // Row 2: To (Supplier, left 99mm) | Delivery To (right 91mm)
  const r2Top = boxTop + r1H;
  const r2H = 26;
  const r2SplitX = marginX + 99;
  doc.line(marginX, r2Top + r2H, marginX + contentW, r2Top + r2H);
  doc.line(r2SplitX, r2Top, r2SplitX, r2Top + r2H);

  doc.setFont('times', 'bold');
  doc.setFontSize(9.3);
  doc.text('To', marginX + 2.5, r2Top + 4.5);
  doc.setFontSize(10.5);
  doc.text((po.supplierName || '').toUpperCase(), marginX + 2.5, r2Top + 9.2, { maxWidth: 94 });
  doc.setFont('times', 'normal');
  doc.setFontSize(8.8);
  const supAddr = [po.supplierAddress, po.supplierCity].filter(Boolean).join('\n');
  if (supAddr) {
    doc.text(supAddr, marginX + 2.5, r2Top + 13.6, { maxWidth: 94 });
  }
  doc.setFont('times', 'bold');
  doc.setFontSize(9.0);
  doc.text(`GST IN : ${po.supplierGst || ''}`, marginX + 2.5, r2Top + 24.0);

  doc.setFont('times', 'bold');
  doc.setFontSize(9.3);
  doc.text('Delivery To', r2SplitX + 3, r2Top + 4.5);
  doc.setFontSize(10.2);
  doc.text(deliveryToName.toUpperCase(), r2SplitX + 3, r2Top + 9.2, { maxWidth: 85 });
  doc.setFont('times', 'normal');
  doc.setFontSize(9.0);
  doc.text(deliveryToAddress, r2SplitX + 3, r2Top + 14.0, { maxWidth: 85 });

  // Fixed footer heights
  const declRowH = 42;
  const wordsRowH = 24;
  const totalRowH = 7;
  const declTop = boxBottom - declRowH;
  const wordsTop = declTop - wordsRowH;
  const totalTop = wordsTop - totalRowH;

  // Row 3: 9-Column Items Table with continuous vertical borders down to totalTop
  const tableTop = r2Top + r2H;
  const headerH = 6.8;
  // Columns sum to 190mm
  const colWidths = [9.5, 41.5, 34, 19, 17, 20.5, 15.5, 12, 21];
  const colXs: number[] = [marginX];
  for (let i = 0; i < colWidths.length; i += 1) {
    colXs.push(colXs[i] + colWidths[i]);
  }
  const colHeaders = ['SNo', 'Order / Style', 'Item Description', 'Color', 'Size', qtyHeader, 'Rate', 'GST %', 'Amount'];

  // Header divider line + vertical borders down through total row
  doc.line(marginX, tableTop + headerH, marginX + contentW, tableTop + headerH);
  for (let i = 1; i < colWidths.length; i += 1) {
    doc.line(colXs[i], tableTop, colXs[i], totalTop + (i === 5 || i === 8 ? totalRowH : 0));
  }
  // Ensure vertical lines around Total qty and Total amount
  doc.line(colXs[5], totalTop, colXs[5], totalTop + totalRowH);
  doc.line(colXs[6], totalTop, colXs[6], totalTop + totalRowH);
  doc.line(colXs[8], totalTop, colXs[8], totalTop + totalRowH);

  doc.setFont('times', 'bold');
  doc.setFontSize(8.7);
  colHeaders.forEach((lbl, idx) => {
    const rightAlign = idx >= 5;
    if (rightAlign) {
      doc.text(lbl, colXs[idx + 1] - 1.5, tableTop + 4.7, { align: 'right' });
    } else {
      doc.text(lbl, colXs[idx] + 1.5, tableTop + 4.7);
    }
  });

  // Render rows (auto-adds overflow page if extraordinarily long)
  let cursorY = tableTop + headerH + 4.2;
  doc.setFont('times', 'normal');
  doc.setFontSize(8.7);
  const lineH = 3.8;

  po.items.forEach((it, idx) => {
    const fallbackOrderStyle = [po.buyerPoNumber || (po.orderNo !== 'General' ? po.orderNo : ''), po.styleNumber]
      .filter(Boolean)
      .join(' - ');
    const orderStyleText = (it.orderStyle ?? '').trim() || fallbackOrderStyle;
    const itemDesc =
      it.spec && it.spec.trim() && it.spec.trim() !== (it.size || '').trim()
        ? `${it.item}\n${it.spec}`
        : it.item;
    const orderLines = doc.splitTextToSize(orderStyleText || '', colWidths[1] - 2.5);
    const itemLines = doc.splitTextToSize(itemDesc || '', colWidths[2] - 2.5);
    const colorLines = doc.splitTextToSize(it.colour || '', colWidths[3] - 2.5);
    const sizeLines = doc.splitTextToSize(it.size || '', colWidths[4] - 2.5);
    const maxLines = Math.max(1, orderLines.length, itemLines.length, colorLines.length, sizeLines.length);
    const rowNeededH = maxLines * lineH + 2.2;

    if (cursorY + rowNeededH > totalTop - 1.5) {
      doc.addPage();
      cursorY = 18;
      doc.setFont('times', 'bold');
      doc.text(`${title} (Contd.) — PO No.: ${po.poNumber}`, marginX, 12);
      doc.setFont('times', 'normal');
    }

    const rowAmt = Number((Number(it.qty || 0) * Number(it.rate || 0)).toFixed(2));
    const rowGst =
      it.gstPct !== undefined && it.gstPct !== null && String(it.gstPct) !== ''
        ? Number(it.gstPct)
        : po.taxPct;

    doc.text(String(idx + 1), colXs[0] + 1.5, cursorY);
    if (orderLines.length) doc.text(orderLines, colXs[1] + 1.3, cursorY);
    if (itemLines.length) doc.text(itemLines, colXs[2] + 1.3, cursorY);
    if (colorLines.length) doc.text(colorLines, colXs[3] + 1.3, cursorY);
    if (sizeLines.length) doc.text(sizeLines, colXs[4] + 1.3, cursorY);
    if (Number(it.qty || 0) > 0) {
      const qtyStr = Number.isInteger(Number(it.qty)) ? String(it.qty) : Number(it.qty).toFixed(2);
      doc.text(qtyStr, colXs[6] - 1.5, cursorY, { align: 'right' });
    }
    if (Number(it.rate || 0) > 0) {
      doc.text(Number(it.rate).toFixed(2), colXs[7] - 1.5, cursorY, { align: 'right' });
    }
    if (rowGst > 0) {
      doc.text(String(rowGst), colXs[8] - 1.5, cursorY, { align: 'right' });
    }
    if (rowAmt > 0) {
      doc.text(rowAmt.toFixed(2), colXs[9] - 1.5, cursorY, { align: 'right' });
    }
    cursorY += rowNeededH;
  });

  // Total row
  doc.line(marginX, totalTop, marginX + contentW, totalTop);
  doc.line(marginX, wordsTop, marginX + contentW, wordsTop);
  doc.setFont('times', 'bold');
  doc.setFontSize(9.1);
  doc.text('Total :', colXs[5] - 3, totalTop + 4.8, { align: 'right' });
  if (totals.totalQty > 0) {
    const tqStr = Number.isInteger(totals.totalQty) ? String(totals.totalQty) : totals.totalQty.toFixed(2);
    doc.text(tqStr, colXs[6] - 1.5, totalTop + 4.8, { align: 'right' });
  }
  if (totals.subtotal > 0) {
    doc.text(totals.subtotal.toFixed(2), colXs[9] - 1.5, totalTop + 4.8, { align: 'right' });
  }

  // Row 4: Amount in Words (left 118mm) | GST & Net Amount (right 72mm)
  const wordsSplitX = marginX + 118;
  doc.line(wordsSplitX, wordsTop, wordsSplitX, declTop);
  doc.line(marginX, declTop, marginX + contentW, declTop);

  doc.setFont('times', 'bold');
  doc.setFontSize(9.2);
  doc.text('Amount in Words', marginX + 2.5, wordsTop + 5.2);
  doc.setFontSize(8.8);
  if (totals.netAmount > 0) {
    doc.text(totals.amountInWords, marginX + 2.5, wordsTop + 12.2, { maxWidth: 112 });
  }

  const taxRightX = marginX + contentW - 2.5;
  const taxLabelX = wordsSplitX + 2.5;
  const fmtComma = (v: number) =>
    v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  doc.setFont('times', 'bold');
  doc.setFontSize(9.2);
  if (totals.isInterState) {
    doc.text('IGST Amount :', taxLabelX, wordsTop + 7.2);
    doc.text(fmtComma(totals.igstAmount), taxRightX, wordsTop + 7.2, { align: 'right' });
  } else {
    doc.text('CGST Amount :', taxLabelX, wordsTop + 5.8);
    doc.text(fmtComma(totals.cgstAmount), taxRightX, wordsTop + 5.8, { align: 'right' });
    doc.text('SGST Amount :', taxLabelX, wordsTop + 11.2);
    doc.text(fmtComma(totals.sgstAmount), taxRightX, wordsTop + 11.2, { align: 'right' });
  }
  doc.text('Round Off :', taxLabelX, wordsTop + 16.4);
  if (Math.abs(totals.roundOff) >= 0.005) {
    doc.text(fmtComma(totals.roundOff), taxRightX, wordsTop + 16.4, { align: 'right' });
  }
  doc.line(wordsSplitX, wordsTop + 18.2, marginX + contentW, wordsTop + 18.2);
  doc.setFontSize(10.0);
  doc.text('Net Amount :', taxLabelX, wordsTop + 22.4);
  if (totals.netAmount > 0) {
    doc.text(totals.netAmount.toFixed(2), taxRightX, wordsTop + 22.4, { align: 'right' });
  }

  // Row 5: Declaration (left 78mm) | For AYNGARAN APPARELS + 3 Signatories (right 112mm)
  const declSplitX = marginX + 78;
  doc.line(declSplitX, declTop, declSplitX, boxBottom);

  doc.setFont('times', 'bold');
  doc.setFontSize(9.2);
  doc.text('Declaration:', marginX + 2.5, declTop + 5.2);
  const dW = doc.getTextWidth('Declaration:');
  doc.line(marginX + 2.5, declTop + 5.8, marginX + 2.5 + dW, declTop + 5.8);

  doc.setFont('times', 'normal');
  doc.setFontSize(8.2);
  const declLines = doc.splitTextToSize(declaration, 73);
  doc.text(declLines, marginX + 2.5, declTop + 10.5, { lineHeightFactor: 1.28 });

  doc.setFont('times', 'bold');
  doc.setFontSize(10.2);
  doc.text(`For ${AYNGARAN_COMPANY_PROFILE.name}`, marginX + contentW - 2.5, declTop + 6.2, { align: 'right' });

  doc.setFont('times', 'normal');
  doc.setFontSize(8.8);
  const sigNameY = declTop + 17.5;
  const sigLabelY = boxBottom - 3.5;
  if (meta.preparedByName) {
    doc.text(meta.preparedByName.toUpperCase(), declSplitX + 3, sigNameY);
  }
  if (meta.verifiedByName) {
    doc.text(meta.verifiedByName.toUpperCase(), declSplitX + 56, sigNameY, { align: 'center' });
  }
  const authName = meta.authorisedByName || po.approvedBy || '';
  if (authName) {
    doc.text(authName.toUpperCase(), marginX + contentW - 3, sigNameY, { align: 'right' });
  }
  doc.setFont('times', 'bold');
  doc.setFontSize(9.0);
  doc.text('Prepared By', declSplitX + 3, sigLabelY);
  doc.text('Verified By', declSplitX + 56, sigLabelY, { align: 'center' });
  doc.text('Authorised Signatory', marginX + contentW - 3, sigLabelY, { align: 'right' });

  // Printed timestamp below outer box
  doc.setFont('times', 'normal');
  doc.setFontSize(8.8);
  doc.text(`Printed on : ${formatPrintedTimestamp()}`, marginX, boxBottom + 5.2);

  doc.save(`${(po.poNumber || 'ACCESSORY_PO').replace(/[^a-zA-Z0-9_-]/g, '_')}_FinalPO.pdf`);
}

export async function exportCostingSheetPdf(sheet: {
  styleNumber: string;
  versionNo: number;
  orderNo?: string;
  currency: string;
  orderQty: number;
  status: string;
  fabricItems: Array<{
    fabricType: string;
    composition?: string;
    gsm?: number;
    width?: string;
    consumption: number;
    wastagePct: number;
    rate: number;
  }>;
  trimsItems: Array<{ name: string; qty: number; rate: number }>;
  printingItems: Array<{ name: string; qty: number; rate: number }>;
  manufacturingItems: Array<{ stage: string; rate: number }>;
  otherCosts: Array<{ stage: string; rate: number }>;
  fabricTotal: number;
  trimsTotal: number;
  printingTotal: number;
  manufacturingTotal: number;
  otherTotal: number;
  costPerGarment: number;
  profitMarginPct: number;
  sellingPrice: number;
  fobPrice: number;
  orderTotalValue: number;
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
  cadImageDataUrl?: string;
  cadImageName?: string;
  cadImages?: Array<{ label: string; dataUrl: string; name?: string }>;
  techpackName?: string;
}) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const cur = sheet.currency || 'INR';
  const fmt = (n: number) => `${cur} ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  drawPdfHeader(
    doc,
    28,
    'GARMENT COSTING SHEET · TIRUPPUR, TAMIL NADU, INDIA',
    15,
    logoDataUrl,
  );
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text(`STYLE: ${sheet.styleNumber}`, pageWidth - 14, 13, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(`Rev ${sheet.versionNo} · ${sheet.status}`, pageWidth - 14, 20, { align: 'right' });

  // Collect up to 3 CAD sketches (supports both new cadImages[] and legacy single cadImageDataUrl)
  const cadList: Array<{ label: string; dataUrl: string; name?: string }> = (
    sheet.cadImages && sheet.cadImages.length
      ? sheet.cadImages
      : sheet.cadImageDataUrl
        ? [{ label: 'CAD 1', dataUrl: sheet.cadImageDataUrl, name: sheet.cadImageName }]
        : []
  )
    .filter((c) => Boolean(c?.dataUrl))
    .slice(0, 4);

  const hasSingleCad = cadList.length === 1;
  const cadBoxX = pageWidth - 68;
  const cadBoxY = 34;
  const cadBoxW = 54;
  const cadBoxH = 44;

  autoTable(doc, {
    startY: 34,
    margin: hasSingleCad ? { left: 14, right: 72 } : { left: 14, right: 14 },
    theme: 'grid',
    styles: { fontSize: 8.2, cellPadding: 2.5, textColor: [15, 23, 42] },
    body: [
      ['Style Number', sheet.styleNumber, 'Revision', `Rev ${sheet.versionNo}`],
      ['Linked Order', sheet.orderNo || 'Standalone', 'Order Qty', `${Number(sheet.orderQty || 0).toLocaleString('en-IN')} pcs`],
      ['Currency', cur, 'Status', sheet.status],
      ['Approved By', sheet.approvedBy ? `${sheet.approvedBy} (${sheet.approvedAt || ''})` : 'Pending', 'Date', new Date().toLocaleDateString('en-IN')],
      ...(sheet.techpackName ? [['Techpack', sheet.techpackName, 'CAD Files', `${cadList.length} attached`]] : []),
    ],
    columnStyles: hasSingleCad
      ? {
          0: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 24 },
          1: { cellWidth: 38 },
          2: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 20 },
          3: { cellWidth: 42 },
        }
      : {
          0: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 34 },
          2: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 34 },
        },
  });

  async function drawCadIntoBox(
    cadItem: { label: string; dataUrl: string; name?: string },
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ) {
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(bx, by, bw, bh, 1.5, 1.5, 'FD');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(cadItem.label.toUpperCase(), bx + bw / 2, by + 4.5, { align: 'center' });

    const cadUrl = cadItem.dataUrl;
    if (cadUrl.startsWith('data:image/')) {
      try {
        const imgData = await new Promise<{ dataUrl: string; format: 'PNG' | 'JPEG'; w: number; h: number } | null>((resolve) => {
          const img = new Image();
          img.onload = () => {
            try {
              const isJpeg = cadUrl.startsWith('data:image/jpeg') || cadUrl.startsWith('data:image/jpg');
              const isPng = cadUrl.startsWith('data:image/png');
              if (isJpeg || isPng) {
                resolve({ dataUrl: cadUrl, format: isJpeg ? 'JPEG' : 'PNG', w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
                return;
              }
              const canvas = document.createElement('canvas');
              canvas.width = img.naturalWidth || 600;
              canvas.height = img.naturalHeight || 600;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                resolve(null);
                return;
              }
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0);
              resolve({ dataUrl: canvas.toDataURL('image/png'), format: 'PNG', w: canvas.width, h: canvas.height });
            } catch {
              resolve(null);
            }
          };
          img.onerror = () => resolve(null);
          img.src = cadUrl;
        });

        if (imgData) {
          const maxW = bw - 4;
          const maxH = bh - 9;
          const ratio = Math.min(maxW / imgData.w, maxH / imgData.h);
          const drawW = imgData.w * ratio;
          const drawH = imgData.h * ratio;
          doc.addImage(imgData.dataUrl, imgData.format, bx + (bw - drawW) / 2, by + 6.5 + (maxH - drawH) / 2, drawW, drawH);
        }
      } catch {
        doc.setFontSize(6.5);
        doc.text('Image preview unavailable', bx + bw / 2, by + bh / 2, { align: 'center' });
      }
    } else if (cadUrl.startsWith('data:application/pdf')) {
      const rendered = await renderPdfFirstPageToDataUrl(cadUrl, 900);
      if (rendered) {
        try {
          const maxW = bw - 4;
          const maxH = bh - 9;
          const ratio = Math.min(maxW / rendered.width, maxH / rendered.height);
          const drawW = rendered.width * ratio;
          const drawH = rendered.height * ratio;
          doc.addImage(rendered.dataUrl, 'PNG', bx + (bw - drawW) / 2, by + 6.5 + (maxH - drawH) / 2, drawW, drawH);
        } catch {
          doc.setFontSize(6.5);
          doc.text(cadItem.name || 'CAD PDF', bx + bw / 2, by + bh / 2, { align: 'center', maxWidth: bw - 6 });
        }
      } else {
        doc.setFillColor(15, 34, 61);
        doc.roundedRect(bx + bw / 2 - 9, by + bh / 2 - 6, 18, 12, 1.5, 1.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(7.5);
        doc.text('PDF', bx + bw / 2, by + bh / 2 + 1.5, { align: 'center' });
      }
    }
  }

  let afterCadY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 70;
  if (hasSingleCad) {
    await drawCadIntoBox(cadList[0], cadBoxX, cadBoxY, cadBoxW, cadBoxH);
    afterCadY = Math.max(afterCadY, cadBoxY + cadBoxH);
  } else if (cadList.length >= 2) {
    const gap = 4;
    const totalW = pageWidth - 28;
    const boxW = (totalW - gap * (cadList.length - 1)) / cadList.length;
    const boxH = 44;
    const stripY = afterCadY + 4;
    for (let i = 0; i < cadList.length; i += 1) {
      await drawCadIntoBox(cadList[i], 14 + i * (boxW + gap), stripY, boxW, boxH);
    }
    afterCadY = stripY + boxH;
  }

  const rows: Array<Array<string | number>> = [];
  for (const f of sheet.fabricItems) {
    const lineCost = Number(f.consumption || 0) * (1 + Number(f.wastagePct || 0) / 100) * Number(f.rate || 0);
    const descParts = [f.fabricType || 'Fabric', f.composition, f.gsm ? `${f.gsm} GSM` : '', f.width].filter(Boolean);
    rows.push([
      'A. Fabric',
      descParts.join(' · '),
      `${Number(f.consumption || 0)} (+${Number(f.wastagePct || 0)}%)`,
      Number(f.rate || 0).toFixed(2),
      lineCost.toFixed(2),
    ]);
  }
  for (const t of sheet.trimsItems) {
    rows.push([
      'B. Trims',
      t.name || 'Trim item',
      Number(t.qty || 0),
      Number(t.rate || 0).toFixed(2),
      (Number(t.qty || 0) * Number(t.rate || 0)).toFixed(2),
    ]);
  }
  for (const p of sheet.printingItems) {
    rows.push([
      'C. Printing / Emb.',
      p.name || 'Process',
      Number(p.qty || 0),
      Number(p.rate || 0).toFixed(2),
      (Number(p.qty || 0) * Number(p.rate || 0)).toFixed(2),
    ]);
  }
  for (const m of sheet.manufacturingItems) {
    rows.push([
      'D. Manufacturing',
      m.stage || 'Stage',
      '1',
      Number(m.rate || 0).toFixed(2),
      Number(m.rate || 0).toFixed(2),
    ]);
  }
  for (const o of sheet.otherCosts) {
    rows.push([
      'E. Other Costs',
      o.stage || 'Other',
      '1',
      Number(o.rate || 0).toFixed(2),
      Number(o.rate || 0).toFixed(2),
    ]);
  }

  const metaEndY = afterCadY;
  autoTable(doc, {
    startY: metaEndY + 6,
    head: [['Section', 'Item / Specification', 'Qty / Cons.', `Rate (${cur})`, `Cost / pc (${cur})`]],
    body: rows.length ? rows : [['—', 'No itemized lines recorded', '—', '—', '0.00']],
    styles: { fontSize: 8, cellPadding: 2.4, valign: 'top' },
    headStyles: { fillColor: [15, 34, 61], textColor: 255, fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 32, fontStyle: 'bold' },
      1: { cellWidth: 74 },
      2: { cellWidth: 28, halign: 'right' },
      3: { cellWidth: 24, halign: 'right' },
      4: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const itemsEndY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 140;

  // Section totals + Final summary
  autoTable(doc, {
    startY: itemsEndY + 5,
    margin: { left: pageWidth - 102 },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.3 },
    columnStyles: {
      0: { cellWidth: 48, fillColor: [248, 250, 252] },
      1: { cellWidth: 40, halign: 'right', fontStyle: 'bold' },
    },
    body: [
      ['Fabric Total / pc', fmt(sheet.fabricTotal)],
      ['Trims Total / pc', fmt(sheet.trimsTotal)],
      ['Printing & Emb. / pc', fmt(sheet.printingTotal)],
      ['Manufacturing / pc', fmt(sheet.manufacturingTotal)],
      ['Other Costs / pc', fmt(sheet.otherTotal)],
      ['Total Production Cost / pc', fmt(sheet.costPerGarment)],
      [`Profit Margin (${sheet.profitMarginPct}%)`, fmt(sheet.sellingPrice - sheet.costPerGarment)],
      ['Selling Price / pc', fmt(sheet.sellingPrice)],
      ['FOB Price / pc', fmt(sheet.fobPrice)],
      ['Total Order Value', fmt(sheet.orderTotalValue)],
    ],
  });

  const totalsEndY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? itemsEndY + 60;

  if (sheet.notes) {
    doc.setFontSize(8.5);
    doc.setTextColor(15, 34, 61);
    doc.text('Notes & Remarks', 14, totalsEndY + 8);
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(sheet.notes, 14, totalsEndY + 13, { maxWidth: pageWidth - 28 });
  }

  const sigY = Math.max(totalsEndY + 34, 260);
  if (sigY < 285) {
    doc.setDrawColor(203, 213, 225);
    doc.line(14, sigY, 64, sigY);
    doc.line(80, sigY, 130, sigY);
    doc.line(146, sigY, 196, sigY);
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text('Merchandiser', 39, sigY + 5, { align: 'center' });
    doc.text('Costing Manager', 105, sigY + 5, { align: 'center' });
    doc.text(sheet.approvedBy ? `Approved (${sheet.approvedBy})` : 'Authorized Signatory', 171, sigY + 5, { align: 'center' });
  }

  doc.save(`Costing_${sheet.styleNumber}_Rev${sheet.versionNo}.pdf`);
}

export async function exportCostingTemplatePdf(params: {
  styleNumber: string;
  versionNo: number;
  status: string;
  orderNo?: string;
  approvedBy?: string;
  notes?: string;
  template: CostingTemplateData;
  cadImages?: Array<{ label: string; dataUrl: string; name?: string }>;
  techpackName?: string;
}) {
  const { template: t } = params;
  const calc = computeCostingTemplate(t);
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm

  drawPdfHeader(
    doc,
    24,
    'GARMENT COSTING SHEET (STANDARD FORMAT) · TIRUPPUR, TAMIL NADU',
    12,
    logoDataUrl,
  );
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text(`STYLE: ${params.styleNumber}`, pageWidth - 14, 11, { align: 'right' });
  doc.setFontSize(8);
  doc.text(`Rev ${params.versionNo} · ${params.status}${params.orderNo ? ` · ${params.orderNo}` : ''}`, pageWidth - 14, 17, { align: 'right' });

  // Excel Top Title Row
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(t.sheetDate || '', 14, 31);
  doc.setTextColor(255, 0, 170);
  doc.text(t.styleLabel || 'Style', 46, 31);
  doc.setTextColor(0, 0, 204);
  doc.text((t.description || '').toUpperCase(), 66, 31);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.text(t.fabricSpec || '', 116, 31);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 204);
  doc.text(t.sizeRange || '', pageWidth - 14, 31, { align: 'right' });

  const startY = 35;
  const colGap = 4;
  const totalW = pageWidth - 28; // 269mm
  const colW = (totalW - colGap * 3) / 4; // ~64.25mm
  const x1 = 14;
  const x2 = x1 + colW + colGap;
  const x3 = x2 + colW + colGap;
  const x4 = x3 + colW + colGap;

  const yellow: [number, number, number] = [255, 255, 0];
  const cyan: [number, number, number] = [204, 255, 255];
  const greenTint: [number, number, number] = [217, 234, 211];
  const blueTxt: [number, number, number] = [0, 0, 204];
  const pinkTxt: [number, number, number] = [255, 0, 170];
  const fmtSmart = (v: number) => (Number.isInteger(Number(v || 0)) ? String(v || 0) : String(Number(Number(v || 0).toFixed(2))));

  // Block 1: Summary / US$ / RATE
  autoTable(doc, {
    startY,
    margin: { left: x1, right: pageWidth - (x1 + colW) },
    tableWidth: colW,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.5, lineColor: [203, 213, 225], lineWidth: 0.15, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: colW * 0.46 },
      1: { cellWidth: colW * 0.24, halign: 'right' },
      2: { cellWidth: colW * 0.30, halign: 'right', fontStyle: 'bold' },
    },
    body: [
      [
        { content: 'US$', styles: { fillColor: yellow, textColor: [255, 0, 102], fontStyle: 'bold' } },
        { content: fmtSmart(t.exchangeRate), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: calc.fobUsd.toFixed(2), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold', lineColor: [15, 23, 42], lineWidth: 0.4 } },
      ],
      [
        { content: 'RATE', styles: { fillColor: cyan, textColor: blueTxt, fontStyle: 'bold' } },
        { content: '', styles: { fillColor: cyan } },
        { content: String(calc.rateInr), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
      ],
      [
        { content: 'comm2+1', styles: { fillColor: greenTint } },
        { content: `${fmtSmart(t.commPct)}%`, styles: { fillColor: greenTint } },
        { content: String(calc.commAmt), styles: { fillColor: yellow } },
      ],
      [
        { content: 'Margin', styles: { fillColor: greenTint } },
        { content: `${fmtSmart(t.marginPct)}%`, styles: { fillColor: greenTint } },
        { content: String(calc.marginAmt), styles: { fillColor: yellow } },
      ],
      [
        { content: 'O/H exp', styles: { fillColor: greenTint } },
        { content: `${fmtSmart(t.ohPct)}%`, styles: { fillColor: greenTint } },
        { content: String(calc.ohAmt), styles: { fillColor: yellow } },
      ],
      [
        { content: 'Rej+Sample', styles: { fillColor: greenTint } },
        { content: `${fmtSmart(t.rejSamplePct)}%`, styles: { fillColor: greenTint } },
        { content: String(calc.rejSampleAmt), styles: { fillColor: yellow } },
      ],
      [
        { content: 'total', styles: { fillColor: greenTint, fontStyle: 'bold' } },
        { content: '', styles: { fillColor: greenTint } },
        { content: String(calc.baseTotal), styles: { fillColor: yellow, fontStyle: 'bold' } },
      ],
      [
        { content: 'FAB', styles: { fillColor: cyan } },
        { content: '', styles: { fillColor: cyan } },
        { content: String(calc.fabTotal), styles: { fillColor: yellow } },
      ],
      [
        { content: 'CMT', styles: { fillColor: cyan } },
        { content: '', styles: { fillColor: cyan } },
        { content: String(Math.round(calc.cmtTotal)), styles: { fillColor: yellow } },
      ],
      [
        { content: 'TRIMS', styles: { fillColor: cyan } },
        { content: '', styles: { fillColor: cyan } },
        { content: fmtSmart(calc.trimsTotal), styles: { fillColor: yellow } },
      ],
      [
        { content: 'fob', styles: { fillColor: cyan } },
        { content: Number(t.fobPct || 0).toFixed(2), styles: { fillColor: cyan } },
        { content: fmtSmart(t.fobAmount), styles: { fillColor: cyan, fontStyle: 'normal' } },
      ],
      [
        { content: 'TESTING', styles: { fillColor: cyan } },
        { content: Number(t.testingPct || 0).toFixed(2), styles: { fillColor: cyan } },
        { content: fmtSmart(t.testingAmount), styles: { fillColor: cyan, fontStyle: 'normal' } },
      ],
      [
        { content: t.printLabel || 'PRINT x2', colSpan: 2, styles: { fillColor: cyan } },
        { content: fmtSmart(t.printAmount), styles: { fillColor: cyan, fontStyle: 'normal' } },
      ],
      [
        { content: t.embLabel || 'emb', colSpan: 2, styles: { fillColor: cyan } },
        { content: fmtSmart(t.embAmount), styles: { fillColor: cyan, fontStyle: 'normal' } },
      ],
      [
        { content: t.extra1Label || 'x', colSpan: 2, styles: { fillColor: cyan } },
        { content: t.extra1Amount ? fmtSmart(t.extra1Amount) : '', styles: { fillColor: cyan, fontStyle: 'normal' } },
      ],
      [
        { content: t.extra2Label || 'x', colSpan: 2, styles: { fillColor: cyan } },
        { content: t.extra2Amount ? fmtSmart(t.extra2Amount) : '', styles: { fillColor: cyan, fontStyle: 'normal' } },
      ],
    ],
  });
  const b1End = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
  autoTable(doc, {
    startY: b1End + 6,
    margin: { left: x1, right: pageWidth - (x1 + colW) },
    tableWidth: colW,
    theme: 'plain',
    styles: { fontSize: 7.8, cellPadding: 1.4 },
    columnStyles: { 0: { halign: 'right', cellWidth: colW * 0.5 }, 1: { halign: 'right', fontStyle: 'bold' } },
    body: [
      ['diff', { content: calc.diffUsd.toFixed(2), styles: { textColor: calc.diffUsd < 0 ? [185, 28, 28] : [4, 120, 87] } }],
      ['target', Number(t.targetUsd || 0).toFixed(2)],
    ],
  });

  // Block 2: Fabric Process + Yarn Blend
  autoTable(doc, {
    startY,
    margin: { left: x2, right: pageWidth - (x2 + colW) },
    tableWidth: colW,
    theme: 'grid',
    styles: { fontSize: 7.2, cellPadding: 1.3, lineColor: [226, 232, 240], lineWidth: 0.12, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: colW * 0.44 },
      1: { cellWidth: colW * 0.28, halign: 'right' },
      2: { cellWidth: colW * 0.28, halign: 'right' },
    },
    head: [
      [
        '',
        { content: 'Top', styles: { halign: 'right', textColor: blueTxt, fillColor: [255, 255, 255] } },
        { content: 'bottom', styles: { halign: 'right', textColor: blueTxt, fillColor: [255, 255, 255] } },
      ],
    ],
    body: [
      ['', '', { content: String(calc.fabTotal), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } }],
      [
        { content: 'cost/pc', styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: String(calc.topCostPerPc), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: String(calc.bottomCostPerPc), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
      ],
      [
        { content: 'consumption', styles: { fillColor: yellow, textColor: pinkTxt, fontSize: 6.5 } },
        { content: String(calc.topConsumption), styles: { fillColor: yellow, textColor: pinkTxt, fontStyle: 'bold' } },
        { content: String(calc.bottomConsumption), styles: { fillColor: yellow, textColor: pinkTxt, fontStyle: 'bold' } },
      ],
      [
        { content: 'fab cost', styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: String(calc.topFabCost), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: String(calc.bottomFabCost), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
      ],
      ['loss', `${fmtSmart(t.topLossPct)}%`, `${fmtSmart(t.bottomLossPct)}%`],
      [
        { content: 'tot', styles: { fillColor: yellow, fontStyle: 'bold' } },
        { content: String(calc.topTot), styles: { fillColor: yellow, fontStyle: 'bold' } },
        { content: String(calc.bottomTot), styles: { fillColor: yellow, fontStyle: 'bold' } },
      ],
      [t.yarnLabel || '34s', fmtSmart(t.yarnTop), fmtSmart(t.yarnBottom)],
      ...(t.processRows || []).map((r) => [r.label, fmtSmart(r.top), fmtSmart(r.bottom)]),
    ],
  });
  const b2End = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
  autoTable(doc, {
    startY: b2End + 4,
    margin: { left: x2, right: pageWidth - (x2 + colW) },
    tableWidth: colW,
    theme: 'plain',
    styles: { fontSize: 7.2, cellPadding: 1.2 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right', fontStyle: 'bold' } },
    body: [
      ...calc.blendLines.map((b) => [b.count, `${fmtSmart(b.pct)}%`, fmtSmart(b.rate), b.contribution.toFixed(1)]),
      ['', '', 'Total', calc.blendTotalRate.toFixed(1)],
    ],
  });

  // Block 3: Measurements, Consumption & Weight in Kgs
  autoTable(doc, {
    startY,
    margin: { left: x3, right: pageWidth - (x3 + colW) },
    tableWidth: colW,
    theme: 'grid',
    styles: { fontSize: 7.2, cellPadding: 1.3, lineColor: [226, 232, 240], lineWidth: 0.12, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: colW * 0.40 },
      1: { cellWidth: colW * 0.20, halign: 'right' },
      2: { cellWidth: colW * 0.20, halign: 'right' },
      3: { cellWidth: colW * 0.20, halign: 'right' },
    },
    head: [
      [
        '',
        { content: 'Top', styles: { halign: 'right', textColor: blueTxt, fillColor: [255, 255, 255] } },
        { content: 'bottom', styles: { halign: 'right', textColor: blueTxt, fillColor: [255, 255, 255] } },
        { content: '', styles: { fillColor: [255, 255, 255] } },
      ],
    ],
    body: [
      ...(t.measureRows || []).map((m) => [m.label, fmtSmart(m.top), fmtSmart(m.bottom), '']),
      [
        { content: 'GSM', styles: { fillColor: yellow, textColor: pinkTxt, fontStyle: 'bold' } },
        { content: fmtSmart(t.topGsm), styles: { fillColor: yellow, textColor: pinkTxt } },
        { content: fmtSmart(t.bottomGsm), styles: { fillColor: yellow, textColor: pinkTxt } },
        { content: '', styles: { fillColor: yellow } },
      ],
      [{ content: 'consumption', colSpan: 4, styles: { textColor: blueTxt, fontStyle: 'bold' } }],
      [
        { content: 'consumption', styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold', fontSize: 6.2 } },
        { content: String(calc.topConsumption), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: String(calc.bottomConsumption), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: String(calc.totalConsumption), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
      ],
      ...(t.consumptionRows || []).map((c) => [
        c.label,
        { content: c.highlightYellow || c.top ? fmtSmart(c.top) : '', styles: c.highlightYellow ? { fillColor: yellow } : {} },
        { content: c.highlightYellow || c.bottom ? fmtSmart(c.bottom) : '', styles: c.highlightYellow ? { fillColor: yellow } : {} },
        '',
      ]),
      ['Qty-pcs', String(t.qtyTop), String(t.qtyBottom), ''],
      ['excess', `${fmtSmart(t.excessTopPct)}%`, `${fmtSmart(t.excessBottomPct)}%`, ''],
      ['kgs', String(calc.qtyKgsTop), String(calc.qtyKgsBottom), { content: String(calc.qtyKgsTotal), styles: { fontStyle: 'bold' } }],
      ['loss', `${fmtSmart(t.topLossPct)}%`, `${fmtSmart(t.bottomLossPct)}%`, ''],
      ['loss', String(calc.lossKgsTop), String(calc.lossKgsBottom), ''],
      [
        { content: 'Wt. kgs', styles: { fontStyle: 'bold' } },
        { content: String(calc.wtKgsTop), styles: { textColor: pinkTxt, fontStyle: 'bold' } },
        { content: String(calc.wtKgsBottom), styles: { textColor: pinkTxt, fontStyle: 'bold' } },
        { content: String(calc.wtKgsTotal), styles: { textColor: pinkTxt, fontStyle: 'bold' } },
      ],
    ],
  });

  // Block 4A: Trims + Block 4B: CMT
  autoTable(doc, {
    startY,
    margin: { left: x4, right: 14 },
    tableWidth: colW,
    theme: 'grid',
    styles: { fontSize: 7.0, cellPadding: 1.15, lineColor: [226, 232, 240], lineWidth: 0.12, textColor: [15, 23, 42] },
    columnStyles: { 0: { cellWidth: colW * 0.65 }, 1: { cellWidth: colW * 0.35, halign: 'right' } },
    head: [
      [
        { content: 'trims', styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold' } },
        { content: fmtSmart(calc.trimsTotal), styles: { fillColor: yellow, textColor: blueTxt, fontStyle: 'bold', halign: 'right' } },
      ],
    ],
    body: (t.trimsRows || []).map((tr) => [tr.label, fmtSmart(tr.rate)]),
  });
  const b4aEnd = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 100;
  autoTable(doc, {
    startY: b4aEnd + 4,
    margin: { left: x4, right: 14 },
    tableWidth: colW,
    theme: 'grid',
    styles: { fontSize: 7.0, cellPadding: 1.15, lineColor: [226, 232, 240], lineWidth: 0.12, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: colW * 0.46 },
      1: { cellWidth: colW * 0.27, halign: 'right' },
      2: { cellWidth: colW * 0.27, halign: 'right' },
    },
    head: [
      [
        '',
        { content: 'Top', styles: { halign: 'right', textColor: blueTxt, fillColor: [255, 255, 255] } },
        { content: 'bottom', styles: { halign: 'right', textColor: blueTxt, fillColor: [255, 255, 255] } },
      ],
    ],
    body: [
      ...(t.cmtRows || []).map((cm) => [cm.label, fmtSmart(cm.top), fmtSmart(cm.bottom)]),
      [
        { content: '', styles: { fillColor: yellow } },
        { content: fmtSmart(calc.cmtTopTotal), styles: { fillColor: yellow, fontStyle: 'bold' } },
        { content: fmtSmart(calc.cmtBottomTotal), styles: { fillColor: yellow, fontStyle: 'bold' } },
      ],
      [{ content: fmtSmart(calc.cmtTotal), colSpan: 3, styles: { fillColor: yellow, halign: 'center', fontStyle: 'bold' } }],
    ],
  });

  // Optional CAD Strip (up to 4 sketches / PDF page-1 renders) at bottom
  const cadList = (params.cadImages || []).filter((c) => Boolean(c?.dataUrl)).slice(0, 4);
  if (cadList.length > 0) {
    const stripY = 148;
    const boxH = 42;
    const gap = 4;
    const boxW = (totalW - gap * (cadList.length - 1)) / cadList.length;
    for (let i = 0; i < cadList.length; i += 1) {
      const c = cadList[i];
      const bx = 14 + i * (boxW + gap);
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(bx, stripY, boxW, boxH, 1.5, 1.5, 'FD');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(c.label.toUpperCase(), bx + boxW / 2, stripY + 4, { align: 'center' });

      let imgDataUrl: string | null = null;
      let fmt: 'PNG' | 'JPEG' = 'PNG';
      let natW = 1;
      let natH = 1;
      if (c.dataUrl.startsWith('data:image/')) {
        const res = await new Promise<{ dataUrl: string; format: 'PNG' | 'JPEG'; w: number; h: number } | null>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const isJpg = c.dataUrl.startsWith('data:image/jpeg') || c.dataUrl.startsWith('data:image/jpg');
            const isPng = c.dataUrl.startsWith('data:image/png');
            if (isJpg || isPng) {
              resolve({ dataUrl: c.dataUrl, format: isJpg ? 'JPEG' : 'PNG', w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
              return;
            }
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || 600;
            canvas.height = img.naturalHeight || 600;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(null);
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0);
            resolve({ dataUrl: canvas.toDataURL('image/png'), format: 'PNG', w: canvas.width, h: canvas.height });
          };
          img.onerror = () => resolve(null);
          img.src = c.dataUrl;
        });
        if (res) {
          imgDataUrl = res.dataUrl;
          fmt = res.format;
          natW = res.w;
          natH = res.h;
        }
      } else if (c.dataUrl.startsWith('data:application/pdf')) {
        const rendered = await renderPdfFirstPageToDataUrl(c.dataUrl, 900);
        if (rendered) {
          imgDataUrl = rendered.dataUrl;
          fmt = 'PNG';
          natW = rendered.width;
          natH = rendered.height;
        }
      }
      if (imgDataUrl) {
        const maxW = boxW - 4;
        const maxH = boxH - 8;
        const ratio = Math.min(maxW / natW, maxH / natH);
        const dw = natW * ratio;
        const dh = natH * ratio;
        try {
          doc.addImage(imgDataUrl, fmt, bx + (boxW - dw) / 2, stripY + 6 + (maxH - dh) / 2, dw, dh);
        } catch {
          // ignore invalid image
        }
      }
    }
  }

  // Footer
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Techpack: ${params.techpackName || 'Not attached'}   |   ${params.approvedBy ? `Approved by: ${params.approvedBy}` : 'Pending approval'}${params.notes ? `   |   Notes: ${params.notes}` : ''}`,
    14,
    199,
    { maxWidth: pageWidth - 28 },
  );

  doc.save(`Costing_${params.styleNumber}_Rev${params.versionNo}_Template.pdf`);
}

export async function exportDeliveryChallanPdf(challan: {
  challanNo: string;
  challanDate: string;
  orderNo?: string;
  styleNumber?: string;
  supplierName: string;
  supplierGst?: string;
  supplierCity?: string;
  processName: string;
  lotNumber?: string;
  materialDesc?: string;
  outwardWeightKg: number;
  returnWeightKg: number;
  acceptedWeightKg: number;
  rejectedWeightKg: number;
  weightDiffKg: number;
  actualLossPct: number;
  expectedLossPct: number;
  balanceWeightKg: number;
  ratePerKg: number;
  amount: number;
  excessLossFlag?: boolean;
  status: string;
  remarks?: string;
}) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();

  drawPdfHeader(
    doc,
    28,
    'JOB WORK DELIVERY CHALLAN · TIRUPPUR, TAMIL NADU, INDIA',
    15,
    logoDataUrl,
  );
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text('DELIVERY CHALLAN', pageWidth - 14, 13, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(challan.challanNo, pageWidth - 14, 20, { align: 'right' });

  autoTable(doc, {
    startY: 34,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [15, 23, 42] },
    columnStyles: { 0: { cellWidth: 94 }, 1: { cellWidth: 88 } },
    head: [['JOB WORKER / PROCESSOR', 'CHALLAN & ORDER DETAILS']],
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 34, 61], fontStyle: 'bold', fontSize: 8 },
    body: [
      [
        [
          challan.supplierName || '—',
          challan.supplierCity || '',
          challan.supplierGst ? `GSTIN: ${challan.supplierGst}` : '',
        ].filter(Boolean).join('\n'),
        [
          `Challan No: ${challan.challanNo}`,
          `Date: ${challan.challanDate || new Date().toISOString().slice(0, 10)}`,
          `Process: ${challan.processName}`,
          `Order / Style: ${challan.orderNo || 'General'}${challan.styleNumber ? ` · ${challan.styleNumber}` : ''}`,
          `Lot No: ${challan.lotNumber || '—'}   |   Status: ${challan.status}`,
        ].join('\n'),
      ],
    ],
  });

  const afterMeta = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 76;

  autoTable(doc, {
    startY: afterMeta + 6,
    head: [['Description', 'Outward (kg)', 'Returned (kg)', 'Accepted (kg)', 'Rejected (kg)', 'Balance (kg)', 'Rate / kg', 'Amount (INR)']],
    body: [
      [
        challan.materialDesc || `${challan.processName} lot ${challan.lotNumber || ''}`.trim(),
        Number(challan.outwardWeightKg || 0).toFixed(2),
        Number(challan.returnWeightKg || 0).toFixed(2),
        Number(challan.acceptedWeightKg || 0).toFixed(2),
        Number(challan.rejectedWeightKg || 0).toFixed(2),
        Number(challan.balanceWeightKg || 0).toFixed(2),
        Number(challan.ratePerKg || 0).toFixed(2),
        Number(challan.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      ],
    ],
    styles: { fontSize: 8, cellPadding: 2.8, valign: 'top' },
    headStyles: { fillColor: [15, 34, 61], textColor: 255, fontSize: 7.8 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const afterItems = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 116;

  autoTable(doc, {
    startY: afterItems + 6,
    margin: { left: 14, right: pageWidth - 114 },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.6 },
    head: [['Weight Loss Reconciliation', 'Value']],
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 34, 61], fontStyle: 'bold' },
    body: [
      ['Weight Difference (kg)', `${Number(challan.weightDiffKg || 0).toFixed(2)} kg`],
      ['Actual Process Loss %', `${Number(challan.actualLossPct || 0).toFixed(2)}%`],
      ['Expected / Allowed Loss %', `${Number(challan.expectedLossPct || 0).toFixed(2)}%`],
      ['Reconciliation Status', challan.excessLossFlag ? 'ALERT: Excess Loss Above Allowed %' : 'Within Tolerance'],
    ],
  });

  const afterLoss = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 160;
  if (challan.remarks) {
    doc.setFontSize(8.5);
    doc.setTextColor(15, 34, 61);
    doc.text('Remarks:', 14, afterLoss + 10);
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(challan.remarks, 14, afterLoss + 15, { maxWidth: pageWidth - 28 });
  }

  const sigY = Math.max(afterLoss + 42, 248);
  doc.setDrawColor(203, 213, 225);
  doc.line(14, sigY, 64, sigY);
  doc.line(80, sigY, 130, sigY);
  doc.line(146, sigY, 196, sigY);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Stores / Dispatch', 39, sigY + 5, { align: 'center' });
  doc.text('Receiver Signature', 105, sigY + 5, { align: 'center' });
  doc.text('Authorized Signatory', 171, sigY + 5, { align: 'center' });

  doc.save(`${challan.challanNo}_DeliveryChallan.pdf`);
}

export async function exportOrderPnlClosurePdf(pnl: {
  orderNo: string;
  buyerPoNumber?: string;
  buyerName: string;
  styleNumber: string;
  status: string;
  currency: string;
  confirmedQty: number;
  shippedQty: number;
  producedQty: number;
  confirmedRevenueInr: number;
  shippedRevenueInr: number;
  budgetInr: number;
  poCommitmentInr: number;
  jobWorkCostInr: number;
  fabricLossKg: number;
  actualInvoicedCostInr: number;
  actualPaidCostInr: number;
  buyerReceivedInr: number;
  effectiveCostInr: number;
  costPerGarmentInr: number;
  profitInr: number;
  marginPct: number;
  budgetVarianceInr: number;
  costType: string;
  checklist: Array<{ key: string; label: string; passed: boolean }>;
  latestClosure?: { action: string; closedBy: string; remarks: string; createdAt?: string } | null;
}) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const fmtInr = (n: number) => `INR ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

  drawPdfHeader(
    doc,
    28,
    'ORDER P&L & CLOSURE SUMMARY · TIRUPPUR, TAMIL NADU, INDIA',
    15,
    logoDataUrl,
  );
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text(`ORDER: ${pnl.orderNo}`, pageWidth - 14, 13, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(`Status: ${pnl.status} · ${new Date().toLocaleDateString('en-IN')}`, pageWidth - 14, 20, { align: 'right' });

  autoTable(doc, {
    startY: 34,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.8, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 36 },
      2: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 36 },
    },
    body: [
      ['Buyer', pnl.buyerName || '—', 'Buyer PO No', pnl.buyerPoNumber || '—'],
      ['Style Number', pnl.styleNumber, 'Order Status', pnl.status],
      ['Confirmed Qty', `${pnl.confirmedQty.toLocaleString('en-IN')} pcs`, 'Produced / Shipped', `${pnl.producedQty.toLocaleString('en-IN')} / ${pnl.shippedQty.toLocaleString('en-IN')} pcs`],
      ['Cost Basis', pnl.costType, 'Fabric Loss', `${Number(pnl.fabricLossKg || 0).toFixed(2)} kg`],
    ],
  });

  const y1 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 74;

  autoTable(doc, {
    startY: y1 + 6,
    head: [['Financial Line Item', 'Amount (INR)', 'Notes']],
    body: [
      ['Confirmed Order Revenue', fmtInr(pnl.confirmedRevenueInr), `Order currency: ${pnl.currency}`],
      ['Shipped Revenue', fmtInr(pnl.shippedRevenueInr), `${pnl.shippedQty.toLocaleString('en-IN')} pcs dispatched`],
      ['Buyer Receipts Collected', fmtInr(pnl.buyerReceivedInr), 'Recorded in Accounts'],
      ['Costing Budget (Target)', fmtInr(pnl.budgetInr), 'From latest approved/saved costing'],
      ['PO Commitments (Open/Issued)', fmtInr(pnl.poCommitmentInr), 'Excludes cancelled / rejected POs'],
      ['Job Work Challan Value', fmtInr(pnl.jobWorkCostInr), `Weight loss: ${Number(pnl.fabricLossKg || 0).toFixed(2)} kg`],
      ['Actual Invoiced Costs', fmtInr(pnl.actualInvoicedCostInr), 'Supplier bills & factory expenses'],
      ['Actual Paid Costs', fmtInr(pnl.actualPaidCostInr), 'Settled supplier payments'],
      ['Effective Total Cost Used', fmtInr(pnl.effectiveCostInr), `Cost / garment: INR ${pnl.costPerGarmentInr.toFixed(2)}`],
      ['Budget Variance (Budget - Cost)', fmtInr(pnl.budgetVarianceInr), pnl.budgetVarianceInr >= 0 ? 'Favorable (under budget)' : 'Over budget'],
      ['Net Profit / (Loss)', fmtInr(pnl.profitInr), `Margin: ${pnl.marginPct.toFixed(1)}%`],
    ],
    styles: { fontSize: 8.4, cellPadding: 2.6 },
    headStyles: { fillColor: [15, 34, 61], textColor: 255 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const y2 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 170;

  autoTable(doc, {
    startY: y2 + 6,
    head: [['Closure Checklist Requirement', 'Status']],
    body: pnl.checklist.map((c) => [c.label, c.passed ? 'PASSED' : 'PENDING']),
    styles: { fontSize: 8.4, cellPadding: 2.4 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: { 1: { halign: 'center', fontStyle: 'bold', cellWidth: 34 } },
  });

  const y3 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220;
  if (pnl.latestClosure) {
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Latest Closure Event: ${pnl.latestClosure.action} by ${pnl.latestClosure.closedBy}${pnl.latestClosure.remarks ? ` — "${pnl.latestClosure.remarks}"` : ''}`,
      14,
      y3 + 10,
      { maxWidth: pageWidth - 28 },
    );
  }

  const sigY = Math.max(y3 + 28, 258);
  if (sigY < 282) {
    doc.setDrawColor(203, 213, 225);
    doc.line(14, sigY, 64, sigY);
    doc.line(80, sigY, 130, sigY);
    doc.line(146, sigY, 196, sigY);
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text('Merchandiser', 39, sigY + 5, { align: 'center' });
    doc.text('Accounts Manager', 105, sigY + 5, { align: 'center' });
    doc.text('Managing Director', 171, sigY + 5, { align: 'center' });
  }

  doc.save(`${pnl.orderNo}_PnL_Closure_Summary.pdf`);
}

export async function exportQuotationPdf(q: {
  quotationNo: string;
  enquiryNo?: string;
  buyerName: string;
  versionNo: number;
  styleNumber: string;
  description?: string;
  qty: number;
  costPerPc: number;
  marginPct: number;
  unitPrice: number;
  currency: string;
  paymentTerms?: string;
  deliveryTerms?: string;
  validUntil?: string;
  negotiationNotes?: string;
  status: string;
  approvedBy?: string;
  approvedAt?: string;
  convertedOrderNo?: string;
}) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const currency = q.currency || 'USD';
  const totalValue = Number(q.qty || 0) * Number(q.unitPrice || 0);
  const fmtMoney = (n: number) => `${currency} ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  drawPdfHeader(
    doc,
    28,
    'COMMERCIAL QUOTATION · TIRUPPUR, TAMIL NADU, INDIA',
    15,
    logoDataUrl,
  );
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text(`${q.quotationNo} · Rev v${q.versionNo}`, pageWidth - 14, 13, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(`Status: ${q.status} · ${new Date().toLocaleDateString('en-IN')}`, pageWidth - 14, 20, { align: 'right' });

  autoTable(doc, {
    startY: 36,
    theme: 'grid',
    styles: { fontSize: 8.6, cellPadding: 3, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 38 },
      2: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 38 },
    },
    body: [
      ['Buyer', q.buyerName || '—', 'Quotation No', q.quotationNo],
      ['Style Number', q.styleNumber || '—', 'Revision', `v${q.versionNo}`],
      ['Enquiry Ref', q.enquiryNo || '—', 'Valid Until', q.validUntil || '—'],
      ['Payment Terms', q.paymentTerms || '—', 'Delivery Terms', q.deliveryTerms || '—'],
      ['Order Ref', q.convertedOrderNo || 'Not Converted', 'Approval Status', q.status],
    ],
  });

  const y1 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 82;

  autoTable(doc, {
    startY: y1 + 8,
    head: [['Style / Garment Description', 'Qty (pcs)', 'Unit Price', 'Total Value']],
    body: [
      [
        q.description || `${q.styleNumber} — Garment Supply`,
        Number(q.qty || 0).toLocaleString('en-IN'),
        fmtMoney(q.unitPrice),
        fmtMoney(totalValue),
      ],
    ],
    styles: { fontSize: 9, cellPadding: 3.5 },
    headStyles: { fillColor: [15, 34, 61], textColor: 255 },
    columnStyles: {
      1: { halign: 'right', cellWidth: 28 },
      2: { halign: 'right', cellWidth: 36 },
      3: { halign: 'right', fontStyle: 'bold', cellWidth: 40 },
    },
  });

  const y2 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 116;

  autoTable(doc, {
    startY: y2 + 6,
    head: [['Commercial Summary (Internal Reference)', 'Value']],
    body: [
      ['Estimated Cost / Piece', fmtMoney(q.costPerPc)],
      ['Target Margin', `${Number(q.marginPct || 0).toFixed(2)}%`],
      ['Quoted FOB / Unit Price', fmtMoney(q.unitPrice)],
      ['Total Quotation Value', fmtMoney(totalValue)],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.6 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold', cellWidth: 50 } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const y3 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 162;

  if (q.negotiationNotes) {
    doc.setFontSize(8.5);
    doc.setTextColor(15, 34, 61);
    doc.setFont('helvetica', 'bold');
    doc.text('Negotiation Notes / Terms:', 14, y3 + 10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(q.negotiationNotes, 14, y3 + 16, { maxWidth: pageWidth - 28 });
  }

  const approvalText = q.approvedBy
    ? `Approved by: ${q.approvedBy}${q.approvedAt ? ` on ${new Date(q.approvedAt).toLocaleDateString('en-IN')}` : ''}`
    : 'Status: Subject to final buyer PO & Managing Director approval';
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(approvalText, 14, 248);

  const sigY = 266;
  doc.setDrawColor(203, 213, 225);
  doc.line(14, sigY, 72, sigY);
  doc.line(138, sigY, 196, sigY);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Prepared By (Merchandising)', 43, sigY + 5, { align: 'center' });
  doc.text('Authorised Signatory (MD)', 167, sigY + 5, { align: 'center' });

  const safeNo = (q.quotationNo || 'QTN').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${safeNo}_v${q.versionNo}_Quotation.pdf`);
}

export async function exportPackingListPdf(s: {
  packingListNo: string;
  invoiceNo?: string;
  buyerName: string;
  orderNo: string;
  styleNumber: string;
  colour?: string;
  sizeBreakdown?: string;
  packedQty: number;
  cartonCount: number;
  cartonDimensions?: string;
  grossWeightKg: number;
  netWeightKg: number;
  shipmentDate?: string;
  transportMode: string;
  carrierDetails?: string;
  dispatchStatus: string;
}) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();

  drawPdfHeader(
    doc,
    28,
    'PACKING LIST & DISPATCH SUMMARY · TIRUPPUR, TAMIL NADU, INDIA',
    15,
    logoDataUrl,
  );
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text(s.packingListNo, pageWidth - 14, 13, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(`Status: ${s.dispatchStatus} · ${s.shipmentDate || new Date().toLocaleDateString('en-IN')}`, pageWidth - 14, 20, { align: 'right' });

  autoTable(doc, {
    startY: 36,
    theme: 'grid',
    styles: { fontSize: 8.6, cellPadding: 3, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 40 },
      2: { fillColor: [241, 245, 249], fontStyle: 'bold', cellWidth: 40 },
    },
    body: [
      ['Buyer', s.buyerName || '—', 'Packing List No', s.packingListNo],
      ['Order No', s.orderNo || '—', 'Invoice No', s.invoiceNo || '—'],
      ['Style Number', s.styleNumber || '—', 'Shipment Date', s.shipmentDate || '—'],
      ['Transport Mode', s.transportMode || '—', 'Carrier Details', s.carrierDetails || '—'],
    ],
  });

  const y1 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 76;

  autoTable(doc, {
    startY: y1 + 8,
    head: [['Colour', 'Size Breakdown', 'Packed Qty (pcs)', 'Cartons', 'Dimensions', 'Net Wt (kg)', 'Gross Wt (kg)']],
    body: [
      [
        s.colour || 'Assorted',
        s.sizeBreakdown || 'Standard Ratio',
        Number(s.packedQty || 0).toLocaleString('en-IN'),
        Number(s.cartonCount || 0).toLocaleString('en-IN'),
        s.cartonDimensions || '—',
        Number(s.netWeightKg || 0).toFixed(1),
        Number(s.grossWeightKg || 0).toFixed(1),
      ],
    ],
    styles: { fontSize: 8.4, cellPadding: 3 },
    headStyles: { fillColor: [15, 34, 61], textColor: 255 },
    columnStyles: {
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const y2 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
  const pcsPerCarton = s.cartonCount > 0 ? (s.packedQty / s.cartonCount).toFixed(1) : '—';
  const tareKg = Math.max(0, Number(s.grossWeightKg || 0) - Number(s.netWeightKg || 0)).toFixed(1);

  autoTable(doc, {
    startY: y2 + 6,
    head: [['Dispatch Summary Metric', 'Value']],
    body: [
      ['Total Garments Packed', `${Number(s.packedQty || 0).toLocaleString('en-IN')} pcs`],
      ['Total Master Cartons', `${Number(s.cartonCount || 0).toLocaleString('en-IN')} ctns`],
      ['Average Pieces / Carton', String(pcsPerCarton)],
      ['Total Net Weight', `${Number(s.netWeightKg || 0).toFixed(2)} kg`],
      ['Total Carton Tare Weight', `${tareKg} kg`],
      ['Total Gross Weight', `${Number(s.grossWeightKg || 0).toFixed(2)} kg`],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.6 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold', cellWidth: 50 } },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const sigY = 258;
  doc.setDrawColor(203, 213, 225);
  doc.line(14, sigY, 64, sigY);
  doc.line(80, sigY, 130, sigY);
  doc.line(146, sigY, 196, sigY);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Packing Supervisor', 39, sigY + 5, { align: 'center' });
  doc.text('QA Final Inspector', 105, sigY + 5, { align: 'center' });
  doc.text('Dispatch / Authorised Signatory', 171, sigY + 5, { align: 'center' });

  const safeNo = (s.packingListNo || 'PL').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${safeNo}_Packing_List.pdf`);
}


