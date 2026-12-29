export interface PoLineItem {
  orderStyle?: string;
  item: string;
  spec: string;
  colour: string;
  size?: string;
  hsn: string;
  qty: number;
  unit: string;
  rate: number;
  gstPct?: number;
  amount: number;
  costingLineKey?: string;
  costingLineLabel?: string;
}

export type PoGstMode = 'AUTO' | 'CGST_SGST' | 'IGST';

export interface PoDocumentMeta {
  poDate?: string;
  documentTitle?: string;
  deliveryToName?: string;
  deliveryToAddress?: string;
  gstMode?: PoGstMode;
  autoRoundOff?: boolean;
  roundOff?: number;
  preparedByName?: string;
  verifiedByName?: string;
  authorisedByName?: string;
  declarationText?: string;
  qtyHeaderLabel?: string;
}

export const DEFAULT_PO_DECLARATION =
  '1. The P.O No. is to mentioned compulsorily in all bills and related Correspondence\n' +
  '2. Attach two copies of your invoice\n' +
  '3. Goods received if found to be defective in quality should be replaced immediately\n' +
  '4. Disputes will be Subject to Tirupur Jurisdiction';

export const AYNGARAN_COMPANY_PROFILE = {
  name: 'AYNGARAN APPARELS',
  tagline: 'Mfrs & Exporters of Knitted Garments',
  addressLine1: 'No:-291/2A, Nehru Street,',
  addressLine2: '15,Velampalayam, TIRUPUR - 641 652',
  phone: '95665 66888,95979 72471',
  email: 'ayngaranapparels@gmail.com',
  gstNo: '33AAWFA5978M1ZJ',
  deliveryToName: 'AYNGARAN APPARELS',
  deliveryToAddress: 'No.291/2A, Nehru Street, 15\nVelampalayam, Tirupur-641652',
} as const;

export const PO_DOCUMENT_TITLES = [
  'ACCESSORY PURCHASE ORDER',
  'CARTON BOX PURCHASE ORDER',
  'FABRIC PURCHASE ORDER',
  'TRIMS PURCHASE ORDER',
  'PACKING MATERIAL PURCHASE ORDER',
  'JOB WORK PURCHASE ORDER',
  'PURCHASE ORDER',
] as const;

export const ACCESSORY_ITEM_PRESETS = [
  { item: 'CARTON BOX-', unit: 'NOS', gstPct: 5, hsn: '4819', defaultSize: '58 x 40 x 38' },
  { item: 'Main Brand Label (Damask Woven)', unit: 'NOS', gstPct: 18, hsn: '5807', defaultSize: '60 x 20 mm' },
  { item: 'Size Label (Woven / Printed)', unit: 'NOS', gstPct: 18, hsn: '5807', defaultSize: 'S / M / L / XL / XXL' },
  { item: 'Wash Care & Composition Label', unit: 'NOS', gstPct: 18, hsn: '5807', defaultSize: '30 x 70 mm' },
  { item: 'Brand Hangtag', unit: 'NOS', gstPct: 18, hsn: '4821', defaultSize: '50 x 90 mm' },
  { item: 'Price / MRP Tag', unit: 'NOS', gstPct: 18, hsn: '4821', defaultSize: '40 x 70 mm' },
  { item: 'Tag Lock String / Seal Pin', unit: 'NOS', gstPct: 18, hsn: '5609', defaultSize: '7 inch' },
  { item: 'Barcode / Carton Sticker', unit: 'NOS', gstPct: 18, hsn: '4821', defaultSize: '50 x 25 mm' },
  { item: 'Individual Garment Polybag (Self-Seal)', unit: 'NOS', gstPct: 18, hsn: '3923', defaultSize: '10 x 14 in' },
  { item: 'Sewing Thread (Spun Polyester)', unit: 'cones', gstPct: 12, hsn: '5508', defaultSize: '40/2 · 4000m' },
  { item: 'Overlock / Flatlock Thread', unit: 'cones', gstPct: 12, hsn: '5508', defaultSize: '50/2 · 5000m' },
  { item: 'Buttons (Resin / Horn)', unit: 'NOS', gstPct: 18, hsn: '9606', defaultSize: '18L' },
  { item: 'Zipper (Nylon / Metal)', unit: 'NOS', gstPct: 18, hsn: '9607', defaultSize: 'Custom cm' },
  { item: 'Metal Eyelets / Snap Fasteners', unit: 'NOS', gstPct: 18, hsn: '8308', defaultSize: 'Nickel-Free' },
  { item: 'Knitted / Woven Elastic', unit: 'm', gstPct: 12, hsn: '5604', defaultSize: '38 mm' },
  { item: 'Cotton Drawcord (Tipped)', unit: 'NOS', gstPct: 12, hsn: '5609', defaultSize: '130 cm' },
  { item: 'Acid-Free Tissue Paper', unit: 'NOS', gstPct: 12, hsn: '4802', defaultSize: 'Standard' },
  { item: 'Collar Insert / Butterfly / Clips', unit: 'NOS', gstPct: 18, hsn: '3926', defaultSize: 'Standard' },
  { item: 'BOPP Packing Tape', unit: 'rolls', gstPct: 18, hsn: '3919', defaultSize: '72 mm x 65 m' },
  { item: 'Silica Gel / Desiccant Pouch', unit: 'NOS', gstPct: 18, hsn: '2811', defaultSize: '2g' },
] as const;

export function getDefaultDocumentTitle(department?: string, category?: string): string {
  const dept = String(department || '').trim().toLowerCase();
  const cat = String(category || '').trim().toLowerCase();
  if (cat.includes('carton') || dept === 'trims' || dept === 'packing' || cat.includes('accessor') || cat.includes('trim') || cat.includes('pack')) {
    return 'ACCESSORY PURCHASE ORDER';
  }
  if (dept === 'fabric') return 'FABRIC PURCHASE ORDER';
  if (dept === 'job work' || dept === 'printing' || dept === 'embroidery' || dept === 'washing') {
    return 'JOB WORK PURCHASE ORDER';
  }
  return 'PURCHASE ORDER';
}

export function formatDateDdMmYyyy(input?: string | Date | null): string {
  if (!input) return '';
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return '';
    const d = String(input.getDate()).padStart(2, '0');
    const m = String(input.getMonth() + 1).padStart(2, '0');
    return `${d}-${m}-${input.getFullYear()}`;
  }
  const s = String(input).trim();
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (isoDateMatch) {
    return `${isoDateMatch[3]}-${isoDateMatch[2]}-${isoDateMatch[1]}`;
  }
  if (/^\d{2}-\d{2}-\d{4}$/.test(s)) return s;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return s;
  const d = String(dt.getDate()).padStart(2, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  return `${d}-${m}-${dt.getFullYear()}`;
}

export function formatPrintedTimestamp(date = new Date()): string {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${d}-${m}-${y} ${hh}:${mm}:${ss}`;
}

const ONES_WORDS = [
  '', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
  'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN',
  'SEVENTEEN', 'EIGHTEEN', 'NINETEEN',
];
const TENS_WORDS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES_WORDS[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones > 0 ? `${TENS_WORDS[tens]}-${ONES_WORDS[ones]}` : TENS_WORDS[tens];
}

function integerToIndianWords(num: number): string {
  let n = Math.floor(Math.abs(num));
  if (n === 0) return 'ZERO';
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  if (crore > 0) {
    parts.push(`${integerToIndianWords(crore)} ${crore === 1 ? 'CRORE' : 'CRORES'}`);
    n %= 10000000;
  }
  const lakh = Math.floor(n / 100000);
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} ${lakh === 1 ? 'LAKH' : 'LAKHS'}`);
    n %= 100000;
  }
  const thousand = Math.floor(n / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} THOUSAND`);
    n %= 1000;
  }
  const hundred = Math.floor(n / 100);
  if (hundred > 0) {
    parts.push(`${ONES_WORDS[hundred]} HUNDRED`);
    n %= 100;
  }
  if (n > 0) {
    parts.push(twoDigitsToWords(n));
  }
  return parts.join(' ').trim();
}

export function numberToIndianRupeesWords(amount: number, currency = 'INR'): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  const cur = String(currency || 'INR').toUpperCase();
  if (cur !== 'INR') {
    const whole = integerToIndianWords(rupees);
    return paise > 0
      ? `${cur}: ${whole} AND ${twoDigitsToWords(paise)} CENTS ONLY`
      : `${cur}: ${whole} ONLY`;
  }
  const main = integerToIndianWords(rupees);
  if (paise > 0) {
    return `RUPEES: ${main} AND ${twoDigitsToWords(paise)} PAISE ONLY`;
  }
  return `RUPEES: ${main} ONLY`;
}

export function isInterStateSupplier(supplierGst?: string, gstMode?: PoGstMode): boolean {
  if (gstMode === 'IGST') return true;
  if (gstMode === 'CGST_SGST') return false;
  const cleaned = String(supplierGst || '').trim().toUpperCase();
  if (cleaned.length >= 2 && /^\d{2}/.test(cleaned)) {
    return !cleaned.startsWith('33');
  }
  return false;
}

export function computeAccessoryPoTotals(params: {
  items: PoLineItem[];
  defaultTaxPct: number;
  supplierGst?: string;
  gstMode?: PoGstMode;
  autoRoundOff?: boolean;
  manualRoundOff?: number;
  currency?: string;
}) {
  const {
    items,
    defaultTaxPct,
    supplierGst,
    gstMode = 'AUTO',
    autoRoundOff = false,
    manualRoundOff = 0,
    currency = 'INR',
  } = params;

  let totalQty = 0;
  let subtotal = 0;
  let taxTotal = 0;

  for (const row of items) {
    const qty = Number(row.qty || 0);
    const rate = Number(row.rate || 0);
    const amt = Number((qty * rate).toFixed(2));
    const rowGst = row.gstPct !== undefined && row.gstPct !== null && String(row.gstPct) !== ''
      ? Number(row.gstPct)
      : Number(defaultTaxPct ?? 0);
    totalQty += qty;
    subtotal += amt;
    taxTotal += (amt * rowGst) / 100;
  }

  subtotal = Number(subtotal.toFixed(2));
  taxTotal = Number(taxTotal.toFixed(2));
  const isInterState = isInterStateSupplier(supplierGst, gstMode);
  const cgstAmount = isInterState ? 0 : Number((taxTotal / 2).toFixed(2));
  const sgstAmount = isInterState ? 0 : Number((taxTotal - cgstAmount).toFixed(2));
  const igstAmount = isInterState ? taxTotal : 0;

  const preRoundTotal = Number((subtotal + taxTotal).toFixed(2));
  const roundOff = autoRoundOff
    ? Number((Math.round(preRoundTotal) - preRoundTotal).toFixed(2))
    : Number(Number(manualRoundOff || 0).toFixed(2));
  const netAmount = Number((preRoundTotal + roundOff).toFixed(2));

  return {
    totalQty: Number(totalQty.toFixed(2)),
    subtotal,
    isInterState,
    cgstAmount,
    sgstAmount,
    igstAmount,
    taxTotal,
    roundOff,
    netAmount,
    amountInWords: numberToIndianRupeesWords(netAmount, currency),
  };
}

export function resolveQtyHeaderLabel(items: PoLineItem[], meta?: PoDocumentMeta): string {
  if (meta?.qtyHeaderLabel?.trim()) return meta.qtyHeaderLabel.trim();
  const nonEmptyUnits = Array.from(
    new Set(items.map((it) => String(it.unit || '').trim()).filter(Boolean)),
  );
  if (nonEmptyUnits.length === 1) {
    const u = nonEmptyUnits[0].toUpperCase();
    return `Qty in ${u === 'PCS' ? 'NOS' : u}`;
  }
  return 'Qty in NOS';
}

export interface PoTemplate {
  id: string;
  group: 'Fabric' | 'Trims' | 'Packing' | 'Job Work';
  name: string;
  shortDesc: string;
  department: string;
  category: string;
  documentTitle?: string;
  defaultTaxPct: number;
  defaultTerms: string;
  items: PoLineItem[];
}

export const PO_UNITS = ['NOS', 'kg', 'm', 'pcs', 'cones', 'rolls', 'gross', 'sets', 'cartons', 'packs'] as const;

export const PO_TEMPLATES: PoTemplate[] = [
  // ================= OFFICIAL ACCESSORY PO TEMPLATES =================
  {
    id: 'acc-carton-box',
    group: 'Packing',
    name: 'Carton Box PO (Official Format)',
    shortDesc: 'Matches your PO No. 2047 layout: Order/Style, Color, Size, Qty in NOS, Rate, GST %',
    department: 'Packing',
    category: 'Carton Box',
    documentTitle: 'ACCESSORY PURCHASE ORDER',
    defaultTaxPct: 5,
    defaultTerms: DEFAULT_PO_DECLARATION,
    items: [
      { orderStyle: '', item: 'CARTON BOX-', spec: '', colour: '', size: '58 x 40 x 38', hsn: '4819', qty: 0, unit: 'NOS', rate: 0, gstPct: 5, amount: 0 },
    ],
  },
  {
    id: 'acc-all-master',
    group: 'Trims',
    name: 'All Accessories Master PO Template',
    shortDesc: 'Pre-filled template with every accessory row ready to enter Order/Style, Color, Size, Qty, Rate & GST %',
    department: 'Trims',
    category: 'All Accessories',
    documentTitle: 'ACCESSORY PURCHASE ORDER',
    defaultTaxPct: 18,
    defaultTerms: DEFAULT_PO_DECLARATION,
    items: [
      { orderStyle: '', item: 'CARTON BOX-', spec: '', colour: '', size: '58 x 40 x 38', hsn: '4819', qty: 0, unit: 'NOS', rate: 0, gstPct: 5, amount: 0 },
      { orderStyle: '', item: 'Main Brand Label (Damask Woven)', spec: '', colour: '', size: '60 x 20 mm', hsn: '5807', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Size Label (Woven / Printed)', spec: '', colour: '', size: 'S / M / L / XL / XXL', hsn: '5807', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Wash Care & Composition Label', spec: '', colour: '', size: '30 x 70 mm', hsn: '5807', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Brand Hangtag', spec: '', colour: '', size: '50 x 90 mm', hsn: '4821', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Price / MRP Tag', spec: '', colour: '', size: '40 x 70 mm', hsn: '4821', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Tag Lock String / Seal Pin', spec: '', colour: '', size: '7 inch', hsn: '5609', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Barcode / Carton Sticker', spec: '', colour: '', size: '50 x 25 mm', hsn: '4821', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Individual Garment Polybag (Self-Seal)', spec: '', colour: 'Clear', size: '10 x 14 in', hsn: '3923', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Sewing Thread (Spun Polyester)', spec: '', colour: 'DTM', size: '40/2 · 4000m', hsn: '5508', qty: 0, unit: 'cones', rate: 0, gstPct: 12, amount: 0 },
      { orderStyle: '', item: 'Overlock / Flatlock Thread', spec: '', colour: 'DTM', size: '50/2 · 5000m', hsn: '5508', qty: 0, unit: 'cones', rate: 0, gstPct: 12, amount: 0 },
      { orderStyle: '', item: 'Buttons (Resin / Horn)', spec: '', colour: 'DTM', size: '18L', hsn: '9606', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Zipper (Nylon / Metal)', spec: '', colour: 'DTM', size: 'Custom cm', hsn: '9607', qty: 0, unit: 'NOS', rate: 0, gstPct: 18, amount: 0 },
      { orderStyle: '', item: 'Elastic (Knitted / Woven)', spec: '', colour: '', size: '38 mm', hsn: '5604', qty: 0, unit: 'm', rate: 0, gstPct: 12, amount: 0 },
      { orderStyle: '', item: 'Cotton Drawcord (With Tipping)', spec: '', colour: 'DTM', size: '130 cm', hsn: '5609', qty: 0, unit: 'NOS', rate: 0, gstPct: 12, amount: 0 },
      { orderStyle: '', item: 'Acid-Free Tissue Paper', spec: '', colour: 'White', size: 'Standard', hsn: '4802', qty: 0, unit: 'NOS', rate: 0, gstPct: 12, amount: 0 },
      { orderStyle: '', item: 'BOPP Packing Tape', spec: '', colour: 'Transparent', size: '72 mm x 65 m', hsn: '3919', qty: 0, unit: 'rolls', rate: 0, gstPct: 18, amount: 0 },
    ],
  },
  // ================= FABRIC TEMPLATES =================
  {
    id: 'fab-single-jersey',
    group: 'Fabric',
    name: 'Single Jersey Fabric',
    shortDesc: 'Combed / Organic cotton SJ with GSM, Dia & shade specs',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Tolerance: ±3% on ordered weight & ±5% on GSM.\n2. Fabric must pass 4-point inspection, shrinkage <4%, and colour fastness Grade 4.\n3. Supply roll-wise packing list with lot number, shade band, gross & net weight.\n4. Rejected/shade-mismatch rolls will be returned at supplier cost.',
    items: [
      { item: '100% Organic Combed Cotton Single Jersey (Bio-Wash)', spec: '180 GSM · 185 cm Open Width · 30s', colour: 'DTM / As per Lab Dip', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: 'Matching 2x1 Rib Neckband (97% Cotton / 3% Lycra)', spec: '210 GSM · 120 cm Tubular', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-pique',
    group: 'Fabric',
    name: 'Pique / Polo Fabric',
    shortDesc: 'Honeycomb pique body with flat-knit collars & cuffs',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Maintain consistent pique texture and width across all dye lots.\n2. Collar and cuff tipping colours must match approved buyer swatch.\n3. Pre-shrunk compacted finish required; spiral/twisting <3%.',
    items: [
      { item: 'Cotton Elastane Pique (95% Cotton / 5% Lycra)', spec: '220 GSM · 180 cm Open Width', colour: 'As per Approved Lab Dip', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: 'Flat Knit Polo Collar (Matching Tipping)', spec: 'Custom Size Breakdown', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Flat Knit Sleeve Cuff', spec: 'Custom Size Breakdown', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-fleece-terry',
    group: 'Fabric',
    name: 'French Terry & Fleece',
    shortDesc: 'Heavyweight loopback / brushed fleece with matching rib',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Anti-pilling finish Grade 4 minimum; even fleece brushing on inner face.\n2. Rib recovery must match body fabric shrinkage.\n3. Separate roll tagging per dye lot and shade group mandatory.',
    items: [
      { item: '100% Cotton French Terry / Loopback', spec: '320 GSM · 190 cm Open Width', colour: 'As per Approved Swatch', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: 'Matching 2x2 Rib (Waistband & Cuffs)', spec: '380 GSM · Cotton/Spandex', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-interlock-rib',
    group: 'Fabric',
    name: 'Interlock / Rib / Lycra',
    shortDesc: 'Kidswear interlock, 1x1 rib, or blended cotton-polyester',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Zero azo dyes & skin-safe finishing (OEKO-TEX / CPSIA compliant).\n2. Roll-wise GSM & width test report required with delivery challan.\n3. Moisture content not to exceed standard regain.',
    items: [
      { item: '100% Combed Cotton Interlock', spec: '200 GSM · 175 cm Compacted', colour: 'As per Lab Dip', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: '1x1 Rib Binding', spec: '190 GSM · Tubular', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-poly-blend',
    group: 'Fabric',
    name: 'Cotton / Polyester Blend',
    shortDesc: 'PC / CVC / 100% Polyester dry-fit & performance knits',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Exact blend ratio test report (e.g. 60/40 CVC) to be attached.\n2. Sublimation & rubbing fastness minimum Grade 4.\n3. Pack in waterproof polywrap per roll.',
    items: [
      { item: 'CVC / PC Single Jersey (60% Cotton / 40% Poly)', spec: '180 GSM · Anti-Microbial Finish', colour: 'As per Shade Card', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-dyeing-jobwork',
    group: 'Job Work',
    name: 'Dyeing & Finishing Job Work',
    shortDesc: 'Knitting-to-dyeing processing, bio-wash, enzyme & compacting',
    department: 'Fabric',
    category: 'Job Work',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Process loss must not exceed 4% on grey weight.\n2. Submit shade band & shrinkage test report before dispatch.\n3. Follow Zero Liquid Discharge (ZLD) environmental compliance.',
    items: [
      { item: 'Fabric Dyeing + Bio-Wash + Enzyme + Compacting', spec: 'Shade: As per Approved Lab Dip', colour: 'DTM', hsn: '9988', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },

  // ================= TRIMS TEMPLATES =================
  {
    id: 'trim-full-kit',
    group: 'Trims',
    name: 'Complete Garment Trim Kit',
    shortDesc: 'All essential labels, tags, threads, polybags & cartons in one PO',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Strictly match approved trim card artworks, fonts, Pantone shades, and measurements.\n2. Excess / shortage tolerance: +2% max on trims, 0% shortage.\n3. Bundle neatly by style, colour, and size with clear carton labeling.\n4. All trims must be nickel-free, lead-free, and metal-detector safe.',
    items: [
      { item: 'Woven Main Label (Damask High Density)', spec: '60 × 20 mm · End Fold', colour: 'As per Artwork', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Size Label (Woven / Printed)', spec: 'S / M / L / XL / XXL Breakdown', colour: 'As per Artwork', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Wash Care & Composition Label', spec: '30 × 70 mm · Satin Printed', colour: 'White / Black Ink', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Brand Hangtag + Price / MRP Tag', spec: '350 GSM Matte Card + String', colour: 'CMYK / Pantone', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Sewing Thread (Spun Polyester)', spec: '40/2 · 4000m Cone', colour: 'DTM Shade Match', hsn: '5508', qty: 0, unit: 'cones', rate: 0, amount: 0 },
      { item: 'Barcode / Size Sticker', spec: '50 × 25 mm Thermal Self-Adhesive', colour: 'White / Black', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-labels',
    group: 'Trims',
    name: 'Labels (Main, Size, Care, Brand)',
    shortDesc: 'Damask woven, satin printed & heat-transfer neck labels',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Ultrasonic soft-cut edges required — no sharp/scratchy seams.\n2. Wash-care print must remain legible after 20 home wash cycles.\n3. Pack size-wise separately in labeled poly pouches.',
    items: [
      { item: 'Main Brand Label (Damask Woven)', spec: '60 × 20 mm · Center / End Fold', colour: 'As per Approved Sample', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Size Tab Label', spec: 'S: , M: , L: , XL: , XXL:', colour: 'As per Approved Sample', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Care & Content Label (Satin)', spec: '30 × 75 mm · Double-Sided', colour: 'White / Black', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Outer Brand / Flag Label', spec: '15 × 30 mm · Side Seam', colour: 'As per Artwork', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-tags',
    group: 'Trims',
    name: 'Hangtags, Price Tags & Stickers',
    shortDesc: 'Cardboard hangtags, strings, MRP stickers & barcode rolls',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Barcode scan verification (EAN-13 / UPC) must pass 100% before dispatch.\n2. Exact MRP, style code, and composition per buyer sheet.\n3. Keep moisture-proof outer carton packing.',
    items: [
      { item: 'Main Hangtag (With Eyelet)', spec: '350 GSM FSC Card · Matte Lamination', colour: 'As per Artwork', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Price / MRP Tag', spec: '250 GSM Art Card · Barcode Printed', colour: 'White / Black', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Tag Lock String / Seal Pin', spec: '7 inch Cotton / Recycled Cord', colour: 'Black / Natural', hsn: '5609', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Polybag & Carton Barcode Sticker', spec: 'Self-Adhesive Roll', colour: 'White', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-buttons-zippers',
    group: 'Trims',
    name: 'Buttons, Zippers & Metal Trims',
    shortDesc: 'Horn/resin buttons, YKK-type zippers, eyelets & snap buttons',
    department: 'Trims',
    category: 'Accessories',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Must pass 100% non-ferrous needle detector test & pull-strength test.\n2. Nickel-free, rust-proof, and EN-71 / CPSIA compliant.\n3. Include 2% extra spares for garment packing.',
    items: [
      { item: '2-Hole / 4-Hole Resin Button (Engraved)', spec: '18L (11.5 mm)', colour: 'DTM Shade Match', hsn: '9606', qty: 0, unit: 'gross', rate: 0, amount: 0 },
      { item: 'Zipper (Nylon Coil / Metal #5 Open-End)', spec: 'Custom Length cm · Custom Puller', colour: 'DTM Tape Match', hsn: '9607', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Metal Eyelets / Snap Fasteners', spec: 'Nickel-Free Brass Finish', colour: 'Antique / Matte', hsn: '8308', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-elastic-thread-cord',
    group: 'Trims',
    name: 'Elastic, Drawcords & Sewing Thread',
    shortDesc: 'Knitted/woven elastics, tipped drawcords & poly sewing cones',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 12,
    defaultTerms:
      '1. Elastic stretch & recovery must hold ≥95% after 5 wash cycles.\n2. Drawcord length tolerance ±1 cm; metal/silicone tip securely crimped.\n3. Same dye lot for matching thread cones across entire order.',
    items: [
      { item: 'Knitted / Woven Waistband Elastic', spec: '38 mm Width · High Recovery', colour: 'Black / White', hsn: '5604', qty: 0, unit: 'm', rate: 0, amount: 0 },
      { item: 'Cotton Drawcord (With Tipping)', spec: '130 cm Length · 5 mm Dia', colour: 'DTM Shade Match', hsn: '5609', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Spun Polyester Sewing Thread', spec: '40/2 · 4000m Cone', colour: 'DTM Body Match', hsn: '5508', qty: 0, unit: 'cones', rate: 0, amount: 0 },
      { item: 'Overlock / Flatlock Thread', spec: '50/2 · 5000m Cone', colour: 'DTM Body Match', hsn: '5508', qty: 0, unit: 'cones', rate: 0, amount: 0 },
    ],
  },

  // ================= PACKING & JOB WORK =================
  {
    id: 'pkg-polybag-carton',
    group: 'Packing',
    name: 'Polybags & Export Master Cartons',
    shortDesc: 'Recycled self-seal polybags, 5/7-ply cartons, tissue & tape',
    department: 'Packing',
    category: 'Packing Materials',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Polybags must carry suffocation warning & recycling symbol per buyer spec.\n2. Master cartons: dry moisture-free, minimum 180 GSM Kraft bursting strength.\n3. Deliver flat-packed and strapped on pallets / bundles.',
    items: [
      { item: 'Individual Garment Polybag (Self-Seal)', spec: '10 × 14 in · 120 Gauge · Warning Printed', colour: 'Clear Recycled LDPE', hsn: '3923', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: '5-Ply Export Master Carton', spec: '60 × 40 × 40 cm · 180 GSM Kraft', colour: 'Brown Printed', hsn: '4819', qty: 0, unit: 'cartons', rate: 0, amount: 0 },
      { item: 'Acid-Free Tissue Paper / Collar Insert', spec: 'Standard Folding Size', colour: 'White', hsn: '4802', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'BOPP Packing Tape', spec: '72 mm × 65 m', colour: 'Transparent / Brown', hsn: '3919', qty: 0, unit: 'rolls', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'jw-print-embroidery',
    group: 'Job Work',
    name: 'Printing & Embroidery Job Work',
    shortDesc: 'Screen, digital, sublimation & high-density embroidery PO',
    department: 'Printing',
    category: 'Job Work',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Strictly match approved strike-off / embroidery sample.\n2. Zero-phthalate water-based / PVC-free inks only; pass rub & wash fastness.\n3. Count and inspect cut panels at receipt and dispatch; shortage not allowed.',
    items: [
      { item: 'Chest Screen Print (Water-Based / Pigment)', spec: 'Placement: Center Front · Artwork Ref:', colour: 'As per Strike-Off', hsn: '9988', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Embroidery (Logo / Applique)', spec: 'Stitch Count: · Placement:', colour: 'DTM Thread Match', hsn: '9988', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
];
