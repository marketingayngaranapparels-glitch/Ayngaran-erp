import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { renderPdfFirstPageToDataUrl } from './pdf-renderer.ts';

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
  prNumber: string;
  department: string;
  category: string;
  orderNo: string;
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
  items: Array<{
    item: string;
    spec?: string;
    colour?: string;
    hsn?: string;
    qty: number;
    unit: string;
    rate: number;
    amount: number;
  }>;
}) {
  const logoDataUrl = await loadCircularLogoDataUrl();
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band with logo
  drawPdfHeader(
    doc,
    28,
    'Tiruppur, Tamil Nadu, India · Export & Domestic Garment Manufacturing',
    15,
    logoDataUrl,
  );
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text(`PURCHASE ORDER (${po.department.toUpperCase()})`, pageWidth - 14, 13, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text(po.poNumber, pageWidth - 14, 20, { align: 'right' });

  // Vendor & PO Meta block
  autoTable(doc, {
    startY: 34,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: 96 },
      1: { cellWidth: 86 },
    },
    head: [['VENDOR DETAILS', 'ORDER & DELIVERY DETAILS']],
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 34, 61], fontStyle: 'bold', fontSize: 8 },
    body: [
      [
        [
          po.supplierName,
          [po.supplierAddress, po.supplierCity].filter(Boolean).join(', '),
          po.supplierGst ? `GSTIN: ${po.supplierGst}` : '',
          po.supplierContact ? `Attn: ${po.supplierContact}${po.supplierPhone ? ` (${po.supplierPhone})` : ''}` : '',
          po.supplierEmail || '',
        ]
          .filter(Boolean)
          .join('\n'),
        [
          `PO No: ${po.poNumber}  |  PR No: ${po.prNumber || '—'}`,
          `Date: ${po.createdAt ? new Date(po.createdAt).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN')}`,
          `Category: ${po.category} (${po.department})`,
          `Order / Style: ${po.orderNo}${po.styleNumber ? ` · ${po.styleNumber}` : ''}`,
          `Expected Delivery: ${po.expectedDelivery || 'TBD'}`,
          `Payment Terms: ${po.supplierPaymentTerms || 'As agreed'}`,
          `Status: ${po.status}`,
        ].join('\n'),
      ],
    ],
  });

  const metaEndY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80;

  // Line items table
  autoTable(doc, {
    startY: metaEndY + 6,
    head: [['#', 'Item Description & Specification', 'Colour / Shade', 'HSN', 'Qty', 'Unit', 'Rate', 'Amount']],
    body: po.items.map((it, idx) => [
      idx + 1,
      it.spec ? `${it.item}\n${it.spec}` : it.item,
      it.colour || '—',
      it.hsn || '—',
      Number(it.qty || 0).toLocaleString('en-IN'),
      it.unit || 'pcs',
      Number(it.rate || 0).toFixed(2),
      Number(it.amount || (Number(it.qty || 0) * Number(it.rate || 0))).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5, valign: 'top' },
    headStyles: { fillColor: [15, 34, 61], textColor: 255, fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 62 },
      2: { cellWidth: 26 },
      3: { cellWidth: 14, halign: 'center' },
      4: { cellWidth: 16, halign: 'right' },
      5: { cellWidth: 12, halign: 'center' },
      6: { cellWidth: 19, halign: 'right' },
      7: { cellWidth: 25, halign: 'right' },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const itemsEndY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 140;

  // Totals box aligned right
  autoTable(doc, {
    startY: itemsEndY + 4,
    margin: { left: pageWidth - 94 },
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 2 },
    columnStyles: { 0: { cellWidth: 42 }, 1: { cellWidth: 38, halign: 'right', fontStyle: 'bold' } },
    body: [
      ['Subtotal', `${po.currency} ${Number(po.subtotal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
      [`GST (${po.taxPct}%)`, `${po.currency} ${Number(po.taxAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
      ['Grand Total', `${po.currency} ${Number(po.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
    ],
  });

  const totalsEndY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? itemsEndY + 25;

  // Terms & Conditions
  if (po.notes) {
    doc.setFontSize(8.5);
    doc.setTextColor(15, 34, 61);
    doc.text('Terms & Quality Conditions', 14, totalsEndY + 10);
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(po.notes, 14, totalsEndY + 15, { maxWidth: pageWidth - 28 });
  }

  // Signature block at bottom
  const sigY = Math.max(totalsEndY + 44, 252);
  doc.setDrawColor(203, 213, 225);
  doc.line(14, sigY, 64, sigY);
  doc.line(80, sigY, 130, sigY);
  doc.line(146, sigY, 196, sigY);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Prepared By', 39, sigY + 5, { align: 'center' });
  doc.text('Purchase Manager', 105, sigY + 5, { align: 'center' });
  doc.text(po.approvedBy ? `Approved (${po.approvedBy})` : 'Authorized Signatory', 171, sigY + 5, { align: 'center' });

  doc.save(`${po.poNumber}_PurchaseOrder.pdf`);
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
    .slice(0, 3);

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


