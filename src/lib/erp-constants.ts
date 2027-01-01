export const ERP_ROLES = [
  'Managing Director',
  'General Manager',
  'Merchandising Manager',
  'Merchandiser',
  'Purchase Manager',
  'Purchase Executive',
  'Fabric Manager',
  'Stores In-charge',
  'Trims Manager',
  'Sampling Manager',
  'Production Manager',
  'Cutting Supervisor',
  'Printing Supervisor',
  'Embroidery Supervisor',
  'Sewing Supervisor',
  'Finishing Supervisor',
  'Quality Manager',
  'Packing & Dispatch Manager',
  'Accounts Manager',
  'HR Manager',
  'Buyer',
  'Supplier',
] as const;

export type ErpRole = (typeof ERP_ROLES)[number];

export const ERP_MODULES = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'commercial', label: 'Commercial (Enquiry & Quote)' },
  { key: 'buyers', label: 'Buyers' },
  { key: 'suppliers', label: 'Suppliers' },
  { key: 'orders', label: 'Orders' },
  { key: 'costing', label: 'Costing' },
  { key: 'budget', label: 'Budget Fixing' },
  { key: 'tna', label: 'T&A Calendar' },
  { key: 'fabric', label: 'Fabric' },
  { key: 'trims', label: 'Trims & Accessories' },
  { key: 'sampling', label: 'Sampling' },
  { key: 'purchasing', label: 'Purchasing' },
  { key: 'billpass', label: 'Bill Passing & AP' },
  { key: 'jobwork', label: 'Job Work & Challans' },
  { key: 'production', label: 'Production' },
  { key: 'qr', label: 'Barcode / QR' },
  { key: 'quality', label: 'Quality & Finishing' },
  { key: 'tiruppur', label: 'Tiruppur Knit Suite' },
  { key: 'inventory', label: 'Inventory Ledger' },
  { key: 'ocr', label: 'AI OCR Documents' },
  { key: 'shipments', label: 'Packing & Shipment' },
  { key: 'accounts', label: 'Accounts & Finance' },
  { key: 'pnl', label: 'Order P&L & Closure' },
  { key: 'hr', label: 'HR & Payroll' },
  { key: 'reports', label: 'Reports' },
  { key: 'comms', label: 'Task Comms & Alerts' },
  { key: 'alerts', label: 'Alerts & Approvals' },
  { key: 'masters', label: 'Master Settings' },
  { key: 'admin', label: 'Users & Permissions' },
  { key: 'audit', label: 'Audit Logs' },
] as const;

export type ModuleKey = (typeof ERP_MODULES)[number]['key'];
export type NavModuleKey = ModuleKey | 'onhand';

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED'] as const;

export const ORDER_STATUSES = [
  'Enquiry',
  'Confirmed',
  'Sampling',
  'Fabric & Trims',
  'Cutting',
  'Sewing',
  'Finishing',
  'Packed',
  'Shipped',
  'Closed',
  'Cancelled',
] as const;

export const FABRIC_SUBCATEGORIES = [
  'Single Jersey',
  'Rib',
  'Interlock',
  'Pique',
  'Fleece',
  'French Terry',
  'Lycra',
  'Cotton',
  'Polyester',
  'Cotton Polyester',
  'Other',
] as const;

export const SUPPLIER_DEPARTMENTS = [
  'Fabric',
  'Trims',
  'Packing',
  'Printing',
  'Embroidery',
  'Washing',
  'Job Work',
  'Other',
] as const;

export const PO_DEPARTMENTS = [
  'Fabric',
  'Trims',
  'Packing',
  'Printing',
  'Embroidery',
  'Washing',
  'Job Work',
  'Other',
  'General',
] as const;

export const JOB_WORK_PROCESSES = [
  'Knitting',
  'Dyeing',
  'Heat Setting',
  'Compacting',
  'Stenter Finish',
  'Brushing / Raising',
  'Washing',
  'Printing',
  'Embroidery',
  'Cutting',
  'CMT / Stitching',
  'Ironing',
  'Checking / QC',
  'Packing',
] as const;

export interface SupplierFilterable {
  id: number;
  companyName: string;
  category?: string;
  subCategories?: string[];
  isActive?: boolean;
}

/**
 * Strictly filters suppliers to ONLY those belonging to the chosen Department / Category
 * (and optional process hint such as Knitting, Dyeing, Stenter, Printing, etc.).
 */
export function filterSuppliersByDepartment<T extends SupplierFilterable>(
  suppliers: T[],
  department?: string,
  processHint?: string,
  keepSupplierId?: string | number | null,
): T[] {
  const dept = String(department || '').trim().toLowerCase();
  const proc = String(processHint || '').trim().toLowerCase();
  const keepId = keepSupplierId !== undefined && keepSupplierId !== null && String(keepSupplierId) !== ''
    ? String(keepSupplierId)
    : '';

  const matches = suppliers.filter((s) => {
    const cat = String(s.category || '').trim().toLowerCase();
    const subs = Array.isArray(s.subCategories)
      ? s.subCategories.map((x) => String(x || '').toLowerCase())
      : [];

    if (!dept || dept === 'all' || dept === 'general') {
      if (!proc || proc === 'all') return true;
      return (
        cat.includes(proc) ||
        subs.some((x) => x.includes(proc) || proc.includes(x)) ||
        (proc === 'other' && cat === 'job work')
      );
    }

    if (dept === 'fabric' || dept === 'raw fabric') {
      if (cat !== 'fabric') return false;
      if (!proc || proc === 'all') return true;
      return subs.length === 0 || subs.some((x) => x.includes(proc) || proc.includes(x));
    }

    if (dept === 'trims' || dept === 'accessories') {
      return dept === 'accessories' ? cat === 'trims' || cat === 'packing' : cat === 'trims';
    }

    if (dept === 'packing' || dept === 'packing materials') {
      if (cat === 'packing') return true;
      if (cat === 'trims' && subs.some((x) => /poly|carton|box|tissue|pack|tape|desiccant/.test(x))) {
        return true;
      }
      return false;
    }

    if (dept === 'printing') {
      if (cat === 'printing') return true;
      if ((cat === 'job work' || cat === 'fabric') && subs.some((x) => /print|rotary|aop/.test(x))) {
        return true;
      }
      return false;
    }

    if (dept === 'embroidery') {
      if (cat === 'embroidery') return true;
      if (cat === 'job work' && subs.some((x) => /emb/.test(x))) return true;
      return false;
    }

    if (dept === 'washing') {
      if (cat === 'washing') return true;
      if ((cat === 'job work' || cat === 'fabric') && subs.some((x) => /wash|bio|enzyme/.test(x))) {
        return true;
      }
      return false;
    }

    if (dept === 'job work') {
      const isJobCat = cat === 'job work';
      if (!proc || proc === 'all' || proc === 'other') {
        return isJobCat || cat === 'washing' || cat === 'printing' || cat === 'embroidery';
      }
      const key =
        proc.includes('knit') ? 'knit'
        : proc.includes('dye') ? 'dye'
        : proc.includes('heat') ? 'heat'
        : proc.includes('compact') ? 'comp'
        : proc.includes('stent') ? 'stent'
        : proc.includes('brush') ? 'brush'
        : proc.includes('wash') ? 'wash'
        : proc.includes('print') ? 'print'
        : proc.includes('emb') ? 'emb'
        : proc.includes('cut') ? 'cut'
        : proc.includes('stitch') || proc.includes('cmt') ? 'cmt'
        : proc;

      if (cat === 'printing' && key === 'print') return true;
      if (cat === 'embroidery' && key === 'emb') return true;
      if (cat === 'washing' && key === 'wash') return true;
      if (subs.some((x) => x.includes(key))) return true;
      // Job Work vendors without restricted sub-categories appear under all Job Work processes
      if (isJobCat && subs.length === 0) return true;
      return false;
    }

    return cat === dept;
  });

  if (keepId && !matches.some((s) => String(s.id) === keepId)) {
    const kept = suppliers.find((s) => String(s.id) === keepId);
    if (kept) return [kept, ...matches];
  }
  return matches;
}

export const FABRIC_PROCESSES = [
  'Yarn Purchase',
  'Knitting',
  'Heat Setting',
  'Compacting',
  'Dyeing',
  'Yarn Dyeing',
  'Stenter Finish',
  'Brushing / Raising',
  'Bio-Wash / Enzyme Wash',
  'Mercerizing / Singeing',
  'Rotary / All-Over Printing',
  'Sueding / Peaching',
] as const;

export const TRIM_TYPES = [
  'Main Label',
  'Size Label',
  'Care Label',
  'Brand Label',
  'Woven Patch / Badge',
  'Hangtag',
  'Price Tag / MRP Sticker',
  'Barcode Sticker',
  'Sewing Thread',
  'Button',
  'Snap Button / Press Stud',
  'Zipper',
  'Drawcord / Cord',
  'Eyelet / Grommet',
  'Elastic',
  'Rib / Collar Tape / Twill Tape',
  'Piping / Lace / Interlining',
  'Polybag',
  'Tissue Paper / Desiccant / Silica Gel',
  'Master Carton & Packing Tape',
] as const;

export const TRIM_UNITS = [
  'pcs',
  'm',
  'yds',
  'cones',
  'rolls',
  'sets',
  'kg',
  'cartons',
  'packets',
] as const;

export const SAMPLE_TYPES = [
  'Development',
  'Proto',
  'Fit',
  'Size Set',
  'Photo',
  'PP',
  'Shipment',
] as const;

export const PRODUCTION_STAGES = [
  'Cutting',
  'Printing',
  'Embroidery',
  'Sewing',
  'Finishing',
  'Ironing',
  'Quality',
  'Folding',
  'Packing',
  'Final Inspection',
  'Shipment',
] as const;

export const INVENTORY_CATEGORIES = [
  'Raw Fabric',
  'Trims',
  'Accessories',
  'Packing Materials',
  'Work in Progress',
  'Finished Garments',
  'Rejected Materials',
] as const;

export const PURCHASE_STATUSES = [
  'Requisition',
  'Pending Cost Approval',
  'Cost Rejected',
  'Enquiry',
  'Quotation',
  'Approved',
  'Issued',
  'GRN Received',
  'Invoiced',
  'Paid',
  'Cancelled',
] as const;

export const OCR_DOC_TYPES = [
  'Supplier Invoice',
  'Purchase Order',
  'Delivery Challan',
  'Fabric Bill',
  'Trims Invoice',
  'GRN',
  'Stock Statement',
  'Packing List',
  'Other',
] as const;

export const FINANCE_ENTRY_TYPES = [
  'Buyer Invoice',
  'Supplier Bill',
  'Buyer Receipt',
  'Supplier Payment',
  'Petty Cash',
  'Factory Expense',
  'Salary Expense',
  'Job Work Expense',
] as const;

export interface PermissionSet {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canDelete: boolean;
  canExport: boolean;
}

export function getDefaultPermissionForRole(role: string, moduleKey: string): PermissionSet {
  if (role === 'Managing Director') {
    return {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: true,
      canDelete: true,
      canExport: true,
    };
  }
  if (role === 'General Manager') {
    return {
      canView: true,
      canCreate: moduleKey !== 'admin' && moduleKey !== 'audit',
      canEdit: moduleKey !== 'admin' && moduleKey !== 'audit',
      canApprove: moduleKey !== 'admin' && moduleKey !== 'audit',
      canDelete: false,
      canExport: true,
    };
  }
  const base: PermissionSet = {
    canView: moduleKey === 'dashboard' && role !== 'Supplier',
    canCreate: false,
    canEdit: false,
    canApprove: false,
    canDelete: false,
    canExport: false,
  };

  const allow = (mods: string[], p: Partial<PermissionSet>) => {
    if (mods.includes(moduleKey)) {
      Object.assign(base, { canView: true, ...p });
    }
  };

  switch (role) {
    case 'Merchandising Manager':
      allow(['commercial', 'buyers', 'orders', 'costing', 'budget', 'tna', 'sampling', 'trims', 'shipments', 'reports', 'alerts', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['fabric', 'jobwork', 'production', 'qr', 'quality', 'tiruppur', 'inventory', 'pnl', 'masters'], { canView: true });
      break;
    case 'Merchandiser':
      allow(['commercial', 'buyers', 'orders', 'costing', 'tna', 'sampling', 'trims', 'comms'], {
        canCreate: true,
        canEdit: true,
      });
      allow(['budget', 'shipments', 'fabric', 'jobwork', 'production', 'qr', 'tiruppur', 'alerts'], { canView: true });
      break;
    case 'Purchase Manager':
      allow(['suppliers', 'purchasing', 'billpass', 'jobwork', 'ocr', 'reports', 'alerts', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['fabric', 'trims', 'inventory', 'orders', 'budget', 'tna', 'qr', 'tiruppur', 'masters'], { canView: true });
      break;
    case 'Purchase Executive':
      allow(['suppliers', 'purchasing', 'billpass', 'jobwork', 'ocr', 'comms'], { canCreate: true, canEdit: true });
      allow(['fabric', 'trims', 'inventory', 'budget', 'tna', 'tiruppur', 'alerts'], { canView: true });
      break;
    case 'Fabric Manager':
      allow(['fabric', 'jobwork', 'inventory', 'qr', 'tiruppur', 'reports', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['orders', 'suppliers', 'purchasing', 'tna', 'alerts'], { canView: true });
      break;
    case 'Trims Manager':
      allow(['trims', 'inventory', 'qr', 'reports', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['orders', 'suppliers', 'purchasing', 'tna', 'alerts'], { canView: true });
      break;
    case 'Stores In-charge':
      allow(['inventory', 'fabric', 'trims', 'jobwork', 'qr', 'ocr', 'comms'], {
        canCreate: true,
        canEdit: true,
        canExport: true,
      });
      allow(['orders', 'purchasing', 'billpass', 'shipments', 'tiruppur', 'alerts'], { canView: true });
      break;
    case 'Sampling Manager':
      allow(['sampling', 'trims', 'tna', 'reports', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['commercial', 'orders', 'buyers', 'fabric', 'alerts'], { canView: true });
      break;
    case 'Production Manager':
      allow(['production', 'jobwork', 'tna', 'qr', 'quality', 'tiruppur', 'shipments', 'reports', 'alerts', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['orders', 'fabric', 'trims', 'inventory', 'masters'], { canView: true });
      break;
    case 'Cutting Supervisor':
    case 'Printing Supervisor':
    case 'Embroidery Supervisor':
    case 'Sewing Supervisor':
    case 'Finishing Supervisor':
      allow(['production', 'qr', 'tiruppur', 'comms'], { canCreate: true, canEdit: true });
      allow(['orders', 'inventory', 'tna', 'alerts'], { canView: true });
      break;
    case 'Quality Manager':
      allow(['quality', 'production', 'qr', 'tiruppur', 'reports', 'alerts', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['orders', 'shipments', 'fabric', 'trims', 'tna', 'jobwork'], { canView: true });
      break;
    case 'Packing & Dispatch Manager':
      allow(['shipments', 'qr', 'inventory', 'tiruppur', 'reports', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['orders', 'quality', 'production', 'tna', 'alerts'], { canView: true });
      break;
    case 'Accounts Manager':
      allow(['accounts', 'billpass', 'pnl', 'ocr', 'tiruppur', 'reports', 'alerts', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['commercial', 'buyers', 'suppliers', 'orders', 'purchasing', 'jobwork', 'shipments', 'costing', 'budget', 'masters'], {
        canView: true,
        canExport: true,
      });
      break;
    case 'HR Manager':
      allow(['hr', 'reports', 'masters', 'comms'], {
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canExport: true,
      });
      allow(['audit', 'tiruppur'], { canView: true, canExport: true });
      break;
    case 'Buyer':
      allow(['dashboard', 'buyers', 'orders', 'sampling', 'shipments'], {
        canView: true,
      });
      break;
    case 'Supplier':
      // Supplier logins use the dedicated Supplier Portal only (no internal ERP modules).
      break;
  }
  return base;
}

export function formatCurrency(amount: number, currency = 'INR'): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: Math.abs(safeAmount) >= 1000 ? 0 : 2,
    }).format(safeAmount);
  } catch {
    return `${currency} ${safeAmount.toLocaleString()}`;
  }
}

export function formatNumber(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function safeJsonParse<T>(json: string | null | undefined, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}
