import React from 'react';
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
} from '../../lib/po-templates.ts';

export interface PrintablePoData {
  poNumber: string;
  department?: string;
  category?: string;
  orderNo?: string;
  buyerPoNumber?: string;
  styleNumber?: string;
  orderColour?: string;
  supplierName: string;
  supplierAddress?: string;
  supplierCity?: string;
  supplierGst?: string;
  supplierPhone?: string;
  taxPct: number;
  currency?: string;
  expectedDelivery?: string;
  approvedBy?: string;
  createdAt?: string;
  items: PoLineItem[];
  meta?: PoDocumentMeta;
}

function fmtMoney(val: number, decimals = 2): string {
  return Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtMoneyPlain(val: number): string {
  return Number(val || 0).toFixed(2);
}

export function buildAccessoryPoPrintHtml(po: PrintablePoData): string {
  const meta = po.meta ?? {};
  const title = (meta.documentTitle || getDefaultDocumentTitle(po.department, po.category)).toUpperCase();
  const poDateStr = formatDateDdMmYyyy(meta.poDate || po.createdAt || new Date()) || '';
  const deliveryDateStr = formatDateDdMmYyyy(po.expectedDelivery) || '';
  const deliveryToName = meta.deliveryToName || AYNGARAN_COMPANY_PROFILE.deliveryToName;
  const deliveryToAddress = meta.deliveryToAddress || AYNGARAN_COMPANY_PROFILE.deliveryToAddress;
  const declaration = meta.declarationText?.trim() || DEFAULT_PO_DECLARATION;
  const qtyHeader = resolveQtyHeaderLabel(po.items, meta);
  const currency = po.currency || 'INR';

  const totals = computeAccessoryPoTotals({
    items: po.items,
    defaultTaxPct: po.taxPct,
    supplierGst: po.supplierGst,
    gstMode: meta.gstMode ?? 'AUTO',
    autoRoundOff: Boolean(meta.autoRoundOff),
    manualRoundOff: Number(meta.roundOff ?? 0),
    currency,
  });

  const escapeHtml = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const rowsHtml = po.items
    .map((it, idx) => {
      const orderStyleFallback = [po.buyerPoNumber || po.orderNo, po.styleNumber].filter(Boolean).join(' - ');
      const orderStyleText = (it.orderStyle ?? '').trim() || (orderStyleFallback !== 'General' ? orderStyleFallback : '');
      const rowAmt = Number((Number(it.qty || 0) * Number(it.rate || 0)).toFixed(2));
      const rowGst = it.gstPct !== undefined && it.gstPct !== null && String(it.gstPct) !== '' ? Number(it.gstPct) : po.taxPct;
      const specExtra = it.spec && it.spec.trim() && it.spec.trim() !== (it.size || '').trim() ? `<div class="spec">${escapeHtml(it.spec)}</div>` : '';
      return `
        <tr>
          <td class="col-sno">${idx + 1}</td>
          <td class="col-order">${escapeHtml(orderStyleText).replace(/\n/g, '<br/>')}</td>
          <td class="col-item">${escapeHtml(it.item)}${specExtra}</td>
          <td class="col-color">${escapeHtml(it.colour || '')}</td>
          <td class="col-size">${escapeHtml(it.size || '')}</td>
          <td class="col-qty">${Number(it.qty || 0) > 0 ? escapeHtml(Number.isInteger(Number(it.qty)) ? String(it.qty) : Number(it.qty).toFixed(2)) : ''}</td>
          <td class="col-rate">${Number(it.rate || 0) > 0 ? fmtMoneyPlain(Number(it.rate)) : ''}</td>
          <td class="col-gst">${rowGst > 0 ? escapeHtml(rowGst) : ''}</td>
          <td class="col-amt">${rowAmt > 0 ? fmtMoneyPlain(rowAmt) : ''}</td>
        </tr>
      `;
    })
    .join('');

  const fillerHeight = Math.max(40, 390 - po.items.length * 46);
  const supplierAddrLines = [po.supplierAddress, po.supplierCity].filter(Boolean).join('\n');
  const deliveryAddrHtml = escapeHtml(deliveryToAddress).replace(/\n/g, '<br/>');
  const declarationLines = declaration
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `<div class="decl-line">${escapeHtml(l)}</div>`)
    .join('');

  const taxRowsHtml = totals.isInterState
    ? `<div class="tax-row"><span>IGST Amount :</span><span class="tax-val">${fmtMoney(totals.igstAmount)}</span></div>`
    : `
      <div class="tax-row"><span>CGST Amount :</span><span class="tax-val">${fmtMoney(totals.cgstAmount)}</span></div>
      <div class="tax-row"><span>SGST Amount :</span><span class="tax-val">${fmtMoney(totals.sgstAmount)}</span></div>
    `;

  const roundOffDisplay = Math.abs(totals.roundOff) >= 0.005 ? fmtMoney(totals.roundOff) : '';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)} - ${escapeHtml(po.poNumber || 'DRAFT')}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    font-family: "Times New Roman", Times, Georgia, serif;
    color: #000;
    background: #fff;
    font-size: 12px;
    line-height: 1.3;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet { width: 100%; max-width: 190mm; margin: 0 auto; }
  .doc-title {
    text-align: center;
    font-size: 14px;
    font-weight: 700;
    text-decoration: underline;
    letter-spacing: 0.4px;
    margin: 4px 0 8px;
  }
  .outer {
    border: 1.4px solid #000;
    width: 100%;
  }
  .row-split {
    display: flex;
    border-bottom: 1px solid #000;
  }
  .company-cell {
    width: 59%;
    border-right: 1px solid #000;
    padding: 7px 9px;
  }
  .company-name {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.5px;
    line-height: 1.1;
    margin-bottom: 3px;
  }
  .meta-cell {
    width: 41%;
    padding: 7px 10px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    font-size: 12px;
  }
  .meta-line { padding: 3px 0; }
  .to-cell {
    width: 52%;
    border-right: 1px solid #000;
    padding: 6px 9px;
    min-height: 82px;
  }
  .del-cell {
    width: 48%;
    padding: 6px 9px;
    min-height: 82px;
  }
  .party-name { font-size: 13.5px; font-weight: 700; margin: 2px 0; text-transform: uppercase; }
  .party-addr { font-size: 11.5px; white-space: pre-line; }
  table.items {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 11.5px;
  }
  table.items th {
    border-bottom: 1px solid #000;
    border-right: 1px solid #000;
    padding: 4px 4px;
    font-weight: 700;
    text-align: left;
  }
  table.items th:last-child, table.items td:last-child { border-right: none; }
  table.items td {
    border-right: 1px solid #000;
    padding: 5px 5px;
    vertical-align: top;
    word-wrap: break-word;
  }
  table.items tr.filler td { height: ${fillerHeight}px; padding: 0; }
  .col-sno { width: 5%; text-align: left; }
  .col-order { width: 22%; }
  .col-item { width: 18%; }
  .col-color { width: 10%; }
  .col-size { width: 9%; }
  .col-qty { width: 11%; text-align: right; }
  .col-rate { width: 8%; text-align: right; }
  .col-gst { width: 6%; text-align: right; }
  .col-amt { width: 11%; text-align: right; }
  table.items th.col-qty, table.items th.col-rate, table.items th.col-gst, table.items th.col-amt { text-align: right; }
  .spec { font-size: 10px; color: #333; margin-top: 2px; }
  .total-row td {
    border-top: 1px solid #000;
    border-bottom: 1px solid #000;
    font-weight: 700;
    padding: 4px 5px;
  }
  .words-cell {
    width: 62%;
    border-right: 1px solid #000;
    padding: 8px 9px;
  }
  .words-label { font-weight: 700; margin-bottom: 6px; font-size: 12px; }
  .words-val { font-weight: 700; font-size: 11.5px; text-transform: uppercase; }
  .tax-cell {
    width: 38%;
    padding: 6px 9px 4px;
    font-size: 12px;
  }
  .tax-row {
    display: flex;
    justify-content: space-between;
    padding: 2px 0;
    font-weight: 700;
  }
  .tax-val { min-width: 78px; text-align: right; font-weight: 700; }
  .net-row {
    margin-top: 4px;
    padding-top: 4px;
    border-top: 1px solid #000;
    font-size: 13px;
  }
  .footer-split {
    display: flex;
    min-height: 118px;
  }
  .decl-cell {
    width: 41%;
    border-right: 1px solid #000;
    padding: 7px 9px;
    font-size: 11px;
  }
  .decl-title { font-weight: 700; text-decoration: underline; margin-bottom: 4px; font-size: 12px; }
  .decl-line { margin-bottom: 3px; line-height: 1.25; }
  .sig-cell {
    width: 59%;
    padding: 7px 10px 8px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .for-company {
    text-align: right;
    font-weight: 700;
    font-size: 13px;
  }
  .sig-grid {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    margin-top: 26px;
    font-size: 11.5px;
  }
  .sig-block { width: 32%; }
  .sig-block.center { text-align: center; }
  .sig-block.right { text-align: right; }
  .sig-name { min-height: 18px; font-size: 11px; text-transform: uppercase; margin-bottom: 22px; }
  .sig-label { font-weight: 700; }
  .printed-on { margin-top: 5px; font-size: 11.5px; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="doc-title">${escapeHtml(title)}</div>
    <div class="outer">
      <div class="row-split">
        <div class="company-cell">
          <div class="company-name">${escapeHtml(AYNGARAN_COMPANY_PROFILE.name)}</div>
          <div>${escapeHtml(AYNGARAN_COMPANY_PROFILE.tagline)} ${escapeHtml(AYNGARAN_COMPANY_PROFILE.addressLine1)}</div>
          <div>${escapeHtml(AYNGARAN_COMPANY_PROFILE.addressLine2)}</div>
          <div>Phone No : ${escapeHtml(AYNGARAN_COMPANY_PROFILE.phone)}</div>
          <div>Mail Id : ${escapeHtml(AYNGARAN_COMPANY_PROFILE.email)}</div>
          <div><b>GST No.: ${escapeHtml(AYNGARAN_COMPANY_PROFILE.gstNo)}</b></div>
        </div>
        <div class="meta-cell">
          <div class="meta-line"><b>PO No.:</b> ${escapeHtml(po.poNumber || '')}</div>
          <div class="meta-line"><b>PO Date.:</b> ${escapeHtml(poDateStr)}</div>
          <div class="meta-line"><b>Delivery Date.:</b> ${escapeHtml(deliveryDateStr)}</div>
        </div>
      </div>

      <div class="row-split">
        <div class="to-cell">
          <div><b>To</b></div>
          <div class="party-name">${escapeHtml(po.supplierName || '')}</div>
          <div class="party-addr">${escapeHtml(supplierAddrLines)}</div>
          <div style="margin-top:4px;"><b>GST IN :</b> ${escapeHtml(po.supplierGst || '')}</div>
        </div>
        <div class="del-cell">
          <div><b>Delivery To</b></div>
          <div class="party-name">${escapeHtml(deliveryToName)}</div>
          <div class="party-addr">${deliveryAddrHtml}</div>
        </div>
      </div>

      <table class="items">
        <thead>
          <tr>
            <th class="col-sno">SNo</th>
            <th class="col-order">Order / Style</th>
            <th class="col-item">Item Description</th>
            <th class="col-color">Color</th>
            <th class="col-size">Size</th>
            <th class="col-qty">${escapeHtml(qtyHeader)}</th>
            <th class="col-rate">Rate</th>
            <th class="col-gst">GST %</th>
            <th class="col-amt">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="filler">
            <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
          </tr>
          <tr class="total-row">
            <td colspan="5" style="text-align:right; padding-right:16px;">Total :</td>
            <td class="col-qty">${totals.totalQty > 0 ? escapeHtml(Number.isInteger(totals.totalQty) ? String(totals.totalQty) : totals.totalQty.toFixed(2)) : ''}</td>
            <td></td>
            <td></td>
            <td class="col-amt">${totals.subtotal > 0 ? fmtMoneyPlain(totals.subtotal) : ''}</td>
          </tr>
        </tbody>
      </table>

      <div class="row-split">
        <div class="words-cell">
          <div class="words-label">Amount in Words</div>
          <div class="words-val">${totals.netAmount > 0 ? escapeHtml(totals.amountInWords) : ''}</div>
        </div>
        <div class="tax-cell">
          ${taxRowsHtml}
          <div class="tax-row"><span>Round Off :</span><span class="tax-val">${roundOffDisplay}</span></div>
          <div class="tax-row net-row"><span>Net Amount :</span><span class="tax-val">${totals.netAmount > 0 ? fmtMoneyPlain(totals.netAmount) : ''}</span></div>
        </div>
      </div>

      <div class="footer-split">
        <div class="decl-cell">
          <div class="decl-title">Declaration:</div>
          ${declarationLines}
        </div>
        <div class="sig-cell">
          <div class="for-company">For ${escapeHtml(AYNGARAN_COMPANY_PROFILE.name)}</div>
          <div class="sig-grid">
            <div class="sig-block">
              <div class="sig-name">${escapeHtml(meta.preparedByName || '')}</div>
              <div class="sig-label">Prepared By</div>
            </div>
            <div class="sig-block center">
              <div class="sig-name">${escapeHtml(meta.verifiedByName || '')}</div>
              <div class="sig-label">Verified By</div>
            </div>
            <div class="sig-block right">
              <div class="sig-name">${escapeHtml(meta.authorisedByName || po.approvedBy || '')}</div>
              <div class="sig-label">Authorised Signatory</div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="printed-on">Printed on : ${escapeHtml(formatPrintedTimestamp())}</div>
  </div>
</body>
</html>`;
}

export function printAccessoryPoDocument(po: PrintablePoData): void {
  if (typeof document === 'undefined') return;
  const html = buildAccessoryPoPrintHtml(po);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    }
  }, 250);
}

export function AccessoryPoDocument({ po }: { po: PrintablePoData }) {
  const meta = po.meta ?? {};
  const title = (meta.documentTitle || getDefaultDocumentTitle(po.department, po.category)).toUpperCase();
  const poDateStr = formatDateDdMmYyyy(meta.poDate || po.createdAt || new Date()) || '';
  const deliveryDateStr = formatDateDdMmYyyy(po.expectedDelivery) || '';
  const deliveryToName = meta.deliveryToName || AYNGARAN_COMPANY_PROFILE.deliveryToName;
  const deliveryToAddress = meta.deliveryToAddress || AYNGARAN_COMPANY_PROFILE.deliveryToAddress;
  const declaration = meta.declarationText?.trim() || DEFAULT_PO_DECLARATION;
  const qtyHeader = resolveQtyHeaderLabel(po.items, meta);
  const currency = po.currency || 'INR';

  const totals = computeAccessoryPoTotals({
    items: po.items,
    defaultTaxPct: po.taxPct,
    supplierGst: po.supplierGst,
    gstMode: meta.gstMode ?? 'AUTO',
    autoRoundOff: Boolean(meta.autoRoundOff),
    manualRoundOff: Number(meta.roundOff ?? 0),
    currency,
  });

  const fillerRows = Math.max(0, 6 - po.items.length);
  const declarationLines = declaration
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <div className="bg-white text-black font-serif text-[12px] leading-snug overflow-x-auto">
      <div className="min-w-[700px] mx-auto p-1">
        <div className="text-center font-bold underline tracking-wide text-[14px] mb-2">
          {title}
        </div>

        <div className="border-[1.5px] border-black">
          {/* Header Row: Company Info | PO Meta */}
          <div className="grid grid-cols-12 border-b border-black">
            <div className="col-span-7 border-r border-black px-3 py-2 space-y-0.5">
              <div className="text-[20px] font-bold tracking-wide leading-tight">
                {AYNGARAN_COMPANY_PROFILE.name}
              </div>
              <div className="text-[11.5px]">
                {AYNGARAN_COMPANY_PROFILE.tagline} {AYNGARAN_COMPANY_PROFILE.addressLine1}
              </div>
              <div className="text-[11.5px]">{AYNGARAN_COMPANY_PROFILE.addressLine2}</div>
              <div className="text-[11.5px]">Phone No : {AYNGARAN_COMPANY_PROFILE.phone}</div>
              <div className="text-[11.5px]">Mail Id : {AYNGARAN_COMPANY_PROFILE.email}</div>
              <div className="text-[11.5px] font-bold">
                GST No.: {AYNGARAN_COMPANY_PROFILE.gstNo}
              </div>
            </div>
            <div className="col-span-5 px-3 py-2 flex flex-col justify-between text-[12px]">
              <div className="py-1">
                <span className="font-bold">PO No.:</span> {po.poNumber || ''}
              </div>
              <div className="py-1">
                <span className="font-bold">PO Date.:</span> {poDateStr}
              </div>
              <div className="py-1">
                <span className="font-bold">Delivery Date.:</span> {deliveryDateStr}
              </div>
            </div>
          </div>

          {/* Party Row: To (Supplier) | Delivery To */}
          <div className="grid grid-cols-12 border-b border-black min-h-[82px]">
            <div className="col-span-6 border-r border-black px-3 py-2 space-y-0.5">
              <div className="font-bold">To</div>
              <div className="font-bold text-[13px] uppercase">{po.supplierName || ''}</div>
              {(po.supplierAddress || po.supplierCity) && (
                <div className="text-[11.5px] whitespace-pre-line">
                  {[po.supplierAddress, po.supplierCity].filter(Boolean).join('\n')}
                </div>
              )}
              <div className="pt-1 text-[11.5px]">
                <span className="font-bold">GST IN :</span> {po.supplierGst || ''}
              </div>
            </div>
            <div className="col-span-6 px-3 py-2 space-y-0.5">
              <div className="font-bold">Delivery To</div>
              <div className="font-bold text-[13px] uppercase">{deliveryToName}</div>
              <div className="text-[11.5px] whitespace-pre-line">{deliveryToAddress}</div>
            </div>
          </div>

          {/* Line Items Table (9 columns matching PO No. 2047) */}
          <table className="w-full border-collapse table-fixed text-[11.5px]">
            <thead>
              <tr className="border-b border-black font-bold">
                <th className="w-[5%] border-r border-black px-1.5 py-1 text-left">SNo</th>
                <th className="w-[22%] border-r border-black px-1.5 py-1 text-left">Order / Style</th>
                <th className="w-[18%] border-r border-black px-1.5 py-1 text-left">Item Description</th>
                <th className="w-[10%] border-r border-black px-1.5 py-1 text-left">Color</th>
                <th className="w-[9%] border-r border-black px-1.5 py-1 text-left">Size</th>
                <th className="w-[11%] border-r border-black px-1.5 py-1 text-right">{qtyHeader}</th>
                <th className="w-[8%] border-r border-black px-1.5 py-1 text-right">Rate</th>
                <th className="w-[6%] border-r border-black px-1.5 py-1 text-right">GST %</th>
                <th className="w-[11%] px-1.5 py-1 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {po.items.map((it, idx) => {
                const fallbackOrderStyle = [po.buyerPoNumber || (po.orderNo !== 'General' ? po.orderNo : ''), po.styleNumber]
                  .filter(Boolean)
                  .join(' - ');
                const orderStyleText = (it.orderStyle ?? '').trim() || fallbackOrderStyle;
                const rowAmt = Number((Number(it.qty || 0) * Number(it.rate || 0)).toFixed(2));
                const rowGst =
                  it.gstPct !== undefined && it.gstPct !== null && String(it.gstPct) !== ''
                    ? Number(it.gstPct)
                    : po.taxPct;
                return (
                  <tr key={idx}>
                    <td className="border-r border-black px-1.5 py-1.5 align-top">{idx + 1}</td>
                    <td className="border-r border-black px-1.5 py-1.5 align-top whitespace-pre-line break-words">
                      {orderStyleText}
                    </td>
                    <td className="border-r border-black px-1.5 py-1.5 align-top break-words">
                      <div>{it.item}</div>
                      {it.spec && it.spec.trim() && it.spec.trim() !== (it.size || '').trim() && (
                        <div className="text-[10px] text-neutral-700 mt-0.5">{it.spec}</div>
                      )}
                    </td>
                    <td className="border-r border-black px-1.5 py-1.5 align-top break-words">{it.colour || ''}</td>
                    <td className="border-r border-black px-1.5 py-1.5 align-top break-words">{it.size || ''}</td>
                    <td className="border-r border-black px-1.5 py-1.5 align-top text-right">
                      {Number(it.qty || 0) > 0
                        ? Number.isInteger(Number(it.qty))
                          ? String(it.qty)
                          : Number(it.qty).toFixed(2)
                        : ''}
                    </td>
                    <td className="border-r border-black px-1.5 py-1.5 align-top text-right">
                      {Number(it.rate || 0) > 0 ? fmtMoneyPlain(Number(it.rate)) : ''}
                    </td>
                    <td className="border-r border-black px-1.5 py-1.5 align-top text-right">
                      {rowGst > 0 ? rowGst : ''}
                    </td>
                    <td className="px-1.5 py-1.5 align-top text-right">
                      {rowAmt > 0 ? fmtMoneyPlain(rowAmt) : ''}
                    </td>
                  </tr>
                );
              })}
              {fillerRows > 0 && (
                <tr aria-hidden="true">
                  <td className="border-r border-black" style={{ height: `${fillerRows * 30}px` }} />
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td />
                </tr>
              )}
              <tr className="border-t border-b border-black font-bold">
                <td colSpan={5} className="border-r border-black px-3 py-1 text-right">
                  Total :
                </td>
                <td className="border-r border-black px-1.5 py-1 text-right">
                  {totals.totalQty > 0
                    ? Number.isInteger(totals.totalQty)
                      ? String(totals.totalQty)
                      : totals.totalQty.toFixed(2)
                    : ''}
                </td>
                <td className="border-r border-black px-1.5 py-1" />
                <td className="border-r border-black px-1.5 py-1" />
                <td className="px-1.5 py-1 text-right">
                  {totals.subtotal > 0 ? fmtMoneyPlain(totals.subtotal) : ''}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Amount in Words & GST Totals */}
          <div className="grid grid-cols-12 border-b border-black">
            <div className="col-span-7 border-r border-black px-3 py-2">
              <div className="font-bold text-[12px] mb-1">Amount in Words</div>
              <div className="font-bold text-[11.5px] uppercase">
                {totals.netAmount > 0 ? totals.amountInWords : ''}
              </div>
            </div>
            <div className="col-span-5 px-3 py-1.5 text-[12px] font-bold space-y-0.5">
              {totals.isInterState ? (
                <div className="flex justify-between">
                  <span>IGST Amount :</span>
                  <span>{fmtMoney(totals.igstAmount)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span>CGST Amount :</span>
                    <span>{fmtMoney(totals.cgstAmount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SGST Amount :</span>
                    <span>{fmtMoney(totals.sgstAmount)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span>Round Off :</span>
                <span>{Math.abs(totals.roundOff) >= 0.005 ? fmtMoney(totals.roundOff) : ''}</span>
              </div>
              <div className="flex justify-between border-t border-black pt-1 mt-1 text-[13px]">
                <span>Net Amount :</span>
                <span>{totals.netAmount > 0 ? fmtMoneyPlain(totals.netAmount) : ''}</span>
              </div>
            </div>
          </div>

          {/* Declaration & Signatures */}
          <div className="grid grid-cols-12 min-h-[116px]">
            <div className="col-span-5 border-r border-black px-3 py-2 text-[11px]">
              <div className="font-bold underline text-[12px] mb-1">Declaration:</div>
              <div className="space-y-0.5">
                {declarationLines.map((line, i) => (
                  <div key={i} className="leading-snug">{line}</div>
                ))}
              </div>
            </div>
            <div className="col-span-7 px-3 py-2 flex flex-col justify-between">
              <div className="text-right font-bold text-[13px]">
                For {AYNGARAN_COMPANY_PROFILE.name}
              </div>
              <div className="grid grid-cols-3 gap-2 pt-4 text-[11.5px] items-end">
                <div>
                  <div className="min-h-[30px] text-[11px] uppercase">{meta.preparedByName || ''}</div>
                  <div className="font-bold">Prepared By</div>
                </div>
                <div className="text-center">
                  <div className="min-h-[30px] text-[11px] uppercase">{meta.verifiedByName || ''}</div>
                  <div className="font-bold">Verified By</div>
                </div>
                <div className="text-right">
                  <div className="min-h-[30px] text-[11px] uppercase">{meta.authorisedByName || po.approvedBy || ''}</div>
                  <div className="font-bold">Authorised Signatory</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-1 text-[11px]">Printed on : {formatPrintedTimestamp()}</div>
      </div>
    </div>
  );
}
