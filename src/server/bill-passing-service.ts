import crypto from 'node:crypto';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  billApprovalRules,
  financeTransactions,
  grnReceipts,
  journalEntries,
  journalEntryLines,
  ledgerMappingMaster,
  orderBudgetSheets,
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

export interface BillActor {
  userId?: number | null;
  username: string;
  role: string;
  fullName?: string;
}

export const DEFAULT_LEDGER_MAPPINGS = [
  {
    categoryKey: 'Fabric',
    budgetHead: 'Fabric',
    itemPattern: 'jersey,rib,interlock,pique,fleece,terry,lycra,fabric,cloth,gsm',
    purchaseLedger: 'Raw Material Purchase - Fabric',
    inventoryLedger: 'Raw Material Inventory - Fabric',
    expenseLedger: 'Fabric Consumption - Direct Cost',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Inventory',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Fabric & Cutting',
    department: 'Fabric',
    requiresGrn: true,
    defaultHsnSac: '6006',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Yarn',
    budgetHead: 'Yarn',
    itemPattern: 'yarn,cone,combed,carded,melange,cotton yarn,30s,40s,24s',
    purchaseLedger: 'Raw Material Purchase - Yarn',
    inventoryLedger: 'Raw Material Inventory - Yarn',
    expenseLedger: 'Yarn Consumption - Direct Cost',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Inventory',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Yarn & Knitting',
    department: 'Fabric',
    requiresGrn: true,
    defaultHsnSac: '5205',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Knitting',
    budgetHead: 'Knitting',
    itemPattern: 'knitting,knit charge,circular knit',
    purchaseLedger: 'Job Work Purchase - Knitting',
    inventoryLedger: '',
    expenseLedger: 'Knitting Charges - Direct Expense',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Direct Expense',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Knitting',
    department: 'Job Work',
    requiresGrn: false,
    defaultHsnSac: '998821',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Dyeing',
    budgetHead: 'Dyeing',
    itemPattern: 'dyeing,dye,compacting,heat setting,stenter,washing,bio wash',
    purchaseLedger: 'Job Work Purchase - Dyeing',
    inventoryLedger: '',
    expenseLedger: 'Dyeing & Finishing Charges - Direct Expense',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Direct Expense',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Dyeing & Wet Processing',
    department: 'Job Work',
    requiresGrn: false,
    defaultHsnSac: '998821',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Printing',
    budgetHead: 'Printing',
    itemPattern: 'printing,print,screen print,rotary,aop,sublimation,plastisol',
    purchaseLedger: 'Job Work Purchase - Printing',
    inventoryLedger: '',
    expenseLedger: 'Printing Charges - Direct Expense',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Direct Expense',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Printing',
    department: 'Printing',
    requiresGrn: false,
    defaultHsnSac: '998821',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Embroidery',
    budgetHead: 'Embroidery',
    itemPattern: 'embroidery,emb,applique,sequin',
    purchaseLedger: 'Job Work Purchase - Embroidery',
    inventoryLedger: '',
    expenseLedger: 'Embroidery Charges - Direct Expense',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Direct Expense',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Embroidery',
    department: 'Embroidery',
    requiresGrn: false,
    defaultHsnSac: '998821',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Accessories',
    budgetHead: 'Accessories',
    itemPattern: 'button,zipper,zip,elastic,drawcord,cord,eyelet,thread,tape,interlining,snap',
    purchaseLedger: 'Trims & Accessories Purchase',
    inventoryLedger: 'Trims & Accessories Inventory',
    expenseLedger: 'Trims Consumption - Direct Cost',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Inventory',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Trims Store',
    department: 'Trims',
    requiresGrn: true,
    defaultHsnSac: '9606',
    defaultGstPct: 12,
  },
  {
    categoryKey: 'Labels',
    budgetHead: 'Labels',
    itemPattern: 'label,hangtag,hang tag,price tag,barcode,sticker,care label,size label,main label',
    purchaseLedger: 'Labels & Tags Purchase',
    inventoryLedger: 'Trims & Labels Inventory',
    expenseLedger: 'Labels & Tags Consumption - Direct Cost',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Inventory',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Trims Store',
    department: 'Trims',
    requiresGrn: true,
    defaultHsnSac: '5807',
    defaultGstPct: 12,
  },
  {
    categoryKey: 'Packing Materials',
    budgetHead: 'Packing Materials',
    itemPattern: 'polybag,poly bag,tissue,desiccant,silica,packing tape,bopp,strap,hanger',
    purchaseLedger: 'Packing Materials Purchase',
    inventoryLedger: 'Packing Materials Inventory',
    expenseLedger: 'Packing Materials Expense - Direct Cost',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Inventory',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Packing & Dispatch',
    department: 'Packing',
    requiresGrn: true,
    defaultHsnSac: '3923',
    defaultGstPct: 18,
  },
  {
    categoryKey: 'Cartons',
    budgetHead: 'Cartons',
    itemPattern: 'carton,corrugated,master box,box,5 ply,7 ply',
    purchaseLedger: 'Carton Boxes Purchase',
    inventoryLedger: 'Packing Inventory - Cartons',
    expenseLedger: 'Carton Expense - Direct Cost',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Inventory',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Packing & Dispatch',
    department: 'Packing',
    requiresGrn: true,
    defaultHsnSac: '4819',
    defaultGstPct: 12,
  },
  {
    categoryKey: 'Transport',
    budgetHead: 'Transport',
    itemPattern: 'freight,transport,courier,logistics,lorry,shipping,dhl,fedex,tempo',
    purchaseLedger: 'Freight & Transport Charges',
    inventoryLedger: '',
    expenseLedger: 'Freight & Logistics Expense',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Indirect Expense',
    pnlGroup: 'Selling & Distribution Expense',
    costCentre: 'Logistics',
    department: 'Packing',
    requiresGrn: false,
    defaultHsnSac: '9965',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Job Work',
    budgetHead: 'Job Work',
    itemPattern: 'cmt,stitching,sewing,ironing,checking,packing job,job work,jobwork,cutting charge',
    purchaseLedger: 'Subcontract / CMT Job Work',
    inventoryLedger: '',
    expenseLedger: 'Job Work & CMT Expense - Direct',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Direct Expense',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Production',
    department: 'Job Work',
    requiresGrn: false,
    defaultHsnSac: '998822',
    defaultGstPct: 5,
  },
  {
    categoryKey: 'Maintenance',
    budgetHead: 'Maintenance',
    itemPattern: 'repair,maintenance,spare,oil,needle,service,electrical,boiler,generator,amc',
    purchaseLedger: 'Repairs & Maintenance',
    inventoryLedger: '',
    expenseLedger: 'Factory Maintenance Expense - Indirect',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Indirect Expense',
    pnlGroup: 'Factory Overheads',
    costCentre: 'Maintenance',
    department: 'General',
    requiresGrn: false,
    defaultHsnSac: '9987',
    defaultGstPct: 18,
  },
  {
    categoryKey: 'Machinery',
    budgetHead: 'Machinery',
    itemPattern: 'machine,sewing machine,overlock,flatlock,boiler plant,compressor,computer,server,equipment',
    purchaseLedger: 'Plant & Machinery Capital Purchase',
    inventoryLedger: '',
    expenseLedger: 'Fixed Assets - Plant & Machinery',
    inputGstLedger: 'Input GST Receivable - Capital Goods',
    payableLedger: 'Sundry Creditors - Capital Goods',
    advanceLedger: 'Capital Advances',
    accountType: 'Fixed Asset',
    pnlGroup: 'Balance Sheet - Fixed Assets',
    costCentre: 'Capital Expenditure',
    department: 'General',
    requiresGrn: true,
    defaultHsnSac: '8452',
    defaultGstPct: 18,
  },
  {
    categoryKey: 'Administration',
    budgetHead: 'Administration',
    itemPattern: 'rent,stationery,audit,legal,consultancy,software,internet,phone,electricity,security,housekeeping,office',
    purchaseLedger: 'Administrative Purchases & Services',
    inventoryLedger: '',
    expenseLedger: 'Office & Administration Expense',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Services',
    advanceLedger: 'Supplier Advances',
    accountType: 'Indirect Expense',
    pnlGroup: 'Administrative & Operating Expense',
    costCentre: 'Administration',
    department: 'General',
    requiresGrn: false,
    defaultHsnSac: '9983',
    defaultGstPct: 18,
  },
  {
    categoryKey: 'Other Expenses',
    budgetHead: 'Other Expenses',
    itemPattern: '',
    purchaseLedger: 'General Purchases',
    inventoryLedger: '',
    expenseLedger: 'Miscellaneous Operating Expense',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    advanceLedger: 'Supplier Advances',
    accountType: 'Operating Expense',
    pnlGroup: 'Administrative & Operating Expense',
    costCentre: 'General',
    department: 'General',
    requiresGrn: false,
    defaultHsnSac: '',
    defaultGstPct: 18,
  },
];

export const DEFAULT_APPROVAL_RULES = [
  {
    stepOrder: 1,
    stepName: 'Purchase Verification',
    requiredRole: 'Purchase Manager',
    minAmount: 0,
    maxAmount: 999999999,
    allowSelfApproval: false,
    requiresOverrideForException: false,
  },
  {
    stepOrder: 2,
    stepName: 'Accounts Verification',
    requiredRole: 'Accounts Manager',
    minAmount: 0,
    maxAmount: 999999999,
    allowSelfApproval: false,
    requiresOverrideForException: false,
  },
  {
    stepOrder: 3,
    stepName: 'GM Approval',
    requiredRole: 'General Manager',
    minAmount: 50000,
    maxAmount: 250000,
    allowSelfApproval: false,
    requiresOverrideForException: true,
  },
  {
    stepOrder: 4,
    stepName: 'MD Approval',
    requiredRole: 'Managing Director',
    minAmount: 250000,
    maxAmount: 999999999,
    allowSelfApproval: true,
    requiresOverrideForException: true,
  },
];

let seedsInitialized = false;

export async function ensureBillPassingDefaults(): Promise<void> {
  if (seedsInitialized) return;
  const existingMappings = await db.select({ count: sql<number>`count(*)::int` }).from(ledgerMappingMaster);
  if ((existingMappings[0]?.count ?? 0) === 0) {
    for (const m of DEFAULT_LEDGER_MAPPINGS) {
      await db.insert(ledgerMappingMaster).values(m).onConflictDoNothing();
    }
  }
  const existingRules = await db.select({ count: sql<number>`count(*)::int` }).from(billApprovalRules);
  if ((existingRules[0]?.count ?? 0) === 0) {
    for (const r of DEFAULT_APPROVAL_RULES) {
      await db.insert(billApprovalRules).values(r);
    }
  }
  seedsInitialized = true;
}

export function round2(n: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

export function normalizeToken(s: string | null | undefined): string {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function computeSha256Hash(base64Data: string): string {
  if (!base64Data) return '';
  return crypto.createHash('sha256').update(Buffer.from(base64Data, 'base64')).digest('hex');
}

export function computeDueDate(invoiceDate: string, paymentTerms: string): string {
  const base = invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) ? new Date(`${invoiceDate}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  const match = String(paymentTerms || '').match(/(\d+)/);
  const days = /advance|cod|immediate|cash/i.test(paymentTerms || '')
    ? 0
    : match
      ? Math.min(365, Math.max(0, Number(match[1])))
      : 30;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function parsePoItems(itemsJson: string | null | undefined): Array<{
  itemCode?: string;
  description?: string;
  name?: string;
  qty?: number;
  quantity?: number;
  unit?: string;
  uom?: string;
  rate?: number;
  unitPrice?: number;
  amount?: number;
  hsnSac?: string;
}> {
  if (!itemsJson) return [];
  try {
    const parsed = JSON.parse(itemsJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function generateNextBillNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const rows = await db
    .select({ billNumber: supplierBills.billNumber })
    .from(supplierBills)
    .orderBy(desc(supplierBills.id))
    .limit(20);
  let maxSeq = 0;
  const re = new RegExp(`^SB-${year}-(\\d+)$`);
  for (const r of rows) {
    const m = r.billNumber.match(re);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  return `SB-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
}

export async function generateNextVoucherNo(prefix = 'JV'): Promise<string> {
  const year = new Date().getFullYear();
  const rows = await db
    .select({ voucherNo: journalEntries.voucherNo })
    .from(journalEntries)
    .orderBy(desc(journalEntries.id))
    .limit(30);
  let maxSeq = 0;
  const re = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  for (const r of rows) {
    const m = r.voucherNo.match(re);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  return `${prefix}-${year}-${String(maxSeq + 1).padStart(5, '0')}`;
}

/**
 * Duplicate Invoice Detection across:
 * 1. SHA-256 document hash
 * 2. Supplier GSTIN + Invoice Number
 * 3. Supplier ID + Invoice Number
 * 4. Same Supplier/GSTIN + Invoice Date + Total Amount (within ₹1) + overlapping PO reference
 */
export async function detectDuplicateBill(params: {
  excludeBillId?: number;
  fileHash?: string;
  supplierId?: number | null;
  supplierGstin?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  totalInvoiceAmount?: number;
  poReferences?: string[];
}): Promise<{ duplicateOfBillId: number | null; reason: string }> {
  const existing = await db
    .select({
      id: supplierBills.id,
      billNumber: supplierBills.billNumber,
      fileHash: supplierBills.fileHash,
      supplierId: supplierBills.supplierId,
      supplierGstin: supplierBills.supplierGstin,
      invoiceNumber: supplierBills.invoiceNumber,
      invoiceDate: supplierBills.invoiceDate,
      totalInvoiceAmount: supplierBills.totalInvoiceAmount,
      poReferencesJson: supplierBills.poReferencesJson,
      status: supplierBills.status,
    })
    .from(supplierBills)
    .where(ne(supplierBills.status, 'Rejected'));

  const normInv = normalizeToken(params.invoiceNumber);
  const normGst = normalizeToken(params.supplierGstin);
  const targetPoRefs = new Set((params.poReferences ?? []).map(normalizeToken).filter(Boolean));

  for (const row of existing) {
    if (params.excludeBillId && row.id === params.excludeBillId) continue;
    if (row.status === 'Duplicate Blocked') continue;

    // 1. Exact document hash
    if (params.fileHash && row.fileHash && params.fileHash === row.fileHash) {
      return {
        duplicateOfBillId: row.id,
        reason: `Identical invoice document file already uploaded as ${row.billNumber} (SHA-256 match).`,
      };
    }

    const rowInv = normalizeToken(row.invoiceNumber);
    const rowGst = normalizeToken(row.supplierGstin);

    // 2. GSTIN + Invoice Number
    if (normInv && rowInv && normInv === rowInv && normGst && rowGst && normGst === rowGst) {
      return {
        duplicateOfBillId: row.id,
        reason: `Duplicate invoice number "${params.invoiceNumber}" for GSTIN ${params.supplierGstin} (matches ${row.billNumber}).`,
      };
    }

    // 3. Supplier ID + Invoice Number
    if (normInv && rowInv && normInv === rowInv && params.supplierId && row.supplierId === params.supplierId) {
      return {
        duplicateOfBillId: row.id,
        reason: `Duplicate invoice number "${params.invoiceNumber}" already recorded for this supplier (${row.billNumber}).`,
      };
    }

    // 4. Same Supplier/GSTIN + Date + Amount + PO overlap
    const sameSupplier =
      (params.supplierId && row.supplierId === params.supplierId) || (normGst && rowGst && normGst === rowGst);
    const sameDate = params.invoiceDate && row.invoiceDate && params.invoiceDate === row.invoiceDate;
    const sameAmt =
      (params.totalInvoiceAmount ?? 0) > 0 &&
      Math.abs((params.totalInvoiceAmount ?? 0) - (row.totalInvoiceAmount ?? 0)) <= 1.0;

    if (sameSupplier && sameDate && sameAmt) {
      let rowPoRefs: string[] = [];
      try {
        rowPoRefs = JSON.parse(row.poReferencesJson || '[]');
      } catch {
        rowPoRefs = [];
      }
      const hasPoOverlap =
        targetPoRefs.size === 0 ||
        rowPoRefs.some((p) => targetPoRefs.has(normalizeToken(p)));
      if (hasPoOverlap) {
        return {
          duplicateOfBillId: row.id,
          reason: `Possible duplicate bill: same supplier, date (${params.invoiceDate}), amount (₹${round2(params.totalInvoiceAmount ?? 0).toLocaleString('en-IN')}) as ${row.billNumber}.`,
        };
      }
    }
  }

  return { duplicateOfBillId: null, reason: '' };
}

/**
 * Automatically find matching Supplier record from extracted GSTIN, Code, or Name
 */
export async function autoMatchSupplier(params: {
  supplierGstin?: string;
  supplierCode?: string;
  supplierName?: string;
}) {
  const allSuppliers = await db.select().from(suppliers);
  const normGst = normalizeToken(params.supplierGstin);
  const normCode = normalizeToken(params.supplierCode);
  const normName = normalizeToken(params.supplierName);

  if (normGst) {
    const byGst = allSuppliers.find((s) => normalizeToken(s.gstNumber) === normGst);
    if (byGst) return byGst;
  }
  if (normCode) {
    const byCode = allSuppliers.find((s) => normalizeToken(s.supplierCode) === normCode);
    if (byCode) return byCode;
  }
  if (normName) {
    const exact = allSuppliers.find((s) => normalizeToken(s.companyName) === normName);
    if (exact) return exact;
    const partial = allSuppliers.find((s) => {
      const sn = normalizeToken(s.companyName);
      return sn.length >= 4 && (normName.includes(sn) || sn.includes(normName));
    });
    if (partial) return partial;
  }
  return null;
}

/**
 * Resolve Ledger Mapping Master row by category hint or line item description
 */
export async function resolveLedgerMapping(categoryHint: string, itemText: string) {
  await ensureBillPassingDefaults();
  const mappings = await db.select().from(ledgerMappingMaster).where(eq(ledgerMappingMaster.isActive, true));
  const hint = normalizeToken(categoryHint);

  if (hint) {
    const exact = mappings.find(
      (m) => normalizeToken(m.categoryKey) === hint || normalizeToken(m.budgetHead) === hint,
    );
    if (exact) return exact;
  }

  const hay = `${categoryHint} ${itemText}`.toLowerCase();
  for (const m of mappings) {
    const patterns = m.itemPattern
      .split(',')
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    if (patterns.some((p) => hay.includes(p))) {
      return m;
    }
  }

  return mappings.find((m) => m.categoryKey === 'Other Expenses') ?? mappings[0] ?? null;
}

/**
 * Helper to fetch budget category allocation from order_budget_sheets
 */
function sumBudgetCategoryFromSheet(linesJson: string, category: string): number {
  let lines: Array<Record<string, unknown>> = [];
  try {
    const parsed = JSON.parse(linesJson || '[]');
    lines = Array.isArray(parsed) ? parsed : [];
  } catch {
    lines = [];
  }
  const catLower = category.toLowerCase();
  let matched = 0;
  let total = 0;
  for (const l of lines) {
    const amt = Number(l.fixedBudgetInr ?? l.budgetInr ?? l.totalInr ?? l.amount ?? 0) || 0;
    total += amt;
    const grp = String(l.category ?? l.department ?? l.group ?? l.head ?? l.itemName ?? '').toLowerCase();
    if (
      grp.includes(catLower) ||
      (catLower === 'accessories' && grp.includes('trim')) ||
      (catLower === 'labels' && (grp.includes('label') || grp.includes('trim'))) ||
      (catLower === 'packing materials' && grp.includes('pack')) ||
      (catLower === 'cartons' && grp.includes('pack')) ||
      (catLower === 'job work' && (grp.includes('job') || grp.includes('cmt') || grp.includes('process')))
    ) {
      matched += amt;
    }
  }
  return matched > 0 ? round2(matched) : round2(total);
}

/**
 * Main Verification, 3-Way Match, Budget Check, Ledger Mapping & 12-Exception Engine.
 * NEVER modifies an approved Purchase Order.
 */
export async function recalculateBillVerification(
  billId: number,
  options?: {
    overridePoIds?: number[];
    skipAutoPoSearch?: boolean;
    preserveManualLedger?: boolean;
  },
) {
  await ensureBillPassingDefaults();

  const [bill] = await db.select().from(supplierBills).where(eq(supplierBills.id, billId)).limit(1);
  if (!bill) throw new Error('Supplier bill not found.');

  const lines = await db
    .select()
    .from(supplierBillLines)
    .where(eq(supplierBillLines.billId, billId))
    .orderBy(supplierBillLines.lineNo, supplierBillLines.id);

  const supplier = bill.supplierId
    ? (await db.select().from(suppliers).where(eq(suppliers.id, bill.supplierId)).limit(1))[0] ?? null
    : null;

  // 1. Determine linked POs (1 invoice ↔ multiple POs supported)
  let linkedPoIds: number[] = [];
  if (Array.isArray(options?.overridePoIds)) {
    linkedPoIds = [...new Set(options.overridePoIds.map(Number).filter((n) => n > 0))];
    // Replace supplier_bill_po_links
    await db.delete(supplierBillPoLinks).where(eq(supplierBillPoLinks.billId, billId));
  } else {
    const existingLinks = await db
      .select()
      .from(supplierBillPoLinks)
      .where(eq(supplierBillPoLinks.billId, billId));
    linkedPoIds = existingLinks.map((l) => l.poId);
  }

  let extractedPoRefs: string[] = [];
  try {
    extractedPoRefs = JSON.parse(bill.poReferencesJson || '[]');
  } catch {
    extractedPoRefs = [];
  }

  if (linkedPoIds.length === 0 && !options?.skipAutoPoSearch) {
    const allPos = await db.select().from(purchaseOrders);
    const normRefs = extractedPoRefs.map(normalizeToken).filter(Boolean);
    if (normRefs.length > 0) {
      for (const po of allPos) {
        if (normRefs.includes(normalizeToken(po.poNumber))) {
          linkedPoIds.push(po.id);
        }
      }
    }
    // If still empty and supplier matched, match by supplier + open PO with matching order/total
    if (linkedPoIds.length === 0 && bill.supplierId) {
      const supPos = allPos.filter(
        (po) =>
          po.supplierId === bill.supplierId &&
          !['Cancelled', 'Draft', 'Cost Rejected'].includes(po.status),
      );
      if (supPos.length === 1) {
        linkedPoIds.push(supPos[0].id);
      } else if (supPos.length > 1) {
        // Match closest by amount if within 10%
        const close = supPos.find(
          (po) =>
            bill.totalInvoiceAmount > 0 &&
            Math.abs(po.totalAmount - bill.totalInvoiceAmount) / Math.max(po.totalAmount, 1) <= 0.1,
        );
        if (close) linkedPoIds.push(close.id);
      }
    }
    linkedPoIds = [...new Set(linkedPoIds)];
  }

  const linkedPos =
    linkedPoIds.length > 0
      ? await db.select().from(purchaseOrders).where(inArray(purchaseOrders.id, linkedPoIds))
      : [];

  // 2. Fetch OTHER non-rejected/non-duplicate bills linked to these POs (for partial billing history)
  const otherLinks =
    linkedPoIds.length > 0
      ? await db
          .select({
            billId: supplierBillPoLinks.billId,
            poId: supplierBillPoLinks.poId,
            allocatedQty: supplierBillPoLinks.allocatedQty,
            allocatedAmount: supplierBillPoLinks.allocatedAmount,
            billStatus: supplierBills.status,
          })
          .from(supplierBillPoLinks)
          .innerJoin(supplierBills, eq(supplierBills.id, supplierBillPoLinks.billId))
          .where(
            and(
              inArray(supplierBillPoLinks.poId, linkedPoIds),
              ne(supplierBillPoLinks.billId, billId),
              ne(supplierBills.status, 'Rejected'),
              ne(supplierBills.status, 'Duplicate Blocked'),
            ),
          )
      : [];

  const otherBillLines =
    linkedPoIds.length > 0
      ? await db
          .select({
            billId: supplierBillLines.billId,
            linkedPoId: supplierBillLines.linkedPoId,
            description: supplierBillLines.description,
            itemCode: supplierBillLines.itemCode,
            qty: supplierBillLines.qty,
            lineTotal: supplierBillLines.lineTotal,
            taxableAmount: supplierBillLines.taxableAmount,
            billStatus: supplierBills.status,
          })
          .from(supplierBillLines)
          .innerJoin(supplierBills, eq(supplierBills.id, supplierBillLines.billId))
          .where(
            and(
              inArray(supplierBillLines.linkedPoId, linkedPoIds),
              ne(supplierBillLines.billId, billId),
              ne(supplierBills.status, 'Rejected'),
              ne(supplierBills.status, 'Duplicate Blocked'),
            ),
          )
      : [];

  // 3. Fetch GRNs linked to these POs
  const linkedGrns =
    linkedPoIds.length > 0
      ? await db.select().from(grnReceipts).where(inArray(grnReceipts.poId, linkedPoIds))
      : [];

  // 4. Ledger & Budget Mapping
  const combinedText = [
    bill.budgetCategory,
    ...lines.map((l) => `${l.itemCode} ${l.description}`),
    ...linkedPos.map((p) => `${p.department} ${p.category}`),
  ].join(' ');

  const mappedLedger = await resolveLedgerMapping(
    bill.budgetCategory && bill.budgetCategory !== 'Other Expenses'
      ? bill.budgetCategory
      : linkedPos[0]?.department || bill.budgetCategory || 'Other Expenses',
    combinedText,
  );

  const requiresGrn =
    bill.isServiceBill === true
      ? false
      : mappedLedger
        ? mappedLedger.requiresGrn
        : bill.requiresGrn;

  const purchaseLedger =
    options?.preserveManualLedger && bill.purchaseLedger ? bill.purchaseLedger : mappedLedger?.purchaseLedger ?? '';
  const inventoryLedger =
    options?.preserveManualLedger && bill.inventoryLedger ? bill.inventoryLedger : mappedLedger?.inventoryLedger ?? '';
  const expenseLedger =
    options?.preserveManualLedger && bill.expenseLedger ? bill.expenseLedger : mappedLedger?.expenseLedger ?? '';
  const inputGstLedger =
    options?.preserveManualLedger && bill.inputGstLedger
      ? bill.inputGstLedger
      : mappedLedger?.inputGstLedger ?? 'Input GST Receivable';
  const payableLedger =
    options?.preserveManualLedger && bill.payableLedger
      ? bill.payableLedger
      : mappedLedger?.payableLedger ?? 'Sundry Creditors - Suppliers';
  const accountClassification =
    options?.preserveManualLedger && bill.accountClassification
      ? bill.accountClassification
      : mappedLedger?.accountType ?? 'Direct Expense';
  const pnlGroup =
    options?.preserveManualLedger && bill.pnlGroup
      ? bill.pnlGroup
      : mappedLedger?.pnlGroup ?? 'Direct Manufacturing Cost';
  const costCentre =
    options?.preserveManualLedger && bill.costCentre
      ? bill.costCentre
      : mappedLedger?.costCentre ?? 'Production';
  const department =
    options?.preserveManualLedger && bill.department
      ? bill.department
      : linkedPos[0]?.department || mappedLedger?.department || bill.department || 'General';
  const budgetCategory =
    options?.preserveManualLedger && bill.budgetCategory
      ? bill.budgetCategory
      : mappedLedger?.budgetHead ?? bill.budgetCategory ?? 'Other Expenses';
  const orderId = bill.orderId ?? linkedPos.find((p) => p.orderId)?.orderId ?? null;

  // 5. Line-by-line 3-Way Matching (PO vs Previous Bills vs GRN vs Current Invoice)
  const poItemIndex: Array<{
    poId: number;
    poNumber: string;
    lineKey: string;
    itemCode: string;
    description: string;
    qty: number;
    rate: number;
    amount: number;
  }> = [];

  for (const po of linkedPos) {
    const items = parsePoItems(po.itemsJson);
    items.forEach((it, idx) => {
      const descStr = String(it.description ?? it.name ?? '').trim();
      const qty = Number(it.qty ?? it.quantity ?? 0) || 0;
      const rate = Number(it.rate ?? it.unitPrice ?? 0) || 0;
      const amount = Number(it.amount ?? qty * rate) || 0;
      poItemIndex.push({
        poId: po.id,
        poNumber: po.poNumber,
        lineKey: `${po.id}:${idx}`,
        itemCode: String(it.itemCode ?? '').trim(),
        description: descStr,
        qty,
        rate,
        amount,
      });
    });
  }

  let hasRateMismatch = false;
  let hasQtyOverPo = false;
  let hasQtyOverGrn = false;
  let hasPartialPo = false;
  let anyLineMatched = false;

  const poAllocatedTotals = new Map<number, { qty: number; amount: number }>();

  for (const line of lines) {
    // Match against PO line item
    let matchedPoItem = null as (typeof poItemIndex)[number] | null;
    if (line.linkedPoId) {
      const scoped = poItemIndex.filter((p) => p.poId === line.linkedPoId);
      matchedPoItem =
        scoped.find(
          (p) => line.itemCode && normalizeToken(p.itemCode) === normalizeToken(line.itemCode),
        ) ??
        scoped.find((p) => {
          const ld = normalizeToken(line.description);
          const pd = normalizeToken(p.description);
          return ld && pd && (ld.includes(pd.slice(0, 8)) || pd.includes(ld.slice(0, 8)));
        }) ??
        scoped[0] ??
        null;
    } else if (poItemIndex.length > 0) {
      matchedPoItem =
        poItemIndex.find(
          (p) => line.itemCode && normalizeToken(p.itemCode) === normalizeToken(line.itemCode),
        ) ??
        poItemIndex.find((p) => {
          const ld = normalizeToken(line.description);
          const pd = normalizeToken(p.description);
          return ld && pd && (ld.includes(pd.slice(0, 8)) || pd.includes(ld.slice(0, 8)));
        }) ??
        (poItemIndex.length === 1 || lines.length === 1 ? poItemIndex[0] : null);
    }

    const assignedPoId = matchedPoItem?.poId ?? line.linkedPoId ?? linkedPos[0]?.id ?? null;
    const assignedPoNumber =
      matchedPoItem?.poNumber ?? linkedPos.find((p) => p.id === assignedPoId)?.poNumber ?? '';

    const prevBilledQty = assignedPoId
      ? round2(
          otherBillLines
            .filter((ol) => {
              if (ol.linkedPoId !== assignedPoId) return false;
              if (!matchedPoItem) return true;
              const matchCode =
                matchedPoItem.itemCode &&
                normalizeToken(ol.itemCode) === normalizeToken(matchedPoItem.itemCode);
              const matchDesc =
                matchedPoItem.description &&
                normalizeToken(ol.description).slice(0, 10) ===
                  normalizeToken(matchedPoItem.description).slice(0, 10);
              return matchCode || matchDesc || otherBillLines.filter((x) => x.linkedPoId === assignedPoId).length === 1;
            })
            .reduce((s, ol) => s + (ol.qty || 0), 0),
        )
      : 0;

    // GRN match scoped by PO (and description similarity if multiple GRNs)
    const poGrns = assignedPoId ? linkedGrns.filter((g) => g.poId === assignedPoId) : [];
    let matchedGrns = poGrns;
    if (poGrns.length > 1 && line.description) {
      const ld = normalizeToken(line.description);
      const filtered = poGrns.filter((g) => {
        const gd = normalizeToken(g.itemDescription);
        return gd && (ld.includes(gd.slice(0, 8)) || gd.includes(ld.slice(0, 8)));
      });
      if (filtered.length > 0) matchedGrns = filtered;
    }

    const grnReceivedQty = round2(matchedGrns.reduce((s, g) => s + (g.receivedQty || 0), 0));
    const grnAcceptedQty = round2(matchedGrns.reduce((s, g) => s + (g.acceptedQty || 0), 0));
    const grnRejectedQty = round2(matchedGrns.reduce((s, g) => s + (g.rejectedQty || 0), 0));

    const poQty = round2(matchedPoItem?.qty ?? 0);
    const poRate = round2(matchedPoItem?.rate ?? 0);
    const poValue = round2(matchedPoItem?.amount ?? poQty * poRate);
    const balanceQty = round2(Math.max(0, poQty - prevBilledQty - line.qty));
    const varianceQty =
      poQty > 0 ? round2(prevBilledQty + line.qty - poQty) : 0;
    const varianceRate = poRate > 0 ? round2(line.rate - poRate) : 0;
    const varianceAmount = poRate > 0 ? round2((line.rate - poRate) * line.qty) : 0;

    const flags: string[] = [];
    if (matchedPoItem) {
      anyLineMatched = true;
      if (poRate > 0 && line.rate > poRate + 0.01) {
        flags.push('Rate > PO');
        hasRateMismatch = true;
      }
      if (poQty > 0 && prevBilledQty + line.qty > poQty + 0.01) {
        flags.push('Qty > PO');
        hasQtyOverPo = true;
      } else if (poQty > 0 && prevBilledQty + line.qty < poQty - 0.01) {
        hasPartialPo = true;
      }
    }
    if (requiresGrn && assignedPoId && matchedGrns.length > 0) {
      if (line.qty > grnAcceptedQty + 0.01) {
        flags.push('Qty > GRN');
        hasQtyOverGrn = true;
      }
    }

    await db
      .update(supplierBillLines)
      .set({
        linkedPoId: assignedPoId,
        linkedPoNumber: assignedPoNumber,
        linkedPoLineKey: matchedPoItem?.lineKey ?? '',
        poQty,
        prevBilledQty,
        balanceQty,
        poRate,
        poValue,
        grnReceivedQty,
        grnAcceptedQty,
        grnRejectedQty,
        varianceQty,
        varianceRate,
        varianceAmount,
        mismatchFlag: flags.length ? flags.join(', ') : 'None',
      })
      .where(eq(supplierBillLines.id, line.id));

    if (assignedPoId) {
      const prev = poAllocatedTotals.get(assignedPoId) ?? { qty: 0, amount: 0 };
      const lineAmt = line.lineTotal > 0 ? line.lineTotal : line.taxableAmount + line.cgstAmount + line.sgstAmount + line.igstAmount;
      poAllocatedTotals.set(assignedPoId, {
        qty: round2(prev.qty + line.qty),
        amount: round2(prev.amount + lineAmt),
      });
    }
  }

  // Upsert PO link summary rows (supports 1 invoice ↔ multiple POs)
  for (const po of linkedPos) {
    const prevLinksForPo = otherLinks.filter((ol) => ol.poId === po.id);
    const prevBilledQty = round2(prevLinksForPo.reduce((s, x) => s + (x.allocatedQty || 0), 0));
    const prevBilledAmount = round2(prevLinksForPo.reduce((s, x) => s + (x.allocatedAmount || 0), 0));
    const cur = poAllocatedTotals.get(po.id) ?? {
      qty: 0,
      amount: linkedPos.length === 1 ? round2(bill.totalInvoiceAmount || bill.netPayableAmount) : 0,
    };
    const balanceAmount = round2(Math.max(0, po.totalAmount - prevBilledAmount - cur.amount));
    const linkMatchStatus =
      prevBilledAmount + cur.amount > po.totalAmount + 1
        ? 'Mismatch'
        : prevBilledAmount + cur.amount < po.totalAmount - 1
          ? 'Partial'
          : 'Matched';

    const existing = await db
      .select()
      .from(supplierBillPoLinks)
      .where(and(eq(supplierBillPoLinks.billId, billId), eq(supplierBillPoLinks.poId, po.id)))
      .limit(1);

    if (existing[0]) {
      await db
        .update(supplierBillPoLinks)
        .set({
          poNumber: po.poNumber,
          poTotalAmount: po.totalAmount,
          allocatedQty: cur.qty,
          allocatedAmount: cur.amount,
          prevBilledQty,
          prevBilledAmount,
          balanceAmount,
          matchStatus: linkMatchStatus,
        })
        .where(eq(supplierBillPoLinks.id, existing[0].id));
    } else {
      await db.insert(supplierBillPoLinks).values({
        billId,
        poId: po.id,
        poNumber: po.poNumber,
        poTotalAmount: po.totalAmount,
        allocatedQty: cur.qty,
        allocatedAmount: cur.amount,
        prevBilledQty,
        prevBilledAmount,
        balanceAmount,
        matchStatus: linkMatchStatus,
      });
    }
  }

  // 6. Compute PO & GRN overall statuses
  let poMatchStatus = 'Pending';
  if (linkedPos.length === 0) {
    poMatchStatus = bill.isServiceBill ? 'Not Required' : 'Missing PO';
  } else if (hasRateMismatch || hasQtyOverPo) {
    poMatchStatus = 'Mismatch';
  } else if (linkedPos.length > 1) {
    poMatchStatus = hasPartialPo ? 'Partial' : 'Multi-PO';
  } else if (hasPartialPo) {
    poMatchStatus = 'Partial';
  } else if (anyLineMatched || linkedPos.length > 0) {
    const poTotalSum = linkedPos.reduce((s, p) => s + p.totalAmount, 0);
    const prevSum = otherLinks.reduce((s, l) => s + l.allocatedAmount, 0);
    if (poTotalSum > 0 && prevSum + bill.totalInvoiceAmount > poTotalSum + 1) {
      poMatchStatus = 'Mismatch';
    } else if (poTotalSum > 0 && prevSum + bill.totalInvoiceAmount < poTotalSum - 1) {
      poMatchStatus = 'Partial';
    } else {
      poMatchStatus = 'Matched';
    }
  }

  let grnMatchStatus = 'Not Required';
  if (requiresGrn) {
    if (linkedPos.length === 0) {
      grnMatchStatus = 'Missing GRN';
    } else if (linkedGrns.length === 0) {
      grnMatchStatus = 'Missing GRN';
    } else if (hasQtyOverGrn) {
      grnMatchStatus = 'Mismatch';
    } else {
      const totalAccepted = linkedGrns.reduce((s, g) => s + (g.acceptedQty || 0), 0);
      const totalInvoicedQty = lines.reduce((s, l) => s + (l.qty || 0), 0);
      if (totalInvoicedQty > totalAccepted + 0.01 && totalAccepted >= 0) {
        hasQtyOverGrn = true;
        grnMatchStatus = 'Mismatch';
      } else if (totalInvoicedQty < totalAccepted - 0.01) {
        grnMatchStatus = 'Partial';
      } else {
        grnMatchStatus = 'Matched';
      }
    }
  }

  // 7. Budget Verification (NO Double Counting: Committed = unbilled portion of approved POs, Actual = previously booked bills)
  let approvedBudget = 0;
  let committedBudget = 0;
  let actualPurchased = 0;
  let availableBudget = 0;
  let budgetOverrunAmount = 0;
  let budgetStatus = 'No Budget';
  const currentInvoiceVal = round2(bill.totalInvoiceAmount || bill.netPayableAmount || bill.taxableAmount);

  if (orderId) {
    const [sheet] = await db
      .select()
      .from(orderBudgetSheets)
      .where(eq(orderBudgetSheets.orderId, orderId))
      .limit(1);

    if (sheet) {
      approvedBudget = sumBudgetCategoryFromSheet(sheet.linesJson, budgetCategory);
      // Previously booked bills on this order + category (excluding current, rejected, duplicate)
      const bookedBills = await db
        .select({
          id: supplierBills.id,
          totalInvoiceAmount: supplierBills.totalInvoiceAmount,
          budgetCategory: supplierBills.budgetCategory,
          status: supplierBills.status,
        })
        .from(supplierBills)
        .where(
          and(
            eq(supplierBills.orderId, orderId),
            ne(supplierBills.id, billId),
            ne(supplierBills.status, 'Rejected'),
            ne(supplierBills.status, 'Duplicate Blocked'),
          ),
        );

      const orderPos = await db
        .select({
          id: purchaseOrders.id,
          totalAmount: purchaseOrders.totalAmount,
          status: purchaseOrders.status,
          department: purchaseOrders.department,
        })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.orderId, orderId));

      const catBooked = bookedBills.filter(
        (b) => normalizeToken(b.budgetCategory) === normalizeToken(budgetCategory),
      );
      actualPurchased = round2(catBooked.reduce((s, b) => s + (b.totalInvoiceAmount || 0), 0));

      // Subtract already-billed portion of POs so PO commitment + Actual never double-count!
      const billedPoIds = await db
        .select({
          poId: supplierBillPoLinks.poId,
          allocatedAmount: supplierBillPoLinks.allocatedAmount,
          billId: supplierBillPoLinks.billId,
        })
        .from(supplierBillPoLinks)
        .innerJoin(supplierBills, eq(supplierBills.id, supplierBillPoLinks.billId))
        .where(
          and(
            ne(supplierBills.status, 'Rejected'),
            ne(supplierBills.status, 'Duplicate Blocked'),
          ),
        );

      const catPos = orderPos.filter(
        (p) =>
          !['Cancelled', 'Draft', 'Cost Rejected'].includes(p.status) &&
          (normalizeToken(p.department) === normalizeToken(budgetCategory) ||
            linkedPoIds.includes(p.id) ||
            orderPos.length === 1),
      );

      let unbilledCommitment = 0;
      for (const po of catPos) {
        const billedOther = billedPoIds
          .filter((bp) => bp.poId === po.id && bp.billId !== billId)
          .reduce((s, bp) => s + (bp.allocatedAmount || 0), 0);
        const curLinkedAmt = linkedPoIds.includes(po.id)
          ? Math.min(currentInvoiceVal, po.totalAmount)
          : 0;
        // Remaining PO commitment excluding previously booked bills AND the portion covered by current invoice
        unbilledCommitment += Math.max(0, po.totalAmount - billedOther - curLinkedAmt);
      }
      committedBudget = round2(unbilledCommitment);

      availableBudget = round2(approvedBudget - committedBudget - actualPurchased);
      if (currentInvoiceVal > availableBudget + 1) {
        budgetOverrunAmount = round2(currentInvoiceVal - Math.max(0, availableBudget));
        budgetStatus = 'Overrun';
      } else {
        budgetOverrunAmount = 0;
        budgetStatus = 'Within Budget';
      }
    }
  } else if (linkedPos.length > 0) {
    // Fallback to approved PO value when no Order Budget Sheet is linked
    approvedBudget = round2(linkedPos.reduce((s, p) => s + p.totalAmount, 0));
    actualPurchased = round2(otherLinks.reduce((s, l) => s + l.allocatedAmount, 0));
    committedBudget = 0;
    availableBudget = round2(approvedBudget - actualPurchased);
    if (currentInvoiceVal > availableBudget + 1) {
      budgetOverrunAmount = round2(currentInvoiceVal - Math.max(0, availableBudget));
      budgetStatus = 'Overrun';
    } else {
      budgetStatus = 'Within Budget';
    }
  }

  // 8. Duplicate check
  const dup = await detectDuplicateBill({
    excludeBillId: billId,
    fileHash: bill.fileHash,
    supplierId: bill.supplierId,
    supplierGstin: bill.supplierGstin,
    invoiceNumber: bill.invoiceNumber,
    invoiceDate: bill.invoiceDate,
    totalInvoiceAmount: bill.totalInvoiceAmount,
    poReferences: extractedPoRefs,
  });

  // 9. Evaluate ALL 12 Mismatch / Exception Checks
  const detected: Array<{
    exceptionType: string;
    severity: 'Low' | 'Medium' | 'High' | 'Critical';
    reason: string;
    differenceAmount: number;
    responsibleDepartment: string;
  }> = [];

  if (dup.duplicateOfBillId) {
    detected.push({
      exceptionType: 'DUPLICATE_INVOICE',
      severity: 'Critical',
      reason: dup.reason,
      differenceAmount: currentInvoiceVal,
      responsibleDepartment: 'Accounts',
    });
  }

  if (!bill.invoiceNumber || !bill.invoiceNumber.trim()) {
    detected.push({
      exceptionType: 'MISSING_INVOICE_NO',
      severity: 'Critical',
      reason: 'Invoice number is missing or unreadable. Manual confirmation required before processing.',
      differenceAmount: 0,
      responsibleDepartment: 'Purchase',
    });
  }

  if (linkedPos.length === 0 && !bill.isServiceBill) {
    detected.push({
      exceptionType: 'MISSING_PO',
      severity: 'High',
      reason: 'No approved Purchase Order is linked to this supplier invoice.',
      differenceAmount: currentInvoiceVal,
      responsibleDepartment: 'Purchase',
    });
  }

  if (requiresGrn && linkedPos.length > 0 && linkedGrns.length === 0) {
    detected.push({
      exceptionType: 'MISSING_GRN',
      severity: 'High',
      reason: 'GRN is required for this material category, but no Goods Receipt Note exists for the linked PO(s).',
      differenceAmount: currentInvoiceVal,
      responsibleDepartment: 'Stores',
    });
  }

  if (hasRateMismatch) {
    const updatedLinesNow = await db.select().from(supplierBillLines).where(eq(supplierBillLines.billId, billId));
    const rateDiffTotal = round2(
      updatedLinesNow.filter((l) => l.varianceRate > 0.01).reduce((s, l) => s + l.varianceAmount, 0),
    );
    detected.push({
      exceptionType: 'RATE_MISMATCH',
      severity: 'High',
      reason: `Invoice unit rate exceeds approved PO rate (difference ₹${rateDiffTotal.toLocaleString('en-IN')}). Approved PO was NOT modified.`,
      differenceAmount: rateDiffTotal,
      responsibleDepartment: 'Purchase',
    });
  }

  if (hasQtyOverGrn) {
    const updatedLinesNow = await db.select().from(supplierBillLines).where(eq(supplierBillLines.billId, billId));
    const totInvQty = round2(updatedLinesNow.reduce((s, l) => s + l.qty, 0));
    const totGrnAcc = round2(linkedGrns.reduce((s, g) => s + (g.acceptedQty || 0), 0));
    const avgRate = updatedLinesNow.length ? updatedLinesNow.reduce((s, l) => s + l.rate, 0) / updatedLinesNow.length : 0;
    const diffQty = round2(Math.max(0, totInvQty - totGrnAcc));
    detected.push({
      exceptionType: 'QTY_EXCEEDS_GRN',
      severity: 'High',
      reason: `Invoiced quantity (${totInvQty}) exceeds GRN accepted quantity (${totGrnAcc}) by ${diffQty}.`,
      differenceAmount: round2(diffQty * avgRate),
      responsibleDepartment: 'Stores',
    });
  }

  if (hasQtyOverPo) {
    const updatedLinesNow = await db.select().from(supplierBillLines).where(eq(supplierBillLines.billId, billId));
    const overLines = updatedLinesNow.filter((l) => l.poQty > 0 && l.prevBilledQty + l.qty > l.poQty + 0.01);
    const overAmt = round2(
      overLines.reduce((s, l) => s + Math.max(0, l.prevBilledQty + l.qty - l.poQty) * (l.rate || l.poRate), 0),
    );
    detected.push({
      exceptionType: 'QTY_EXCEEDS_PO',
      severity: 'High',
      reason: 'Cumulative billed quantity (previous bills + current invoice) exceeds approved PO quantity.',
      differenceAmount: overAmt,
      responsibleDepartment: 'Purchase',
    });
  }

  if (budgetStatus === 'Overrun' && budgetOverrunAmount > 1) {
    detected.push({
      exceptionType: 'BUDGET_OVERRUN',
      severity: 'High',
      reason: `Invoice exceeds available approved budget for "${budgetCategory}" by ₹${budgetOverrunAmount.toLocaleString('en-IN')}.`,
      differenceAmount: budgetOverrunAmount,
      responsibleDepartment: 'Management',
    });
  }

  // GST calculation check
  const gstSum = round2((bill.cgstAmount || 0) + (bill.sgstAmount || 0) + (bill.igstAmount || 0));
  if (bill.igstAmount > 0 && (bill.cgstAmount > 0 || bill.sgstAmount > 0)) {
    detected.push({
      exceptionType: 'GST_MISMATCH',
      severity: 'Medium',
      reason: 'Both IGST and CGST/SGST appear on the same invoice. Verify GST split before passing.',
      differenceAmount: Math.min(bill.igstAmount, bill.cgstAmount + bill.sgstAmount),
      responsibleDepartment: 'Accounts',
    });
  } else if (bill.cgstAmount > 0 && Math.abs(bill.cgstAmount - bill.sgstAmount) > 1) {
    detected.push({
      exceptionType: 'GST_MISMATCH',
      severity: 'Medium',
      reason: `CGST (₹${bill.cgstAmount}) and SGST (₹${bill.sgstAmount}) do not match.`,
      differenceAmount: round2(Math.abs(bill.cgstAmount - bill.sgstAmount)),
      responsibleDepartment: 'Accounts',
    });
  }

  // GSTIN mismatch vs supplier master
  if (supplier && supplier.gstNumber && bill.supplierGstin) {
    if (normalizeToken(supplier.gstNumber) !== normalizeToken(bill.supplierGstin)) {
      detected.push({
        exceptionType: 'GSTIN_MISMATCH',
        severity: 'High',
        reason: `Invoice GSTIN (${bill.supplierGstin}) does not match Supplier Master GSTIN (${supplier.gstNumber}).`,
        differenceAmount: 0,
        responsibleDepartment: 'Accounts',
      });
    }
  }

  // Total calculation check
  const expectedTotal = round2(
    (bill.taxableAmount || bill.subtotal - bill.discountAmount) +
      gstSum +
      (bill.freightAmount || 0) +
      (bill.otherCharges || 0) +
      (bill.roundOff || 0),
  );
  if (bill.totalInvoiceAmount > 0 && expectedTotal > 0 && Math.abs(expectedTotal - bill.totalInvoiceAmount) > 2) {
    detected.push({
      exceptionType: 'TOTAL_CALC_MISMATCH',
      severity: 'High',
      reason: `Calculated total (₹${expectedTotal.toLocaleString('en-IN')}) differs from invoice total (₹${bill.totalInvoiceAmount.toLocaleString('en-IN')}).`,
      differenceAmount: round2(Math.abs(expectedTotal - bill.totalInvoiceAmount)),
      responsibleDepartment: 'Accounts',
    });
  }

  if (!purchaseLedger || !expenseLedger || !accountClassification) {
    detected.push({
      exceptionType: 'LEDGER_UNMAPPED',
      severity: 'Medium',
      reason: 'Purchase/Expense ledger or account classification is missing. Configure Ledger Mapping Master.',
      differenceAmount: 0,
      responsibleDepartment: 'Accounts',
    });
  }

  // Sync exceptions while preserving Resolved / Approved Override records
  const existingExceptions = await db
    .select()
    .from(supplierBillExceptions)
    .where(eq(supplierBillExceptions.billId, billId));

  const detectedTypes = new Set(detected.map((d) => d.exceptionType));

  // Auto-resolve any previously Open exceptions that no longer trigger
  for (const ex of existingExceptions) {
    if (ex.status === 'Open' && !detectedTypes.has(ex.exceptionType)) {
      await db
        .update(supplierBillExceptions)
        .set({
          status: 'Resolved',
          resolutionComments: 'Auto-resolved after updated verification.',
          resolvedBy: 'System',
          resolvedAt: new Date(),
        })
        .where(eq(supplierBillExceptions.id, ex.id));
    }
  }

  for (const d of detected) {
    const match = existingExceptions.find((e) => e.exceptionType === d.exceptionType);
    if (match) {
      if (match.status === 'Open') {
        await db
          .update(supplierBillExceptions)
          .set({
            severity: d.severity,
            reason: d.reason,
            differenceAmount: d.differenceAmount,
            responsibleDepartment: d.responsibleDepartment,
          })
          .where(eq(supplierBillExceptions.id, match.id));
      }
    } else {
      await db.insert(supplierBillExceptions).values({
        billId,
        exceptionType: d.exceptionType,
        severity: d.severity,
        reason: d.reason,
        differenceAmount: d.differenceAmount,
        responsibleDepartment: d.responsibleDepartment,
        status: 'Open',
      });
    }
  }

  // Recompute outstanding balance (never negative)
  const netPayable = round2(bill.netPayableAmount || bill.totalInvoiceAmount);
  const settled = round2(
    (bill.paidAmount || 0) +
      (bill.advanceAdjusted || 0) +
      (bill.creditNoteAmount || 0) +
      (bill.debitNoteAmount || 0),
  );
  const outstandingAmount = round2(Math.max(0, netPayable - settled));

  const newStatus =
    dup.duplicateOfBillId && ['Uploaded', 'Extracted'].includes(bill.status)
      ? 'Duplicate Blocked'
      : bill.status;

  await db
    .update(supplierBills)
    .set({
      poMatchStatus,
      grnMatchStatus,
      budgetStatus,
      requiresGrn,
      orderId,
      budgetCategory,
      approvedBudgetSnapshot: approvedBudget,
      committedBudgetSnapshot: committedBudget,
      actualPurchasedSnapshot: actualPurchased,
      availableBudgetSnapshot: availableBudget,
      budgetOverrunAmount,
      purchaseLedger,
      inventoryLedger,
      expenseLedger,
      inputGstLedger,
      payableLedger,
      accountClassification,
      pnlGroup,
      costCentre,
      department,
      duplicateOfBillId: dup.duplicateOfBillId,
      duplicateReason: dup.reason,
      netPayableAmount: netPayable,
      outstandingAmount,
      status: newStatus,
      updatedAt: new Date(),
    })
    .where(eq(supplierBills.id, billId));

  return {
    poMatchStatus,
    grnMatchStatus,
    budgetStatus,
    exceptionsCount: detected.length,
    duplicateOfBillId: dup.duplicateOfBillId,
  };
}

/**
 * Atomic Double-Entry Journal Posting on Bill Passed.
 * DB unique constraint on journal_entries.source_key ("bill_post:${billId}") prevents duplicate posting mathematically.
 */
export async function postBillJournalTransaction(billId: number, actor: BillActor) {
  return await db.transaction(async (tx) => {
    const [bill] = await tx
      .select()
      .from(supplierBills)
      .where(eq(supplierBills.id, billId))
      .limit(1);

    if (!bill) throw new Error('Supplier bill not found.');
    if (bill.isPostedToAccounts || bill.postedJournalId) {
      throw new Error(`Bill ${bill.billNumber} is already posted to accounts (duplicate posting blocked).`);
    }

    const sourceKey = `bill_post:${bill.id}`;
    const existingJournal = await tx
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.sourceKey, sourceKey))
      .limit(1);
    if (existingJournal[0]) {
      throw new Error(`Duplicate posting blocked: journal entry already exists for ${bill.billNumber}.`);
    }

    const taxable = round2(bill.taxableAmount || bill.subtotal - bill.discountAmount);
    const freightOther = round2((bill.freightAmount || 0) + (bill.otherCharges || 0));
    const cgst = round2(bill.cgstAmount || 0);
    const sgst = round2(bill.sgstAmount || 0);
    const igst = round2(bill.igstAmount || 0);
    const roundOff = round2(bill.roundOff || 0);
    const netPayable = round2(bill.netPayableAmount || bill.totalInvoiceAmount);

    if (netPayable <= 0) {
      throw new Error('Cannot post a bill with zero or negative net payable amount.');
    }

    const debitLedgerName =
      bill.accountClassification === 'Inventory' && bill.inventoryLedger
        ? bill.inventoryLedger
        : bill.accountClassification === 'Fixed Asset' && bill.expenseLedger
          ? bill.expenseLedger
          : bill.expenseLedger || bill.purchaseLedger || 'General Purchases';

    const jLines: Array<{
      lineNo: number;
      ledgerName: string;
      accountType: string;
      pnlGroup: string;
      costCentre: string;
      orderId: number | null;
      debitAmount: number;
      creditAmount: number;
      narration: string;
    }> = [];

    let lineNo = 1;
    const baseDebit = round2(taxable + freightOther);
    if (baseDebit > 0) {
      jLines.push({
        lineNo: lineNo++,
        ledgerName: debitLedgerName,
        accountType: bill.accountClassification || 'Direct Expense',
        pnlGroup: bill.pnlGroup || 'Direct Manufacturing Cost',
        costCentre: bill.costCentre || 'Production',
        orderId: bill.orderId ?? null,
        debitAmount: baseDebit,
        creditAmount: 0,
        narration: `${bill.supplierName} Inv #${bill.invoiceNumber || bill.billNumber} (${bill.budgetCategory})`,
      });
    }
    if (cgst > 0) {
      jLines.push({
        lineNo: lineNo++,
        ledgerName: `${bill.inputGstLedger || 'Input GST Receivable'} - CGST`,
        accountType: 'Asset',
        pnlGroup: 'Balance Sheet - Current Assets',
        costCentre: 'Taxation',
        orderId: bill.orderId ?? null,
        debitAmount: cgst,
        creditAmount: 0,
        narration: `Input CGST on ${bill.invoiceNumber || bill.billNumber}`,
      });
    }
    if (sgst > 0) {
      jLines.push({
        lineNo: lineNo++,
        ledgerName: `${bill.inputGstLedger || 'Input GST Receivable'} - SGST`,
        accountType: 'Asset',
        pnlGroup: 'Balance Sheet - Current Assets',
        costCentre: 'Taxation',
        orderId: bill.orderId ?? null,
        debitAmount: sgst,
        creditAmount: 0,
        narration: `Input SGST on ${bill.invoiceNumber || bill.billNumber}`,
      });
    }
    if (igst > 0) {
      jLines.push({
        lineNo: lineNo++,
        ledgerName: `${bill.inputGstLedger || 'Input GST Receivable'} - IGST`,
        accountType: 'Asset',
        pnlGroup: 'Balance Sheet - Current Assets',
        costCentre: 'Taxation',
        orderId: bill.orderId ?? null,
        debitAmount: igst,
        creditAmount: 0,
        narration: `Input IGST on ${bill.invoiceNumber || bill.billNumber}`,
      });
    }

    // Balance check & round-off adjustment
    const currentDr = round2(jLines.reduce((s, l) => s + l.debitAmount, 0));
    const diff = round2(netPayable - currentDr);
    if (Math.abs(diff) > 0.009) {
      // If small variance or explicit roundOff, put in Round-Off ledger; if huge, still balance only if explicit
      if (Math.abs(diff) <= 5 || Math.abs(diff - roundOff) <= 1) {
        jLines.push({
          lineNo: lineNo++,
          ledgerName: 'Rounding Off Account',
          accountType: 'Indirect Expense',
          pnlGroup: 'Administrative & Operating Expense',
          costCentre: 'Accounts',
          orderId: bill.orderId ?? null,
          debitAmount: diff > 0 ? diff : 0,
          creditAmount: diff < 0 ? Math.abs(diff) : 0,
          narration: `Round-off adjustment on ${bill.invoiceNumber || bill.billNumber}`,
        });
      } else {
        throw new Error(
          `Journal entry imbalance detected: Debit ₹${currentDr} vs Payable ₹${netPayable} (diff ₹${diff}). Correct invoice totals before passing.`,
        );
      }
    }

    // Credit Supplier Payable
    jLines.push({
      lineNo: lineNo++,
      ledgerName: `${bill.payableLedger || 'Sundry Creditors - Suppliers'}${bill.supplierName ? ` (${bill.supplierName})` : ''}`,
      accountType: 'Liability',
      pnlGroup: 'Balance Sheet - Current Liabilities',
      costCentre: 'Accounts Payable',
      orderId: bill.orderId ?? null,
      debitAmount: 0,
      creditAmount: netPayable,
      narration: `Payable to ${bill.supplierName || 'Supplier'} against ${bill.invoiceNumber || bill.billNumber}`,
    });

    const totalDebit = round2(jLines.reduce((s, l) => s + l.debitAmount, 0));
    const totalCredit = round2(jLines.reduce((s, l) => s + l.creditAmount, 0));
    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      throw new Error(`Accounting check failed: total debit (${totalDebit}) must equal total credit (${totalCredit}).`);
    }

    const voucherNo = await generateNextVoucherNo('PBV');
    const entryDate = bill.invoiceDate || new Date().toISOString().slice(0, 10);

    const [createdJournal] = await tx
      .insert(journalEntries)
      .values({
        voucherNo,
        sourceKey,
        sourceType: 'SUPPLIER_BILL',
        billId: bill.id,
        entryDate,
        description: `Purchase Bill Passed: ${bill.billNumber} | ${bill.supplierName} | Inv #${bill.invoiceNumber}`,
        totalDebit,
        totalCredit,
        currency: bill.currency || 'INR',
        status: 'Posted',
        createdByUserId: actor.userId ?? null,
        createdByUsername: actor.username,
      })
      .returning();

    await tx.insert(journalEntryLines).values(
      jLines.map((l) => ({
        journalId: createdJournal.id,
        ...l,
      })),
    );

    // Sync to finance_transactions so Accounts Payable & Order P&L update in real time
    const firstPo = await tx
      .select({ poId: supplierBillPoLinks.poId })
      .from(supplierBillPoLinks)
      .where(eq(supplierBillPoLinks.billId, bill.id))
      .limit(1);

    const gstTotal = round2(cgst + sgst + igst);
    const gstPct = taxable > 0 ? round2((gstTotal / taxable) * 100) : 0;

    const [finTxn] = await tx
      .insert(financeTransactions)
      .values({
        entryDate,
        entryType: 'Supplier Bill',
        partyType: 'Supplier',
        partyName: bill.supplierName || 'Supplier',
        orderId: bill.orderId ?? null,
        poId: firstPo[0]?.poId ?? null,
        referenceNo: bill.invoiceNumber || bill.billNumber,
        baseAmount: taxable,
        gstPct,
        gstAmount: gstTotal,
        totalAmount: netPayable,
        currency: bill.currency || 'INR',
        exchangeRate: bill.exchangeRate || 1,
        paymentStatus: bill.outstandingAmount <= 0.01 ? 'Paid' : 'Unpaid',
        dueDate: bill.dueDate || '',
        notes: `[Bill Passing ${bill.billNumber} | ${voucherNo} | ${bill.accountClassification}] ${bill.budgetCategory}`,
      })
      .returning();

    await tx
      .update(supplierBills)
      .set({
        isPostedToAccounts: true,
        postedJournalId: createdJournal.id,
        postedFinanceTxnId: finTxn.id,
        postedAt: new Date(),
        postedBy: actor.username,
        status: 'Bill Passed',
        outstandingAmount: round2(
          Math.max(
            0,
            netPayable -
              ((bill.paidAmount || 0) +
                (bill.advanceAdjusted || 0) +
                (bill.creditNoteAmount || 0) +
                (bill.debitNoteAmount || 0)),
          ),
        ),
        lastUpdatedBy: actor.username,
        version: bill.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(supplierBills.id, bill.id));

    await tx.insert(supplierBillApprovals).values({
      billId: bill.id,
      stepName: 'Accounts Posting',
      action: 'Bill Passed',
      fromStatus: bill.status,
      toStatus: 'Bill Passed',
      actorUserId: actor.userId ?? null,
      actorUsername: actor.username,
      actorRole: actor.role,
      comments: `Posted balanced journal ${voucherNo} (DR ₹${totalDebit.toLocaleString('en-IN')} / CR ₹${totalCredit.toLocaleString('en-IN')}).`,
    });

    return { journal: createdJournal, financeTxn: finTxn };
  });
}

/**
 * Atomic AP Payment / Advance / Credit Note / Debit Note Recording
 */
export async function recordBillPaymentTransaction(
  billId: number,
  input: {
    paymentType: 'Payment' | 'Advance Adjustment' | 'Credit Note' | 'Debit Note';
    paymentDate: string;
    amount: number;
    paymentMode: string;
    referenceNo: string;
    bankAccount: string;
    notes: string;
  },
  actor: BillActor,
) {
  return await db.transaction(async (tx) => {
    const [bill] = await tx
      .select()
      .from(supplierBills)
      .where(eq(supplierBills.id, billId))
      .limit(1);
    if (!bill) throw new Error('Supplier bill not found.');
    if (!bill.isPostedToAccounts && input.paymentType === 'Payment') {
      throw new Error('Bill must be Passed & Posted to Accounts before recording a payment.');
    }

    const amount = round2(input.amount);
    if (amount <= 0) throw new Error('Amount must be greater than zero.');

    const currentOutstanding = round2(bill.outstandingAmount);
    if (amount > currentOutstanding + 0.01) {
      throw new Error(
        `Amount (₹${amount.toLocaleString('en-IN')}) exceeds outstanding balance (₹${currentOutstanding.toLocaleString('en-IN')}).`,
      );
    }

    const [payment] = await tx
      .insert(supplierBillPayments)
      .values({
        billId: bill.id,
        paymentType: input.paymentType,
        paymentDate: input.paymentDate || new Date().toISOString().slice(0, 10),
        amount,
        paymentMode: input.paymentMode || 'NEFT / RTGS',
        referenceNo: input.referenceNo || '',
        bankAccount: input.bankAccount || '',
        notes: input.notes || '',
        recordedByUserId: actor.userId ?? null,
        recordedByUsername: actor.username,
      })
      .returning();

    let createdJournal = null;
    if (bill.isPostedToAccounts) {
      const creditLedger =
        input.paymentType === 'Advance Adjustment'
          ? 'Supplier Advances'
          : input.paymentType === 'Credit Note'
            ? 'Purchase Returns & Credit Notes'
            : input.paymentType === 'Debit Note'
              ? 'Supplier Debit Note Deductions'
              : input.bankAccount || 'Bank / Cash Account';

      const voucherNo = await generateNextVoucherNo('PAY');
      const [j] = await tx
        .insert(journalEntries)
        .values({
          voucherNo,
          sourceKey: `payment_post:${payment.id}`,
          sourceType: 'BILL_PAYMENT',
          billId: bill.id,
          entryDate: payment.paymentDate,
          description: `${input.paymentType}: ${bill.billNumber} | ${bill.supplierName} | Ref: ${input.referenceNo || payment.id}`,
          totalDebit: amount,
          totalCredit: amount,
          currency: bill.currency || 'INR',
          status: 'Posted',
          createdByUserId: actor.userId ?? null,
          createdByUsername: actor.username,
        })
        .returning();

      await tx.insert(journalEntryLines).values([
        {
          journalId: j.id,
          lineNo: 1,
          ledgerName: `${bill.payableLedger || 'Sundry Creditors - Suppliers'} (${bill.supplierName})`,
          accountType: 'Liability',
          pnlGroup: 'Balance Sheet - Current Liabilities',
          costCentre: 'Accounts Payable',
          orderId: bill.orderId ?? null,
          debitAmount: amount,
          creditAmount: 0,
          narration: `${input.paymentType} against ${bill.invoiceNumber || bill.billNumber}`,
        },
        {
          journalId: j.id,
          lineNo: 2,
          ledgerName: creditLedger,
          accountType: input.paymentType === 'Payment' || input.paymentType === 'Advance Adjustment' ? 'Asset' : 'Direct Expense',
          pnlGroup:
            input.paymentType === 'Payment' || input.paymentType === 'Advance Adjustment'
              ? 'Balance Sheet - Current Assets'
              : 'Direct Manufacturing Cost',
          costCentre: 'Treasury',
          orderId: bill.orderId ?? null,
          debitAmount: 0,
          creditAmount: amount,
          narration: `${input.paymentMode} ${input.referenceNo || ''}`.trim(),
        },
      ]);

      await tx
        .update(supplierBillPayments)
        .set({ journalId: j.id })
        .where(eq(supplierBillPayments.id, payment.id));
      createdJournal = j;

      if (input.paymentType === 'Payment') {
        await tx.insert(financeTransactions).values({
          entryDate: payment.paymentDate,
          entryType: 'Supplier Payment',
          partyType: 'Supplier',
          partyName: bill.supplierName || 'Supplier',
          orderId: bill.orderId ?? null,
          referenceNo: input.referenceNo || bill.billNumber,
          baseAmount: amount,
          gstPct: 0,
          gstAmount: 0,
          totalAmount: amount,
          currency: bill.currency || 'INR',
          exchangeRate: bill.exchangeRate || 1,
          paymentStatus: 'Paid',
          dueDate: '',
          notes: `[Bill Payment ${bill.billNumber} | ${voucherNo}] ${input.paymentMode} ${input.notes || ''}`.trim(),
        });
      }
    }

    const nextPaid = round2(bill.paidAmount + (input.paymentType === 'Payment' ? amount : 0));
    const nextAdvance = round2(bill.advanceAdjusted + (input.paymentType === 'Advance Adjustment' ? amount : 0));
    const nextCredit = round2(bill.creditNoteAmount + (input.paymentType === 'Credit Note' ? amount : 0));
    const nextDebit = round2(bill.debitNoteAmount + (input.paymentType === 'Debit Note' ? amount : 0));
    const totalSettled = round2(nextPaid + nextAdvance + nextCredit + nextDebit);
    const nextOutstanding = round2(Math.max(0, (bill.netPayableAmount || bill.totalInvoiceAmount) - totalSettled));

    // Only mark Paid when payment/settlement transaction fully covers payable!
    const nextStatus =
      nextOutstanding <= 0.01 && bill.isPostedToAccounts
        ? 'Paid'
        : totalSettled > 0 && bill.isPostedToAccounts
          ? 'Partially Paid'
          : bill.status;

    await tx
      .update(supplierBills)
      .set({
        paidAmount: nextPaid,
        advanceAdjusted: nextAdvance,
        creditNoteAmount: nextCredit,
        debitNoteAmount: nextDebit,
        outstandingAmount: nextOutstanding,
        status: nextStatus,
        lastUpdatedBy: actor.username,
        version: bill.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(supplierBills.id, bill.id));

    if (bill.postedFinanceTxnId) {
      await tx
        .update(financeTransactions)
        .set({
          paymentStatus: nextOutstanding <= 0.01 ? 'Paid' : totalSettled > 0 ? 'Partial' : 'Unpaid',
        })
        .where(eq(financeTransactions.id, bill.postedFinanceTxnId));
    }

    await tx.insert(supplierBillApprovals).values({
      billId: bill.id,
      stepName: input.paymentType,
      action: 'Payment Recorded',
      fromStatus: bill.status,
      toStatus: nextStatus,
      actorUserId: actor.userId ?? null,
      actorUsername: actor.username,
      actorRole: actor.role,
      comments: `${input.paymentType} of ₹${amount.toLocaleString('en-IN')} (${input.paymentMode} ${input.referenceNo || ''}). Outstanding: ₹${nextOutstanding.toLocaleString('en-IN')}.`,
    });

    return { payment, journal: createdJournal, status: nextStatus, outstandingAmount: nextOutstanding };
  });
}

/**
 * Helper to fetch full 10-section bill payload
 */
export async function getBillFullDetails(billId: number) {
  const [bill] = await db.select().from(supplierBills).where(eq(supplierBills.id, billId)).limit(1);
  if (!bill) return null;

  const [lines, poLinks, exceptions, approvals, payments, journals] = await Promise.all([
    db
      .select()
      .from(supplierBillLines)
      .where(eq(supplierBillLines.billId, billId))
      .orderBy(supplierBillLines.lineNo, supplierBillLines.id),
    db.select().from(supplierBillPoLinks).where(eq(supplierBillPoLinks.billId, billId)),
    db
      .select()
      .from(supplierBillExceptions)
      .where(eq(supplierBillExceptions.billId, billId))
      .orderBy(desc(supplierBillExceptions.id)),
    db
      .select()
      .from(supplierBillApprovals)
      .where(eq(supplierBillApprovals.billId, billId))
      .orderBy(desc(supplierBillApprovals.id)),
    db
      .select()
      .from(supplierBillPayments)
      .where(eq(supplierBillPayments.billId, billId))
      .orderBy(desc(supplierBillPayments.id)),
    db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.billId, billId))
      .orderBy(desc(journalEntries.id)),
  ]);

  const journalIds = journals.map((j) => j.id);
  const journalLines =
    journalIds.length > 0
      ? await db
          .select()
          .from(journalEntryLines)
          .where(inArray(journalEntryLines.journalId, journalIds))
          .orderBy(journalEntryLines.lineNo)
      : [];

  const linkedPoIds = poLinks.map((p) => p.poId);
  const linkedGrns =
    linkedPoIds.length > 0
      ? await db.select().from(grnReceipts).where(inArray(grnReceipts.poId, linkedPoIds))
      : [];

  const linkedOrder = bill.orderId
    ? (await db.select().from(orders).where(eq(orders.id, bill.orderId)).limit(1))[0] ?? null
    : null;

  const { fileDataBase64: _omitBase64, ...safeBill } = bill;

  return {
    bill: {
      ...safeBill,
      hasFile: Boolean(_omitBase64),
      poReferences: (() => {
        try {
          return JSON.parse(bill.poReferencesJson || '[]');
        } catch {
          return [];
        }
      })(),
      unclearFields: (() => {
        try {
          return JSON.parse(bill.unclearFieldsJson || '[]');
        } catch {
          return [];
        }
      })(),
      warnings: (() => {
        try {
          return JSON.parse(bill.warningsJson || '[]');
        } catch {
          return [];
        }
      })(),
    },
    order: linkedOrder,
    lines,
    poLinks,
    grns: linkedGrns,
    exceptions,
    approvals,
    payments,
    journals: journals.map((j) => ({
      ...j,
      lines: journalLines.filter((jl) => jl.journalId === j.id),
    })),
  };
}
