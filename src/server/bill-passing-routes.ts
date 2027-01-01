import type { Express, RequestHandler, Response } from 'express';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import {
  billApprovalRules,
  grnReceipts,
  journalEntries,
  journalEntryLines,
  ledgerMappingMaster,
  orders,
  purchaseOrders,
  supplierBillApprovals,
  supplierBillExceptions,
  supplierBillLines,
  supplierBillPayments,
  supplierBillPoLinks,
  supplierBills,
  suppliers,
} from '../db/schema.ts';
import { extractSupplierBillWithGemini } from './gemini.ts';
import {
  autoMatchSupplier,
  computeDueDate,
  computeSha256Hash,
  ensureBillPassingDefaults,
  generateNextBillNumber,
  getBillFullDetails,
  postBillJournalTransaction,
  recalculateBillVerification,
  recordBillPaymentTransaction,
  resolveLedgerMapping,
  round2,
  type BillActor,
} from './bill-passing-service.ts';

type AuthReq = AuthRequest;

export interface BillPassingRouteDeps {
  requireAuth: RequestHandler;
  denyBuyer: (req: AuthRequest, res: Response) => boolean;
  denySupplier: (req: AuthRequest, res: Response) => boolean;
  checkPermission: (
    req: AuthRequest,
    res: Response,
    moduleKey: string,
    action: 'canView' | 'canCreate' | 'canEdit' | 'canApprove' | 'canDelete' | 'canExport',
  ) => Promise<boolean>;
  logActivity: (
    req: AuthRequest,
    moduleKey: string,
    action: string,
    entityType?: string,
    entityId?: string | number,
    details?: string,
  ) => Promise<void>;
  sendError: (res: Response, err: unknown, fallback: string) => void;
}

const ALLOWED_BILL_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

function getActor(req: AuthReq): BillActor {
  return {
    userId: req.erpUser?.id ?? null,
    username: req.erpUser?.username || req.erpUser?.email || 'system',
    role: req.erpUser?.role || 'Accounts Manager',
    fullName: req.erpUser?.fullName || '',
  };
}

function sanitizeDownloadFilename(name: string): string {
  return String(name || 'invoice')
    .replace(/[\r\n"\\/]/g, '_')
    .replace(/[^a-zA-Z0-9._\- ]/g, '')
    .slice(0, 120) || 'invoice';
}

export function registerBillPassingRoutes(app: Express, deps: BillPassingRouteDeps) {
  const { requireAuth, denyBuyer, denySupplier, checkPermission, logActivity, sendError } = deps;

  // Guard helper for internal bill passing read
  async function guardView(req: AuthReq, res: Response): Promise<boolean> {
    if (denyBuyer(req, res) || denySupplier(req, res)) return false;
    return checkPermission(req, res, 'billpass', 'canView');
  }

  // ================= REFERENCE DATA =================
  app.get('/api/bill-passing/reference-data', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      await ensureBillPassingDefaults();
      const [supList, poList, orderList, mappings, rules] = await Promise.all([
        db
          .select({
            id: suppliers.id,
            supplierCode: suppliers.supplierCode,
            companyName: suppliers.companyName,
            category: suppliers.category,
            gstNumber: suppliers.gstNumber,
            paymentTerms: suppliers.paymentTerms,
            city: suppliers.city,
          })
          .from(suppliers)
          .orderBy(suppliers.companyName),
        db
          .select({
            id: purchaseOrders.id,
            poNumber: purchaseOrders.poNumber,
            supplierId: purchaseOrders.supplierId,
            orderId: purchaseOrders.orderId,
            department: purchaseOrders.department,
            category: purchaseOrders.category,
            subtotal: purchaseOrders.subtotal,
            taxPct: purchaseOrders.taxPct,
            taxAmount: purchaseOrders.taxAmount,
            totalAmount: purchaseOrders.totalAmount,
            status: purchaseOrders.status,
            expectedDelivery: purchaseOrders.expectedDelivery,
          })
          .from(purchaseOrders)
          .orderBy(desc(purchaseOrders.id)),
        db
          .select({
            id: orders.id,
            orderNo: orders.orderNo,
            styleNumber: orders.styleNumber,
            buyerId: orders.buyerId,
          })
          .from(orders)
          .orderBy(desc(orders.id)),
        db.select().from(ledgerMappingMaster).orderBy(ledgerMappingMaster.budgetHead),
        db.select().from(billApprovalRules).orderBy(billApprovalRules.stepOrder),
      ]);
      res.json({ suppliers: supList, purchaseOrders: poList, orders: orderList, ledgerMappings: mappings, approvalRules: rules });
    } catch (err) {
      sendError(res, err, 'Failed to load reference data.');
    }
  });

  // ================= DASHBOARD & BILLS LIST =================
  app.get('/api/bill-passing/dashboard', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      await ensureBillPassingDefaults();
      const rows = await db
        .select({
          id: supplierBills.id,
          billNumber: supplierBills.billNumber,
          fileName: supplierBills.fileName,
          mimeType: supplierBills.mimeType,
          supplierId: supplierBills.supplierId,
          supplierName: supplierBills.supplierName,
          supplierCode: supplierBills.supplierCode,
          supplierGstin: supplierBills.supplierGstin,
          invoiceNumber: supplierBills.invoiceNumber,
          invoiceDate: supplierBills.invoiceDate,
          dueDate: supplierBills.dueDate,
          currency: supplierBills.currency,
          taxableAmount: supplierBills.taxableAmount,
          cgstAmount: supplierBills.cgstAmount,
          sgstAmount: supplierBills.sgstAmount,
          igstAmount: supplierBills.igstAmount,
          totalInvoiceAmount: supplierBills.totalInvoiceAmount,
          netPayableAmount: supplierBills.netPayableAmount,
          paidAmount: supplierBills.paidAmount,
          advanceAdjusted: supplierBills.advanceAdjusted,
          creditNoteAmount: supplierBills.creditNoteAmount,
          debitNoteAmount: supplierBills.debitNoteAmount,
          outstandingAmount: supplierBills.outstandingAmount,
          status: supplierBills.status,
          extractionStatus: supplierBills.extractionStatus,
          confidenceScore: supplierBills.confidenceScore,
          poMatchStatus: supplierBills.poMatchStatus,
          grnMatchStatus: supplierBills.grnMatchStatus,
          budgetStatus: supplierBills.budgetStatus,
          budgetCategory: supplierBills.budgetCategory,
          department: supplierBills.department,
          accountClassification: supplierBills.accountClassification,
          pnlGroup: supplierBills.pnlGroup,
          isPostedToAccounts: supplierBills.isPostedToAccounts,
          duplicateOfBillId: supplierBills.duplicateOfBillId,
          poReferencesJson: supplierBills.poReferencesJson,
          createdByUsername: supplierBills.createdByUsername,
          createdAt: supplierBills.createdAt,
        })
        .from(supplierBills)
        .orderBy(desc(supplierBills.id));

      const openExceptions = await db
        .select({
          id: supplierBillExceptions.id,
          billId: supplierBillExceptions.billId,
          exceptionType: supplierBillExceptions.exceptionType,
          severity: supplierBillExceptions.severity,
          differenceAmount: supplierBillExceptions.differenceAmount,
        })
        .from(supplierBillExceptions)
        .where(eq(supplierBillExceptions.status, 'Open'));

      const exCountByBill = new Map<number, number>();
      for (const ex of openExceptions) {
        exCountByBill.set(ex.billId, (exCountByBill.get(ex.billId) ?? 0) + 1);
      }

      const poLinks = await db
        .select({
          billId: supplierBillPoLinks.billId,
          poNumber: supplierBillPoLinks.poNumber,
        })
        .from(supplierBillPoLinks);
      const poNumsByBill = new Map<number, string[]>();
      for (const l of poLinks) {
        const arr = poNumsByBill.get(l.billId) ?? [];
        if (l.poNumber) arr.push(l.poNumber);
        poNumsByBill.set(l.billId, arr);
      }

      // Apply filters
      const qSupplier = String(req.query.supplier || '').trim().toLowerCase();
      const qStatus = String(req.query.status || '').trim();
      const qDept = String(req.query.department || '').trim().toLowerCase();
      const qPo = String(req.query.poNumber || '').trim().toLowerCase();
      const qFrom = String(req.query.dateFrom || '').trim();
      const qTo = String(req.query.dateTo || '').trim();
      const qSearch = String(req.query.search || '').trim().toLowerCase();
      const qMinAmt = req.query.minAmount ? Number(req.query.minAmount) : null;
      const qMaxAmt = req.query.maxAmount ? Number(req.query.maxAmount) : null;

      const enriched = rows.map((r) => ({
        ...r,
        openExceptionsCount: exCountByBill.get(r.id) ?? 0,
        linkedPoNumbers: poNumsByBill.get(r.id) ?? [],
      }));

      const filtered = enriched.filter((r) => {
        if (qSupplier && !r.supplierName.toLowerCase().includes(qSupplier) && String(r.supplierId ?? '') !== qSupplier) {
          return false;
        }
        if (qStatus && r.status !== qStatus) return false;
        if (qDept && r.department.toLowerCase() !== qDept) return false;
        if (qPo && !r.linkedPoNumbers.some((p) => p.toLowerCase().includes(qPo)) && !r.poReferencesJson.toLowerCase().includes(qPo)) {
          return false;
        }
        if (qFrom && r.invoiceDate && r.invoiceDate < qFrom) return false;
        if (qTo && r.invoiceDate && r.invoiceDate > qTo) return false;
        if (qMinAmt !== null && Number.isFinite(qMinAmt) && r.totalInvoiceAmount < qMinAmt) return false;
        if (qMaxAmt !== null && Number.isFinite(qMaxAmt) && r.totalInvoiceAmount > qMaxAmt) return false;
        if (qSearch) {
          const hay = `${r.billNumber} ${r.invoiceNumber} ${r.supplierName} ${r.supplierGstin} ${r.budgetCategory} ${r.linkedPoNumbers.join(' ')}`.toLowerCase();
          if (!hay.includes(qSearch)) return false;
        }
        return true;
      });

      const activeBills = rows.filter((r) => r.status !== 'Rejected' && r.status !== 'Duplicate Blocked');
      const kpis = {
        totalBillsUploaded: rows.length,
        pendingVerification: rows.filter((r) =>
          ['Uploaded', 'Extracted', 'Purchase Verified', 'PO Matched', 'GRN Verified', 'Budget Checked', 'Accounts Verified', 'Returned'].includes(r.status),
        ).length,
        pendingApproval: rows.filter((r) => ['Pending MD Approval', 'Approved'].includes(r.status)).length,
        billPassedCount: rows.filter((r) => ['Bill Passed', 'Partially Paid', 'Paid'].includes(r.status)).length,
        poMismatches: rows.filter((r) => r.poMatchStatus === 'Mismatch' || r.poMatchStatus === 'Missing PO').length,
        grnMismatches: rows.filter((r) => r.grnMatchStatus === 'Mismatch' || r.grnMatchStatus === 'Missing GRN').length,
        budgetOverruns: rows.filter((r) => r.budgetStatus === 'Overrun').length,
        duplicateAlerts: rows.filter((r) => Boolean(r.duplicateOfBillId) || r.status === 'Duplicate Blocked').length,
        approvedPayableValue: round2(
          activeBills.filter((r) => r.isPostedToAccounts).reduce((s, r) => s + r.netPayableAmount, 0),
        ),
        outstandingPayable: round2(
          activeBills.filter((r) => r.isPostedToAccounts).reduce((s, r) => s + r.outstandingAmount, 0),
        ),
        paidValue: round2(
          activeBills.reduce((s, r) => s + r.paidAmount, 0),
        ),
        openExceptionsCount: openExceptions.length,
      };

      res.json({ kpis, bills: filtered });
    } catch (err) {
      sendError(res, err, 'Failed to load bill passing dashboard.');
    }
  });

  app.get('/api/bill-passing/bills', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      const rows = await db
        .select({
          id: supplierBills.id,
          billNumber: supplierBills.billNumber,
          supplierId: supplierBills.supplierId,
          supplierName: supplierBills.supplierName,
          invoiceNumber: supplierBills.invoiceNumber,
          invoiceDate: supplierBills.invoiceDate,
          dueDate: supplierBills.dueDate,
          totalInvoiceAmount: supplierBills.totalInvoiceAmount,
          netPayableAmount: supplierBills.netPayableAmount,
          outstandingAmount: supplierBills.outstandingAmount,
          status: supplierBills.status,
          poMatchStatus: supplierBills.poMatchStatus,
          grnMatchStatus: supplierBills.grnMatchStatus,
          budgetStatus: supplierBills.budgetStatus,
          isPostedToAccounts: supplierBills.isPostedToAccounts,
        })
        .from(supplierBills)
        .orderBy(desc(supplierBills.id));
      res.json({ bills: rows });
    } catch (err) {
      sendError(res, err, 'Failed to fetch supplier bills.');
    }
  });

  // ================= SINGLE BILL DETAILS & ORIGINAL FILE =================
  app.get('/api/bill-passing/bills/:id', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid bill ID.' });
        return;
      }
      const details = await getBillFullDetails(id);
      if (!details) {
        res.status(404).json({ error: 'Supplier bill not found.' });
        return;
      }
      res.json(details);
    } catch (err) {
      sendError(res, err, 'Failed to fetch supplier bill details.');
    }
  });

  app.get('/api/bill-passing/bills/:id/file', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      const id = Number(req.params.id);
      const [row] = await db
        .select({
          fileName: supplierBills.fileName,
          mimeType: supplierBills.mimeType,
          fileDataBase64: supplierBills.fileDataBase64,
        })
        .from(supplierBills)
        .where(eq(supplierBills.id, id))
        .limit(1);
      if (!row || !row.fileDataBase64) {
        res.status(404).json({ error: 'Uploaded invoice file not found.' });
        return;
      }
      const mime = ALLOWED_BILL_MIMES.has(row.mimeType) ? row.mimeType : 'application/octet-stream';
      const buf = Buffer.from(row.fileDataBase64, 'base64');
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${sanitizeDownloadFilename(row.fileName)}"`,
      );
      res.send(buf);
    } catch (err) {
      sendError(res, err, 'Failed to download invoice file.');
    }
  });

  // ================= UPLOAD & AI EXTRACTION =================
  app.post('/api/bill-passing/bills/upload', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canCreate'))) return;
    try {
      await ensureBillPassingDefaults();
      const { fileName, mimeType, base64Data, orderId, poIds, skipAi } = req.body ?? {};
      const cleanName = String(fileName || '').trim().slice(0, 200);
      const cleanMime = String(mimeType || '').trim().toLowerCase();
      const cleanBase64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '').trim();

      if (!cleanName || !cleanBase64) {
        res.status(400).json({ error: 'Please select an invoice file (PDF, JPG, or PNG).' });
        return;
      }
      if (!ALLOWED_BILL_MIMES.has(cleanMime)) {
        res.status(400).json({ error: 'Unsupported file type. Upload PDF, JPG, JPEG, PNG, or WEBP.' });
        return;
      }
      const fileBytes = Buffer.byteLength(cleanBase64, 'base64');
      if (fileBytes <= 0 || fileBytes > MAX_FILE_BYTES) {
        res.status(400).json({ error: 'File size must be between 1 byte and 10 MB.' });
        return;
      }

      const fileHash = computeSha256Hash(cleanBase64);
      const billNumber = await generateNextBillNumber();
      const actor = getActor(req);

      const [created] = await db
        .insert(supplierBills)
        .values({
          billNumber,
          fileName: cleanName,
          mimeType: cleanMime,
          fileSize: fileBytes,
          fileHash,
          fileDataBase64: cleanBase64,
          orderId: orderId ? Number(orderId) || null : null,
          status: 'Uploaded',
          extractionStatus: skipAi ? 'Manual' : 'Pending',
          createdByUserId: actor.userId ?? null,
          createdByUsername: actor.username,
          lastUpdatedBy: actor.username,
        })
        .returning();

      await db.insert(supplierBillApprovals).values({
        billId: created.id,
        stepName: 'Invoice Upload',
        action: 'Uploaded',
        fromStatus: '',
        toStatus: 'Uploaded',
        actorUserId: actor.userId ?? null,
        actorUsername: actor.username,
        actorRole: actor.role,
        comments: `Uploaded ${cleanName} (${Math.round(fileBytes / 1024)} KB).`,
      });

      let extractionError = '';
      if (!skipAi) {
        try {
          const ext = await extractSupplierBillWithGemini(cleanBase64, cleanMime, cleanName);
          const matchedSupplier = await autoMatchSupplier({
            supplierGstin: ext.supplierGstin,
            supplierCode: ext.supplierCode,
            supplierName: ext.supplierName,
          });
          const mappedLedger = await resolveLedgerMapping(
            ext.suggestedCategory || '',
            ext.items.map((i) => i.description).join(' '),
          );
          const payTerms = ext.paymentTerms || matchedSupplier?.paymentTerms || 'Net 30';
          const dueDate = ext.dueDate || computeDueDate(ext.invoiceDate, payTerms);
          const netPayable = round2(ext.netPayableAmount || ext.totalInvoiceAmount);

          await db
            .update(supplierBills)
            .set({
              supplierId: matchedSupplier?.id ?? null,
              supplierName: ext.supplierName || matchedSupplier?.companyName || '',
              supplierCode: ext.supplierCode || matchedSupplier?.supplierCode || '',
              supplierGstin: ext.supplierGstin || matchedSupplier?.gstNumber || '',
              supplierAddress: ext.supplierAddress || matchedSupplier?.address || '',
              paymentTerms: payTerms,
              invoiceNumber: ext.invoiceNumber || '',
              invoiceDate: ext.invoiceDate || '',
              dueDate,
              poReferencesJson: JSON.stringify(ext.poReferences ?? []),
              currency: ext.currency || 'INR',
              pageCount: Math.max(1, Number(ext.pageCount) || 1),
              subtotal: round2(ext.subtotal),
              discountAmount: round2(ext.discountAmount),
              taxableAmount: round2(ext.taxableAmount || ext.subtotal - ext.discountAmount),
              cgstAmount: round2(ext.cgstAmount),
              sgstAmount: round2(ext.sgstAmount),
              igstAmount: round2(ext.igstAmount),
              freightAmount: round2(ext.freightAmount),
              otherCharges: round2(ext.otherCharges),
              roundOff: round2(ext.roundOff),
              totalInvoiceAmount: round2(ext.totalInvoiceAmount),
              netPayableAmount: netPayable,
              outstandingAmount: netPayable,
              budgetCategory: mappedLedger?.budgetHead || ext.suggestedCategory || 'Other Expenses',
              isServiceBill: Boolean(ext.isServiceBill),
              requiresGrn: ext.isServiceBill ? false : (mappedLedger?.requiresGrn ?? true),
              extractionStatus: 'Extracted',
              confidenceScore: round2(ext.confidenceScore),
              unclearFieldsJson: JSON.stringify(ext.unclearFields ?? []),
              warningsJson: JSON.stringify(ext.warnings ?? []),
              rawExtractedJson: JSON.stringify(ext),
              status: 'Extracted',
              updatedAt: new Date(),
            })
            .where(eq(supplierBills.id, created.id));

          if (Array.isArray(ext.items) && ext.items.length > 0) {
            await db.insert(supplierBillLines).values(
              ext.items.map((it, idx) => ({
                billId: created.id,
                lineNo: idx + 1,
                itemCode: String(it.itemCode || ''),
                description: String(it.description || ''),
                hsnSac: String(it.hsnSac || ''),
                qty: Number(it.qty) || 0,
                uom: String(it.uom || 'pcs'),
                rate: Number(it.rate) || 0,
                discount: Number(it.discount) || 0,
                taxableAmount: Number(it.taxableAmount) || 0,
                cgstPct: Number(it.cgstPct) || 0,
                cgstAmount: Number(it.cgstAmount) || 0,
                sgstPct: Number(it.sgstPct) || 0,
                sgstAmount: Number(it.sgstAmount) || 0,
                igstPct: Number(it.igstPct) || 0,
                igstAmount: Number(it.igstAmount) || 0,
                lineTotal: Number(it.lineTotal) || 0,
              })),
            );
          }
        } catch (aiErr) {
          extractionError = aiErr instanceof Error ? aiErr.message : 'AI extraction failed.';
          await db
            .update(supplierBills)
            .set({
              extractionStatus: 'Failed',
              extractionError,
              updatedAt: new Date(),
            })
            .where(eq(supplierBills.id, created.id));
        }
      }

      const overridePoIds = Array.isArray(poIds) ? poIds.map(Number).filter((n) => n > 0) : undefined;
      await recalculateBillVerification(created.id, {
        overridePoIds,
      });

      await logActivity(
        req,
        'billpass',
        'UPLOAD_BILL',
        'supplier_bill',
        created.id,
        `Uploaded ${billNumber} (${cleanName})${extractionError ? ' — extraction failed' : ''}`,
      );

      const details = await getBillFullDetails(created.id);
      res.status(201).json({ ...details, extractionError });
    } catch (err) {
      sendError(res, err, 'Failed to upload supplier bill.');
    }
  });

  // Manual bill creation (no OCR required; runs full duplicate/3-way/budget/ledger/exception engine)
  app.post('/api/bill-passing/bills', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canCreate'))) return;
    try {
      await ensureBillPassingDefaults();
      const body = req.body ?? {};
      const actor = getActor(req);
      const billNumber = await generateNextBillNumber();

      const matchedSupplier = body.supplierId
        ? (await db.select().from(suppliers).where(eq(suppliers.id, Number(body.supplierId))).limit(1))[0] ?? null
        : await autoMatchSupplier({
            supplierGstin: body.supplierGstin,
            supplierCode: body.supplierCode,
            supplierName: body.supplierName,
          });

      const items = Array.isArray(body.lines) ? body.lines : [];
      const subtotal =
        Number(body.subtotal) ||
        round2(items.reduce((s: number, it: Record<string, unknown>) => s + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0));
      const discountAmount = round2(Number(body.discountAmount) || 0);
      const taxableAmount = round2(Number(body.taxableAmount) || Math.max(0, subtotal - discountAmount));
      const cgstAmount = round2(Number(body.cgstAmount) || 0);
      const sgstAmount = round2(Number(body.sgstAmount) || 0);
      const igstAmount = round2(Number(body.igstAmount) || 0);
      const freightAmount = round2(Number(body.freightAmount) || 0);
      const otherCharges = round2(Number(body.otherCharges) || 0);
      const roundOff = round2(Number(body.roundOff) || 0);
      const totalInvoiceAmount = round2(
        Number(body.totalInvoiceAmount) ||
          taxableAmount + cgstAmount + sgstAmount + igstAmount + freightAmount + otherCharges + roundOff,
      );
      const netPayableAmount = round2(Number(body.netPayableAmount) || totalInvoiceAmount);
      const paymentTerms = String(body.paymentTerms || matchedSupplier?.paymentTerms || 'Net 30');
      const invoiceDate = String(body.invoiceDate || new Date().toISOString().slice(0, 10));
      const dueDate = String(body.dueDate || computeDueDate(invoiceDate, paymentTerms));

      const [created] = await db
        .insert(supplierBills)
        .values({
          billNumber,
          supplierId: matchedSupplier?.id ?? null,
          supplierName: String(body.supplierName || matchedSupplier?.companyName || ''),
          supplierCode: String(body.supplierCode || matchedSupplier?.supplierCode || ''),
          supplierGstin: String(body.supplierGstin || matchedSupplier?.gstNumber || ''),
          supplierAddress: String(body.supplierAddress || matchedSupplier?.address || ''),
          paymentTerms,
          invoiceNumber: String(body.invoiceNumber || ''),
          invoiceDate,
          dueDate,
          poReferencesJson: JSON.stringify(Array.isArray(body.poReferences) ? body.poReferences : []),
          currency: String(body.currency || 'INR'),
          subtotal,
          discountAmount,
          taxableAmount,
          cgstAmount,
          sgstAmount,
          igstAmount,
          freightAmount,
          otherCharges,
          roundOff,
          totalInvoiceAmount,
          netPayableAmount,
          outstandingAmount: netPayableAmount,
          orderId: body.orderId ? Number(body.orderId) || null : null,
          budgetCategory: String(body.budgetCategory || 'Fabric'),
          isServiceBill: Boolean(body.isServiceBill),
          requiresGrn: body.requiresGrn !== undefined ? Boolean(body.requiresGrn) : !body.isServiceBill,
          extractionStatus: 'Manual',
          status: 'Extracted',
          remarks: String(body.remarks || ''),
          createdByUserId: actor.userId ?? null,
          createdByUsername: actor.username,
          lastUpdatedBy: actor.username,
        })
        .returning();

      if (items.length > 0) {
        await db.insert(supplierBillLines).values(
          items.map((it: Record<string, unknown>, idx: number) => {
            const qty = Number(it.qty) || 0;
            const rate = Number(it.rate) || 0;
            const disc = Number(it.discount) || 0;
            const taxAmt = Number(it.taxableAmount) || round2(qty * rate - disc);
            const cg = Number(it.cgstAmount) || 0;
            const sg = Number(it.sgstAmount) || 0;
            const ig = Number(it.igstAmount) || 0;
            return {
              billId: created.id,
              lineNo: idx + 1,
              itemCode: String(it.itemCode || ''),
              description: String(it.description || ''),
              hsnSac: String(it.hsnSac || ''),
              qty,
              uom: String(it.uom || 'pcs'),
              rate,
              discount: disc,
              taxableAmount: taxAmt,
              cgstPct: Number(it.cgstPct) || 0,
              cgstAmount: cg,
              sgstPct: Number(it.sgstPct) || 0,
              sgstAmount: sg,
              igstPct: Number(it.igstPct) || 0,
              igstAmount: ig,
              lineTotal: Number(it.lineTotal) || round2(taxAmt + cg + sg + ig),
              linkedPoId: it.linkedPoId ? Number(it.linkedPoId) || null : null,
            };
          }),
        );
      }

      const poIds = Array.isArray(body.poIds) ? body.poIds.map(Number).filter((n: number) => n > 0) : undefined;
      await recalculateBillVerification(created.id, {
        overridePoIds: poIds,
        preserveManualLedger: false,
      });

      await db.insert(supplierBillApprovals).values({
        billId: created.id,
        stepName: 'Invoice Entry',
        action: 'Uploaded',
        fromStatus: '',
        toStatus: 'Extracted',
        actorUserId: actor.userId ?? null,
        actorUsername: actor.username,
        actorRole: actor.role,
        comments: `Created supplier bill ${billNumber} (Inv #${created.invoiceNumber || '—'}).`,
      });

      await logActivity(req, 'billpass', 'CREATE_BILL', 'supplier_bill', created.id, `Created ${billNumber}`);
      const details = await getBillFullDetails(created.id);
      res.status(201).json(details);
    } catch (err) {
      sendError(res, err, 'Failed to create supplier bill.');
    }
  });

  // Re-run AI Extraction on stored uploaded document
  app.post('/api/bill-passing/bills/:id/re-extract', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canEdit'))) return;
    try {
      const id = Number(req.params.id);
      const [bill] = await db.select().from(supplierBills).where(eq(supplierBills.id, id)).limit(1);
      if (!bill) {
        res.status(404).json({ error: 'Supplier bill not found.' });
        return;
      }
      if (!bill.fileDataBase64) {
        res.status(400).json({ error: 'No uploaded document stored for re-extraction.' });
        return;
      }
      if (bill.isPostedToAccounts) {
        res.status(400).json({ error: 'Cannot re-extract a bill that is already posted to accounts.' });
        return;
      }

      const ext = await extractSupplierBillWithGemini(bill.fileDataBase64, bill.mimeType, bill.fileName);
      const matchedSupplier = await autoMatchSupplier({
        supplierGstin: ext.supplierGstin,
        supplierCode: ext.supplierCode,
        supplierName: ext.supplierName,
      });
      const payTerms = ext.paymentTerms || matchedSupplier?.paymentTerms || 'Net 30';
      const dueDate = ext.dueDate || computeDueDate(ext.invoiceDate, payTerms);
      const netPayable = round2(ext.netPayableAmount || ext.totalInvoiceAmount);

      await db
        .update(supplierBills)
        .set({
          supplierId: matchedSupplier?.id ?? bill.supplierId,
          supplierName: ext.supplierName || bill.supplierName,
          supplierCode: ext.supplierCode || matchedSupplier?.supplierCode || bill.supplierCode,
          supplierGstin: ext.supplierGstin || matchedSupplier?.gstNumber || bill.supplierGstin,
          supplierAddress: ext.supplierAddress || matchedSupplier?.address || bill.supplierAddress,
          paymentTerms: payTerms,
          invoiceNumber: ext.invoiceNumber || bill.invoiceNumber,
          invoiceDate: ext.invoiceDate || bill.invoiceDate,
          dueDate,
          poReferencesJson: JSON.stringify(ext.poReferences ?? []),
          currency: ext.currency || 'INR',
          pageCount: Math.max(1, Number(ext.pageCount) || 1),
          subtotal: round2(ext.subtotal),
          discountAmount: round2(ext.discountAmount),
          taxableAmount: round2(ext.taxableAmount || ext.subtotal - ext.discountAmount),
          cgstAmount: round2(ext.cgstAmount),
          sgstAmount: round2(ext.sgstAmount),
          igstAmount: round2(ext.igstAmount),
          freightAmount: round2(ext.freightAmount),
          otherCharges: round2(ext.otherCharges),
          roundOff: round2(ext.roundOff),
          totalInvoiceAmount: round2(ext.totalInvoiceAmount),
          netPayableAmount: netPayable,
          extractionStatus: 'Extracted',
          extractionError: '',
          confidenceScore: round2(ext.confidenceScore),
          unclearFieldsJson: JSON.stringify(ext.unclearFields ?? []),
          warningsJson: JSON.stringify(ext.warnings ?? []),
          rawExtractedJson: JSON.stringify(ext),
          version: bill.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(supplierBills.id, id));

      await db.delete(supplierBillLines).where(eq(supplierBillLines.billId, id));
      if (Array.isArray(ext.items) && ext.items.length > 0) {
        await db.insert(supplierBillLines).values(
          ext.items.map((it, idx) => ({
            billId: id,
            lineNo: idx + 1,
            itemCode: String(it.itemCode || ''),
            description: String(it.description || ''),
            hsnSac: String(it.hsnSac || ''),
            qty: Number(it.qty) || 0,
            uom: String(it.uom || 'pcs'),
            rate: Number(it.rate) || 0,
            discount: Number(it.discount) || 0,
            taxableAmount: Number(it.taxableAmount) || 0,
            cgstPct: Number(it.cgstPct) || 0,
            cgstAmount: Number(it.cgstAmount) || 0,
            sgstPct: Number(it.sgstPct) || 0,
            sgstAmount: Number(it.sgstAmount) || 0,
            igstPct: Number(it.igstPct) || 0,
            igstAmount: Number(it.igstAmount) || 0,
            lineTotal: Number(it.lineTotal) || 0,
          })),
        );
      }

      await recalculateBillVerification(id);
      const details = await getBillFullDetails(id);
      res.json(details);
    } catch (err) {
      sendError(res, err, 'Failed to re-extract supplier invoice.');
    }
  });

  // ================= UPDATE BILL (OPTIMISTIC CONCURRENCY) =================
  app.put('/api/bill-passing/bills/:id', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canEdit'))) return;
    try {
      const id = Number(req.params.id);
      const [existing] = await db.select().from(supplierBills).where(eq(supplierBills.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Supplier bill not found.' });
        return;
      }
      if (existing.isPostedToAccounts) {
        res.status(400).json({ error: 'Bill is already posted to accounts and locked for editing.' });
        return;
      }

      const body = req.body ?? {};
      if (body.expectedVersion !== undefined && Number(body.expectedVersion) !== existing.version) {
        res.status(409).json({
          error: 'This bill was updated by another user. Please refresh and try again.',
        });
        return;
      }

      const actor = getActor(req);
      const supplierId = body.supplierId !== undefined ? (body.supplierId ? Number(body.supplierId) : null) : existing.supplierId;
      const invoiceDate = body.invoiceDate !== undefined ? String(body.invoiceDate) : existing.invoiceDate;
      const paymentTerms = body.paymentTerms !== undefined ? String(body.paymentTerms) : existing.paymentTerms;
      const dueDate = body.dueDate !== undefined ? String(body.dueDate) : computeDueDate(invoiceDate, paymentTerms);

      await db
        .update(supplierBills)
        .set({
          supplierId,
          supplierName: body.supplierName !== undefined ? String(body.supplierName) : existing.supplierName,
          supplierCode: body.supplierCode !== undefined ? String(body.supplierCode) : existing.supplierCode,
          supplierGstin: body.supplierGstin !== undefined ? String(body.supplierGstin) : existing.supplierGstin,
          supplierAddress: body.supplierAddress !== undefined ? String(body.supplierAddress) : existing.supplierAddress,
          paymentTerms,
          invoiceNumber: body.invoiceNumber !== undefined ? String(body.invoiceNumber) : existing.invoiceNumber,
          invoiceDate,
          dueDate,
          currency: body.currency !== undefined ? String(body.currency) : existing.currency,
          subtotal: body.subtotal !== undefined ? round2(Number(body.subtotal)) : existing.subtotal,
          discountAmount: body.discountAmount !== undefined ? round2(Number(body.discountAmount)) : existing.discountAmount,
          taxableAmount: body.taxableAmount !== undefined ? round2(Number(body.taxableAmount)) : existing.taxableAmount,
          cgstAmount: body.cgstAmount !== undefined ? round2(Number(body.cgstAmount)) : existing.cgstAmount,
          sgstAmount: body.sgstAmount !== undefined ? round2(Number(body.sgstAmount)) : existing.sgstAmount,
          igstAmount: body.igstAmount !== undefined ? round2(Number(body.igstAmount)) : existing.igstAmount,
          freightAmount: body.freightAmount !== undefined ? round2(Number(body.freightAmount)) : existing.freightAmount,
          otherCharges: body.otherCharges !== undefined ? round2(Number(body.otherCharges)) : existing.otherCharges,
          roundOff: body.roundOff !== undefined ? round2(Number(body.roundOff)) : existing.roundOff,
          totalInvoiceAmount:
            body.totalInvoiceAmount !== undefined ? round2(Number(body.totalInvoiceAmount)) : existing.totalInvoiceAmount,
          netPayableAmount:
            body.netPayableAmount !== undefined ? round2(Number(body.netPayableAmount)) : existing.netPayableAmount,
          orderId: body.orderId !== undefined ? (body.orderId ? Number(body.orderId) : null) : existing.orderId,
          budgetCategory: body.budgetCategory !== undefined ? String(body.budgetCategory) : existing.budgetCategory,
          purchaseLedger: body.purchaseLedger !== undefined ? String(body.purchaseLedger) : existing.purchaseLedger,
          inventoryLedger: body.inventoryLedger !== undefined ? String(body.inventoryLedger) : existing.inventoryLedger,
          expenseLedger: body.expenseLedger !== undefined ? String(body.expenseLedger) : existing.expenseLedger,
          inputGstLedger: body.inputGstLedger !== undefined ? String(body.inputGstLedger) : existing.inputGstLedger,
          payableLedger: body.payableLedger !== undefined ? String(body.payableLedger) : existing.payableLedger,
          accountClassification:
            body.accountClassification !== undefined ? String(body.accountClassification) : existing.accountClassification,
          pnlGroup: body.pnlGroup !== undefined ? String(body.pnlGroup) : existing.pnlGroup,
          costCentre: body.costCentre !== undefined ? String(body.costCentre) : existing.costCentre,
          department: body.department !== undefined ? String(body.department) : existing.department,
          productionUnit: body.productionUnit !== undefined ? String(body.productionUnit) : existing.productionUnit,
          isServiceBill: body.isServiceBill !== undefined ? Boolean(body.isServiceBill) : existing.isServiceBill,
          requiresGrn: body.requiresGrn !== undefined ? Boolean(body.requiresGrn) : existing.requiresGrn,
          unclearFieldsJson: body.clearUnclearFields ? '[]' : existing.unclearFieldsJson,
          remarks: body.remarks !== undefined ? String(body.remarks) : existing.remarks,
          lastUpdatedBy: actor.username,
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(supplierBills.id, id));

      if (Array.isArray(body.lines)) {
        await db.delete(supplierBillLines).where(eq(supplierBillLines.billId, id));
        if (body.lines.length > 0) {
          await db.insert(supplierBillLines).values(
            body.lines.map((it: Record<string, unknown>, idx: number) => ({
              billId: id,
              lineNo: idx + 1,
              itemCode: String(it.itemCode || ''),
              description: String(it.description || ''),
              hsnSac: String(it.hsnSac || ''),
              qty: Number(it.qty) || 0,
              uom: String(it.uom || 'pcs'),
              rate: Number(it.rate) || 0,
              discount: Number(it.discount) || 0,
              taxableAmount: Number(it.taxableAmount) || 0,
              cgstPct: Number(it.cgstPct) || 0,
              cgstAmount: Number(it.cgstAmount) || 0,
              sgstPct: Number(it.sgstPct) || 0,
              sgstAmount: Number(it.sgstAmount) || 0,
              igstPct: Number(it.igstPct) || 0,
              igstAmount: Number(it.igstAmount) || 0,
              lineTotal: Number(it.lineTotal) || 0,
              linkedPoId: it.linkedPoId ? Number(it.linkedPoId) || null : null,
            })),
          );
        }
      }

      const preserveManualLedger = Boolean(body.preserveManualLedger);
      await recalculateBillVerification(id, { preserveManualLedger });

      await db.insert(supplierBillApprovals).values({
        billId: id,
        stepName: 'Manual Verification / Correction',
        action: 'Verified',
        fromStatus: existing.status,
        toStatus: existing.status,
        actorUserId: actor.userId ?? null,
        actorUsername: actor.username,
        actorRole: actor.role,
        comments: String(body.auditComment || 'Updated bill details and re-ran 3-way verification.'),
      });

      await logActivity(req, 'billpass', 'UPDATE_BILL', 'supplier_bill', id, `Updated ${existing.billNumber}`);
      const details = await getBillFullDetails(id);
      res.json(details);
    } catch (err) {
      sendError(res, err, 'Failed to update supplier bill.');
    }
  });

  // ================= PO LINKING & RE-MATCH (MULTI-PO SUPPORT) =================
  app.post('/api/bill-passing/bills/:id/match', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canEdit'))) return;
    try {
      const id = Number(req.params.id);
      const { poIds, orderId, isServiceBill, requiresGrn } = req.body ?? {};
      const [existing] = await db.select().from(supplierBills).where(eq(supplierBills.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Supplier bill not found.' });
        return;
      }
      if (orderId !== undefined || isServiceBill !== undefined || requiresGrn !== undefined) {
        await db
          .update(supplierBills)
          .set({
            orderId: orderId !== undefined ? (orderId ? Number(orderId) : null) : existing.orderId,
            isServiceBill: isServiceBill !== undefined ? Boolean(isServiceBill) : existing.isServiceBill,
            requiresGrn: requiresGrn !== undefined ? Boolean(requiresGrn) : existing.requiresGrn,
            updatedAt: new Date(),
          })
          .where(eq(supplierBills.id, id));
      }
      const result = await recalculateBillVerification(id, {
        overridePoIds: Array.isArray(poIds) ? poIds.map(Number).filter((n) => n > 0) : undefined,
        skipAutoPoSearch: Array.isArray(poIds) && poIds.length === 0,
      });
      await logActivity(req, 'billpass', 'MATCH_PO', 'supplier_bill', id, `Re-ran 3-way match on ${existing.billNumber}`);
      const details = await getBillFullDetails(id);
      res.json({ ...details, matchResult: result });
    } catch (err) {
      sendError(res, err, 'Failed to run PO/GRN/Budget match.');
    }
  });

  // ================= RESOLVE / OVERRIDE EXCEPTION =================
  app.post('/api/bill-passing/bills/:id/exceptions/:exId/resolve', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canApprove'))) return;
    try {
      const billId = Number(req.params.id);
      const exId = Number(req.params.exId);
      const { status, comments } = req.body ?? {};
      const nextStatus = status === 'Approved Override' ? 'Approved Override' : 'Resolved';
      const actor = getActor(req);

      if (!String(comments || '').trim()) {
        res.status(400).json({ error: 'Resolution / override comments are required for audit trail.' });
        return;
      }

      const [ex] = await db
        .select()
        .from(supplierBillExceptions)
        .where(and(eq(supplierBillExceptions.id, exId), eq(supplierBillExceptions.billId, billId)))
        .limit(1);
      if (!ex) {
        res.status(404).json({ error: 'Exception not found.' });
        return;
      }

      await db
        .update(supplierBillExceptions)
        .set({
          status: nextStatus,
          resolutionComments: String(comments).trim(),
          resolvedBy: `${actor.username} (${actor.role})`,
          resolvedAt: new Date(),
        })
        .where(eq(supplierBillExceptions.id, exId));

      await db.insert(supplierBillApprovals).values({
        billId,
        stepName: `Exception: ${ex.exceptionType}`,
        action: nextStatus === 'Approved Override' ? 'Override' : 'Resolved',
        fromStatus: 'Open',
        toStatus: nextStatus,
        actorUserId: actor.userId ?? null,
        actorUsername: actor.username,
        actorRole: actor.role,
        comments: String(comments).trim(),
      });

      await logActivity(req, 'billpass', 'RESOLVE_EXCEPTION', 'supplier_bill', billId, `${ex.exceptionType} -> ${nextStatus}`);
      const details = await getBillFullDetails(billId);
      res.json(details);
    } catch (err) {
      sendError(res, err, 'Failed to resolve exception.');
    }
  });

  // ================= WORKFLOW APPROVAL & BILL PASSING =================
  app.post('/api/bill-passing/bills/:id/workflow', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    try {
      const id = Number(req.params.id);
      const { action, comments } = req.body ?? {};
      const actor = getActor(req);

      const actionPerm: 'canEdit' | 'canApprove' = ['approve', 'pass_bill', 'reject', 'return'].includes(action)
        ? 'canApprove'
        : 'canEdit';
      if (!(await checkPermission(req, res, 'billpass', actionPerm))) return;

      const [bill] = await db.select().from(supplierBills).where(eq(supplierBills.id, id)).limit(1);
      if (!bill) {
        res.status(404).json({ error: 'Supplier bill not found.' });
        return;
      }

      // Enforce Segregation of Duties: Creator/uploader cannot approve or pass their own bill unless authorized
      if (['approve', 'pass_bill'].includes(action) && bill.createdByUserId && actor.userId === bill.createdByUserId) {
        const rules = await db.select().from(billApprovalRules).where(eq(billApprovalRules.isActive, true));
        const roleRule = rules.find((r) => r.requiredRole === actor.role);
        const canSelfApprove = actor.role === 'Managing Director' || Boolean(roleRule?.allowSelfApproval);
        if (!canSelfApprove) {
          res.status(403).json({
            error: 'Segregation of Duties: You cannot approve or pass a supplier bill that you uploaded/created. Request another authorized approver.',
          });
          return;
        }
      }

      const openExceptions = await db
        .select()
        .from(supplierBillExceptions)
        .where(and(eq(supplierBillExceptions.billId, id), eq(supplierBillExceptions.status, 'Open')));
      const criticalOpen = openExceptions.filter((e) => e.severity === 'Critical' || e.exceptionType === 'DUPLICATE_INVOICE');

      if (action === 'pass_bill') {
        if (bill.isPostedToAccounts) {
          res.status(409).json({ error: 'Bill is already passed and posted to accounts (duplicate posting blocked).' });
          return;
        }
        if (criticalOpen.length > 0) {
          res.status(400).json({
            error: `Cannot pass bill with ${criticalOpen.length} unresolved critical exception(s): ${criticalOpen.map((e) => e.exceptionType).join(', ')}. Resolve or override them first.`,
          });
          return;
        }
        if (openExceptions.length > 0 && actor.role !== 'Managing Director') {
          res.status(400).json({
            error: `Bill has ${openExceptions.length} open mismatch exception(s). Resolve/override them or route to Managing Director.`,
          });
          return;
        }

        const posted = await postBillJournalTransaction(id, actor);
        await logActivity(
          req,
          'billpass',
          'PASS_BILL',
          'supplier_bill',
          id,
          `Passed ${bill.billNumber} -> Journal ${posted.journal.voucherNo}`,
        );
        const details = await getBillFullDetails(id);
        res.json({ ...details, posted });
        return;
      }

      const STATUS_MAP: Record<string, { toStatus: string; stepName: string; actLabel: string }> = {
        verify_purchase: { toStatus: 'Purchase Verified', stepName: 'Purchase Verification', actLabel: 'Verified' },
        match_po: { toStatus: 'PO Matched', stepName: 'PO Matching', actLabel: 'Verified' },
        verify_grn: { toStatus: 'GRN Verified', stepName: 'GRN Verification', actLabel: 'Verified' },
        check_budget: { toStatus: 'Budget Checked', stepName: 'Budget Verification', actLabel: 'Verified' },
        verify_accounts: { toStatus: 'Accounts Verified', stepName: 'Accounts Verification', actLabel: 'Verified' },
        submit_md: { toStatus: 'Pending MD Approval', stepName: 'Submit for MD Approval', actLabel: 'Submitted' },
        approve: { toStatus: 'Approved', stepName: 'Approval', actLabel: 'Approved' },
        return: { toStatus: 'Returned', stepName: 'Returned for Correction', actLabel: 'Returned' },
        reject: { toStatus: 'Rejected', stepName: 'Rejection', actLabel: 'Rejected' },
      };

      const step = STATUS_MAP[String(action)];
      if (!step) {
        res.status(400).json({ error: `Unknown workflow action: ${String(action)}` });
        return;
      }

      if (['return', 'reject'].includes(action) && !String(comments || '').trim()) {
        res.status(400).json({ error: 'Comments are required when returning or rejecting a bill.' });
        return;
      }

      await db
        .update(supplierBills)
        .set({
          status: step.toStatus,
          lastUpdatedBy: actor.username,
          version: bill.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(supplierBills.id, id));

      await db.insert(supplierBillApprovals).values({
        billId: id,
        stepName: step.stepName,
        action: step.actLabel,
        fromStatus: bill.status,
        toStatus: step.toStatus,
        actorUserId: actor.userId ?? null,
        actorUsername: actor.username,
        actorRole: actor.role,
        comments: String(comments || '').trim() || `Moved from ${bill.status} to ${step.toStatus}.`,
      });

      await logActivity(req, 'billpass', `WORKFLOW_${action.toUpperCase()}`, 'supplier_bill', id, `${bill.billNumber} -> ${step.toStatus}`);
      const details = await getBillFullDetails(id);
      res.json(details);
    } catch (err) {
      sendError(res, err, 'Failed to process bill workflow action.');
    }
  });

  // ================= PAYMENTS & ADJUSTMENTS =================
  app.post('/api/bill-passing/bills/:id/payments', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canApprove'))) return;
    try {
      const id = Number(req.params.id);
      const body = req.body ?? {};
      const actor = getActor(req);
      const allowedTypes = new Set(['Payment', 'Advance Adjustment', 'Credit Note', 'Debit Note']);
      const paymentType = allowedTypes.has(body.paymentType) ? body.paymentType : 'Payment';

      const result = await recordBillPaymentTransaction(
        id,
        {
          paymentType,
          paymentDate: String(body.paymentDate || new Date().toISOString().slice(0, 10)),
          amount: Number(body.amount),
          paymentMode: String(body.paymentMode || 'NEFT / RTGS'),
          referenceNo: String(body.referenceNo || ''),
          bankAccount: String(body.bankAccount || 'Bank Account - Main'),
          notes: String(body.notes || ''),
        },
        actor,
      );

      await logActivity(req, 'billpass', 'RECORD_PAYMENT', 'supplier_bill', id, `${paymentType} ₹${body.amount}`);
      const details = await getBillFullDetails(id);
      res.status(201).json({ ...details, paymentResult: result });
    } catch (err) {
      sendError(res, err, 'Failed to record payment/adjustment.');
    }
  });

  // ================= GLOBAL EXCEPTIONS QUEUE =================
  app.get('/api/bill-passing/exceptions', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      const statusFilter = String(req.query.status || 'Open');
      const rows = await db
        .select({
          id: supplierBillExceptions.id,
          billId: supplierBillExceptions.billId,
          billNumber: supplierBills.billNumber,
          invoiceNumber: supplierBills.invoiceNumber,
          supplierName: supplierBills.supplierName,
          billStatus: supplierBills.status,
          exceptionType: supplierBillExceptions.exceptionType,
          severity: supplierBillExceptions.severity,
          reason: supplierBillExceptions.reason,
          differenceAmount: supplierBillExceptions.differenceAmount,
          responsibleDepartment: supplierBillExceptions.responsibleDepartment,
          status: supplierBillExceptions.status,
          resolutionComments: supplierBillExceptions.resolutionComments,
          resolvedBy: supplierBillExceptions.resolvedBy,
          resolvedAt: supplierBillExceptions.resolvedAt,
          createdAt: supplierBillExceptions.createdAt,
        })
        .from(supplierBillExceptions)
        .innerJoin(supplierBills, eq(supplierBills.id, supplierBillExceptions.billId))
        .orderBy(desc(supplierBillExceptions.id));

      res.json({
        exceptions: statusFilter === 'All' ? rows : rows.filter((r) => r.status === statusFilter),
      });
    } catch (err) {
      sendError(res, err, 'Failed to fetch exceptions queue.');
    }
  });

  // ================= LEDGER MAPPING MASTER =================
  app.get('/api/bill-passing/ledger-mappings', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      await ensureBillPassingDefaults();
      const rows = await db.select().from(ledgerMappingMaster).orderBy(ledgerMappingMaster.budgetHead);
      res.json({ mappings: rows });
    } catch (err) {
      sendError(res, err, 'Failed to load ledger mappings.');
    }
  });

  app.post('/api/bill-passing/ledger-mappings', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canApprove'))) return;
    try {
      const b = req.body ?? {};
      const actor = getActor(req);
      const [row] = await db
        .insert(ledgerMappingMaster)
        .values({
          categoryKey: String(b.categoryKey || b.budgetHead || '').trim(),
          budgetHead: String(b.budgetHead || b.categoryKey || '').trim(),
          itemPattern: String(b.itemPattern || ''),
          purchaseLedger: String(b.purchaseLedger || '').trim(),
          inventoryLedger: String(b.inventoryLedger || '').trim(),
          expenseLedger: String(b.expenseLedger || '').trim(),
          inputGstLedger: String(b.inputGstLedger || 'Input GST Receivable').trim(),
          payableLedger: String(b.payableLedger || 'Sundry Creditors - Suppliers').trim(),
          advanceLedger: String(b.advanceLedger || 'Supplier Advances').trim(),
          accountType: String(b.accountType || 'Direct Expense'),
          pnlGroup: String(b.pnlGroup || 'Direct Manufacturing Cost'),
          costCentre: String(b.costCentre || 'Production'),
          department: String(b.department || 'General'),
          requiresGrn: Boolean(b.requiresGrn),
          defaultHsnSac: String(b.defaultHsnSac || ''),
          defaultGstPct: Number(b.defaultGstPct) || 0,
          isActive: b.isActive !== false,
          updatedBy: actor.username,
        })
        .returning();
      res.status(201).json({ mapping: row });
    } catch (err) {
      sendError(res, err, 'Failed to create ledger mapping.');
    }
  });

  app.put('/api/bill-passing/ledger-mappings/:id', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canApprove'))) return;
    try {
      const id = Number(req.params.id);
      const b = req.body ?? {};
      const actor = getActor(req);
      const [updated] = await db
        .update(ledgerMappingMaster)
        .set({
          budgetHead: String(b.budgetHead || b.categoryKey || '').trim(),
          itemPattern: String(b.itemPattern || ''),
          purchaseLedger: String(b.purchaseLedger || '').trim(),
          inventoryLedger: String(b.inventoryLedger || '').trim(),
          expenseLedger: String(b.expenseLedger || '').trim(),
          inputGstLedger: String(b.inputGstLedger || 'Input GST Receivable').trim(),
          payableLedger: String(b.payableLedger || 'Sundry Creditors - Suppliers').trim(),
          advanceLedger: String(b.advanceLedger || 'Supplier Advances').trim(),
          accountType: String(b.accountType || 'Direct Expense'),
          pnlGroup: String(b.pnlGroup || 'Direct Manufacturing Cost'),
          costCentre: String(b.costCentre || 'Production'),
          department: String(b.department || 'General'),
          requiresGrn: Boolean(b.requiresGrn),
          defaultHsnSac: String(b.defaultHsnSac || ''),
          defaultGstPct: Number(b.defaultGstPct) || 0,
          isActive: b.isActive !== false,
          updatedBy: actor.username,
          updatedAt: new Date(),
        })
        .where(eq(ledgerMappingMaster.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Ledger mapping not found.' });
        return;
      }
      res.json({ mapping: updated });
    } catch (err) {
      sendError(res, err, 'Failed to update ledger mapping.');
    }
  });

  app.delete('/api/bill-passing/ledger-mappings/:id', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (!(await checkPermission(req, res, 'billpass', 'canDelete'))) return;
    try {
      const id = Number(req.params.id);
      await db.delete(ledgerMappingMaster).where(eq(ledgerMappingMaster.id, id));
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Failed to delete ledger mapping.');
    }
  });

  // ================= APPROVAL RULES MATRIX =================
  app.get('/api/bill-passing/approval-rules', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      await ensureBillPassingDefaults();
      const rows = await db.select().from(billApprovalRules).orderBy(billApprovalRules.stepOrder);
      res.json({ rules: rows });
    } catch (err) {
      sendError(res, err, 'Failed to load approval rules.');
    }
  });

  app.put('/api/bill-passing/approval-rules/:id', requireAuth, async (req: AuthReq, res) => {
    if (denyBuyer(req, res) || denySupplier(req, res)) return;
    if (req.erpUser?.role !== 'Managing Director') {
      res.status(403).json({ error: 'Only Managing Director can modify bill approval limits and self-approval policy.' });
      return;
    }
    try {
      const id = Number(req.params.id);
      const b = req.body ?? {};
      const actor = getActor(req);
      const [updated] = await db
        .update(billApprovalRules)
        .set({
          stepName: String(b.stepName || ''),
          requiredRole: String(b.requiredRole || ''),
          minAmount: Math.max(0, Number(b.minAmount) || 0),
          maxAmount: Math.max(0, Number(b.maxAmount) || 999999999),
          allowSelfApproval: Boolean(b.allowSelfApproval),
          requiresOverrideForException: Boolean(b.requiresOverrideForException),
          isActive: b.isActive !== false,
          updatedBy: actor.username,
          updatedAt: new Date(),
        })
        .where(eq(billApprovalRules.id, id))
        .returning();
      res.json({ rule: updated });
    } catch (err) {
      sendError(res, err, 'Failed to update approval rule.');
    }
  });

  // ================= DOUBLE-ENTRY JOURNALS =================
  app.get('/api/bill-passing/journals', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      const journals = await db.select().from(journalEntries).orderBy(desc(journalEntries.id)).limit(200);
      const ids = journals.map((j) => j.id);
      const lines =
        ids.length > 0
          ? await db
              .select()
              .from(journalEntryLines)
              .where(inArray(journalEntryLines.journalId, ids))
              .orderBy(journalEntryLines.lineNo)
          : [];
      res.json({
        journals: journals.map((j) => ({
          ...j,
          lines: lines.filter((l) => l.journalId === j.id),
        })),
      });
    } catch (err) {
      sendError(res, err, 'Failed to load accounting journals.');
    }
  });

  // ================= 14 INTEGRATED REPORTS =================
  app.get('/api/bill-passing/reports/:reportKey', requireAuth, async (req: AuthReq, res) => {
    if (!(await guardView(req, res))) return;
    try {
      const key = String(req.params.reportKey || '').trim();
      const [bills, poLinks, exceptions, journals, jLines, allPos] = await Promise.all([
        db
          .select({
            id: supplierBills.id,
            billNumber: supplierBills.billNumber,
            supplierId: supplierBills.supplierId,
            supplierName: supplierBills.supplierName,
            supplierGstin: supplierBills.supplierGstin,
            invoiceNumber: supplierBills.invoiceNumber,
            invoiceDate: supplierBills.invoiceDate,
            dueDate: supplierBills.dueDate,
            taxableAmount: supplierBills.taxableAmount,
            cgstAmount: supplierBills.cgstAmount,
            sgstAmount: supplierBills.sgstAmount,
            igstAmount: supplierBills.igstAmount,
            freightAmount: supplierBills.freightAmount,
            totalInvoiceAmount: supplierBills.totalInvoiceAmount,
            netPayableAmount: supplierBills.netPayableAmount,
            paidAmount: supplierBills.paidAmount,
            advanceAdjusted: supplierBills.advanceAdjusted,
            creditNoteAmount: supplierBills.creditNoteAmount,
            debitNoteAmount: supplierBills.debitNoteAmount,
            outstandingAmount: supplierBills.outstandingAmount,
            budgetCategory: supplierBills.budgetCategory,
            approvedBudgetSnapshot: supplierBills.approvedBudgetSnapshot,
            committedBudgetSnapshot: supplierBills.committedBudgetSnapshot,
            actualPurchasedSnapshot: supplierBills.actualPurchasedSnapshot,
            budgetOverrunAmount: supplierBills.budgetOverrunAmount,
            purchaseLedger: supplierBills.purchaseLedger,
            expenseLedger: supplierBills.expenseLedger,
            accountClassification: supplierBills.accountClassification,
            pnlGroup: supplierBills.pnlGroup,
            department: supplierBills.department,
            status: supplierBills.status,
            poMatchStatus: supplierBills.poMatchStatus,
            grnMatchStatus: supplierBills.grnMatchStatus,
            budgetStatus: supplierBills.budgetStatus,
            isPostedToAccounts: supplierBills.isPostedToAccounts,
          })
          .from(supplierBills)
          .orderBy(desc(supplierBills.id)),
        db.select().from(supplierBillPoLinks),
        db
          .select({
            id: supplierBillExceptions.id,
            billId: supplierBillExceptions.billId,
            exceptionType: supplierBillExceptions.exceptionType,
            severity: supplierBillExceptions.severity,
            reason: supplierBillExceptions.reason,
            differenceAmount: supplierBillExceptions.differenceAmount,
            responsibleDepartment: supplierBillExceptions.responsibleDepartment,
            status: supplierBillExceptions.status,
            resolvedBy: supplierBillExceptions.resolvedBy,
          })
          .from(supplierBillExceptions),
        db.select().from(journalEntries),
        db.select().from(journalEntryLines),
        db.select().from(purchaseOrders),
      ]);

      const active = bills.filter((b) => b.status !== 'Rejected' && b.status !== 'Duplicate Blocked');
      const billById = new Map(bills.map((b) => [b.id, b]));
      const today = new Date().toISOString().slice(0, 10);

      let title = 'Report';
      let rows: Array<Record<string, unknown>> = [];

      switch (key) {
        case 'supplier-purchase': {
          title = 'Supplier-wise Purchase Report';
          const map = new Map<string, { supplier: string; gstin: string; bills: number; taxable: number; gst: number; total: number }>();
          for (const b of active) {
            const k = b.supplierName || 'Unknown Supplier';
            const cur = map.get(k) ?? { supplier: k, gstin: b.supplierGstin, bills: 0, taxable: 0, gst: 0, total: 0 };
            cur.bills += 1;
            cur.taxable = round2(cur.taxable + b.taxableAmount);
            cur.gst = round2(cur.gst + b.cgstAmount + b.sgstAmount + b.igstAmount);
            cur.total = round2(cur.total + b.netPayableAmount);
            map.set(k, cur);
          }
          rows = [...map.values()].map((v) => ({
            Supplier: v.supplier,
            GSTIN: v.gstin,
            Bills: v.bills,
            'Taxable Value (INR)': v.taxable,
            'GST Amount (INR)': v.gst,
            'Net Payable (INR)': v.total,
          }));
          break;
        }
        case 'po-billing': {
          title = 'PO vs Invoice Billing Report';
          rows = allPos.map((po) => {
            const links = poLinks.filter((l) => l.poId === po.id);
            const billed = round2(links.reduce((s, l) => s + l.allocatedAmount, 0));
            return {
              'PO Number': po.poNumber,
              Department: po.department,
              'PO Status': po.status,
              'PO Value (INR)': round2(po.totalAmount),
              'Billed Amount (INR)': billed,
              'Balance (INR)': round2(Math.max(0, po.totalAmount - billed)),
              'Linked Bills': links.length,
            };
          });
          break;
        }
        case 'budget-vs-actual': {
          title = 'Budget vs Actual Report';
          const map = new Map<string, { head: string; approved: number; committed: number; billed: number; overrun: number }>();
          for (const b of active) {
            const k = b.budgetCategory || 'Other Expenses';
            const cur = map.get(k) ?? { head: k, approved: 0, committed: 0, billed: 0, overrun: 0 };
            cur.approved = Math.max(cur.approved, b.approvedBudgetSnapshot);
            cur.committed = Math.max(cur.committed, b.committedBudgetSnapshot);
            cur.billed = round2(cur.billed + b.netPayableAmount);
            cur.overrun = round2(cur.overrun + b.budgetOverrunAmount);
            map.set(k, cur);
          }
          rows = [...map.values()].map((v) => ({
            'Budget Head': v.head,
            'Approved Budget (INR)': v.approved,
            'Committed PO (INR)': v.committed,
            'Actual Billed (INR)': v.billed,
            'Overrun (INR)': v.overrun,
            'Remaining (INR)': round2(v.approved - v.billed - v.committed),
          }));
          break;
        }
        case 'dept-purchase': {
          title = 'Department-wise Purchase Report';
          const map = new Map<string, { dept: string; bills: number; taxable: number; total: number }>();
          for (const b of active) {
            const k = b.department || 'General';
            const cur = map.get(k) ?? { dept: k, bills: 0, taxable: 0, total: 0 };
            cur.bills += 1;
            cur.taxable = round2(cur.taxable + b.taxableAmount);
            cur.total = round2(cur.total + b.netPayableAmount);
            map.set(k, cur);
          }
          rows = [...map.values()].map((v) => ({
            Department: v.dept,
            Bills: v.bills,
            'Taxable Value (INR)': v.taxable,
            'Total Value (INR)': v.total,
          }));
          break;
        }
        case 'monthly-purchase': {
          title = 'Monthly Purchase Report';
          const map = new Map<string, { month: string; bills: number; taxable: number; gst: number; total: number }>();
          for (const b of active) {
            const m = (b.invoiceDate || today).slice(0, 7);
            const cur = map.get(m) ?? { month: m, bills: 0, taxable: 0, gst: 0, total: 0 };
            cur.bills += 1;
            cur.taxable = round2(cur.taxable + b.taxableAmount);
            cur.gst = round2(cur.gst + b.cgstAmount + b.sgstAmount + b.igstAmount);
            cur.total = round2(cur.total + b.netPayableAmount);
            map.set(m, cur);
          }
          rows = [...map.values()].sort((a, b) => a.month.localeCompare(b.month)).map((v) => ({
            Month: v.month,
            Bills: v.bills,
            'Taxable (INR)': v.taxable,
            'GST (INR)': v.gst,
            'Total Payable (INR)': v.total,
          }));
          break;
        }
        case 'pending-bills': {
          title = 'Pending Bill Passing Report';
          rows = active
            .filter((b) => !['Bill Passed', 'Partially Paid', 'Paid'].includes(b.status))
            .map((b) => ({
              'Bill No': b.billNumber,
              Supplier: b.supplierName,
              'Invoice No': b.invoiceNumber,
              'Invoice Date': b.invoiceDate,
              'Amount (INR)': b.netPayableAmount,
              Status: b.status,
              'PO Match': b.poMatchStatus,
              'GRN Match': b.grnMatchStatus,
              Budget: b.budgetStatus,
            }));
          break;
        }
        case 'supplier-outstanding': {
          title = 'Supplier Outstanding Report';
          const map = new Map<string, { supplier: string; billed: number; settled: number; outstanding: number }>();
          for (const b of active.filter((x) => x.isPostedToAccounts)) {
            const k = b.supplierName || 'Unknown';
            const cur = map.get(k) ?? { supplier: k, billed: 0, settled: 0, outstanding: 0 };
            cur.billed = round2(cur.billed + b.netPayableAmount);
            cur.settled = round2(cur.settled + b.paidAmount + b.advanceAdjusted + b.creditNoteAmount + b.debitNoteAmount);
            cur.outstanding = round2(cur.outstanding + b.outstandingAmount);
            map.set(k, cur);
          }
          rows = [...map.values()].map((v) => ({
            Supplier: v.supplier,
            'Passed Bills (INR)': v.billed,
            'Paid / Adjusted (INR)': v.settled,
            'Outstanding (INR)': v.outstanding,
          }));
          break;
        }
        case 'gst-purchase': {
          title = 'GST Purchase Register';
          rows = active.map((b) => ({
            'Bill No': b.billNumber,
            'Invoice No': b.invoiceNumber,
            'Invoice Date': b.invoiceDate,
            Supplier: b.supplierName,
            GSTIN: b.supplierGstin,
            'Taxable Value': b.taxableAmount,
            CGST: b.cgstAmount,
            SGST: b.sgstAmount,
            IGST: b.igstAmount,
            'Total GST': round2(b.cgstAmount + b.sgstAmount + b.igstAmount),
            'Invoice Total': b.netPayableAmount,
            Posted: b.isPostedToAccounts ? 'Yes' : 'No',
          }));
          break;
        }
        case 'purchase-ledger': {
          title = 'Purchase Ledger Report';
          const jMap = new Map(journals.map((j) => [j.id, j]));
          rows = jLines.map((l) => {
            const j = jMap.get(l.journalId);
            return {
              'Voucher No': j?.voucherNo ?? '',
              Date: j?.entryDate ?? '',
              Ledger: l.ledgerName,
              'Account Type': l.accountType,
              'P&L Group': l.pnlGroup,
              'Cost Centre': l.costCentre,
              'Debit (INR)': l.debitAmount,
              'Credit (INR)': l.creditAmount,
              Narration: l.narration,
            };
          });
          break;
        }
        case 'direct-indirect': {
          title = 'Direct vs Indirect Expense Report';
          const map = new Map<string, { cls: string; bills: number; taxable: number; total: number }>();
          for (const b of active) {
            const k = b.accountClassification || 'Unclassified';
            const cur = map.get(k) ?? { cls: k, bills: 0, taxable: 0, total: 0 };
            cur.bills += 1;
            cur.taxable = round2(cur.taxable + b.taxableAmount);
            cur.total = round2(cur.total + b.netPayableAmount);
            map.set(k, cur);
          }
          rows = [...map.values()].map((v) => ({
            'Account Classification': v.cls,
            Bills: v.bills,
            'Taxable Base (INR)': v.taxable,
            'Total Payable (INR)': v.total,
          }));
          break;
        }
        case 'pnl-classification': {
          title = 'P&L Expense Classification Report';
          const map = new Map<string, { group: string; type: string; amount: number; count: number }>();
          for (const b of active) {
            const k = `${b.pnlGroup}|${b.accountClassification}`;
            const cur = map.get(k) ?? { group: b.pnlGroup || 'Other', type: b.accountClassification, amount: 0, count: 0 };
            cur.amount = round2(cur.amount + b.taxableAmount + b.freightAmount);
            cur.count += 1;
            map.set(k, cur);
          }
          rows = [...map.values()].map((v) => ({
            'P&L / Balance Sheet Group': v.group,
            Classification: v.type,
            'Bill Count': v.count,
            'Classified Value (INR)': v.amount,
          }));
          break;
        }
        case 'mismatch': {
          title = 'PO / GRN / Invoice Mismatch Report';
          rows = exceptions.map((ex) => {
            const b = billById.get(ex.billId);
            return {
              'Bill No': b?.billNumber ?? '',
              Supplier: b?.supplierName ?? '',
              'Invoice No': b?.invoiceNumber ?? '',
              'Exception Type': ex.exceptionType,
              Severity: ex.severity,
              'Diff Amount (INR)': ex.differenceAmount,
              Department: ex.responsibleDepartment,
              Status: ex.status,
              Reason: ex.reason,
              'Resolved By': ex.resolvedBy,
            };
          });
          break;
        }
        case 'payment-due': {
          title = 'Payment Due Schedule Report';
          rows = active
            .filter((b) => b.isPostedToAccounts && b.outstandingAmount > 0.01)
            .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'))
            .map((b) => ({
              'Bill No': b.billNumber,
              Supplier: b.supplierName,
              'Invoice No': b.invoiceNumber,
              'Invoice Date': b.invoiceDate,
              'Due Date': b.dueDate,
              Overdue: b.dueDate && b.dueDate < today ? 'OVERDUE' : 'Upcoming',
              'Net Payable (INR)': b.netPayableAmount,
              'Outstanding (INR)': b.outstandingAmount,
            }));
          break;
        }
        case 'supplier-history': {
          title = 'Supplier Bill History Report';
          rows = bills.map((b) => ({
            'Bill No': b.billNumber,
            Supplier: b.supplierName,
            'Invoice No': b.invoiceNumber,
            'Invoice Date': b.invoiceDate,
            'Budget Head': b.budgetCategory,
            'Net Payable (INR)': b.netPayableAmount,
            'Paid (INR)': b.paidAmount,
            'Outstanding (INR)': b.outstandingAmount,
            Status: b.status,
            'PO Match': b.poMatchStatus,
            'GRN Match': b.grnMatchStatus,
          }));
          break;
        }
        default:
          res.status(400).json({ error: `Unknown report key: ${key}` });
          return;
      }

      res.json({ reportKey: key, title, generatedAt: new Date().toISOString(), rows });
    } catch (err) {
      sendError(res, err, 'Failed to generate report.');
    }
  });
}
