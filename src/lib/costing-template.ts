export interface TemplateProcessRow {
  label: string;
  top: number;
  bottom: number;
}

export interface TemplateYarnBlendRow {
  count: string;
  pct: number;
  rate: number;
}

export interface TemplateMeasureRow {
  label: string;
  top: number;
  bottom: number;
}

export interface TemplateConsumptionRow {
  label: string;
  top: number;
  bottom: number;
  highlightYellow?: boolean;
}

export interface TemplateTrimRow {
  label: string;
  rate: number;
}

export interface TemplateCmtRow {
  label: string;
  top: number;
  bottom: number;
}

export interface CostingTemplateData {
  enabled: true;
  sheetDate: string;
  styleLabel: string;
  description: string;
  fabricSpec: string;
  sizeRange: string;

  // Block 1: Summary / FOB / Overheads (left cyan & yellow block)
  exchangeRate: number;
  commPct: number;
  marginPct: number;
  ohPct: number;
  rejSamplePct: number;
  fobPct: number;
  fobAmount: number;
  testingPct: number;
  testingAmount: number;
  printLabel: string;
  printAmount: number;
  embLabel: string;
  embAmount: number;
  extra1Label: string;
  extra1Amount: number;
  extra2Label: string;
  extra2Amount: number;
  targetUsd: number;

  // Block 2: Fabric Process Cost (Top / bottom) + Yarn Blend
  yarnLabel: string;
  yarnTop: number;
  yarnBottom: number;
  topLossPct: number;
  bottomLossPct: number;
  processRows: TemplateProcessRow[];
  yarnBlend: TemplateYarnBlendRow[];

  // Block 3: Measurements, Consumption & Weight in Kgs
  measureRows: TemplateMeasureRow[];
  topGsm: number;
  bottomGsm: number;
  consumptionRows: TemplateConsumptionRow[];
  qtyTop: number;
  qtyBottom: number;
  excessTopPct: number;
  excessBottomPct: number;

  // Block 4A: Trims
  trimsRows: TemplateTrimRow[];

  // Block 4B: CMT
  cmtRows: TemplateCmtRow[];
}

export interface ComputedCostingTemplate {
  // Yarn blend
  blendLines: Array<{ count: string; pct: number; rate: number; contribution: number }>;
  blendTotalRate: number;

  // Fabric block
  topTot: number;
  bottomTot: number;
  topFabCost: number;
  bottomFabCost: number;
  topConsumption: number;
  bottomConsumption: number;
  totalConsumption: number;
  topCostPerPc: number;
  bottomCostPerPc: number;
  fabTotal: number;

  // Kgs block
  qtyKgsTop: number;
  qtyKgsBottom: number;
  qtyKgsTotal: number;
  lossKgsTop: number;
  lossKgsBottom: number;
  wtKgsTop: number;
  wtKgsBottom: number;
  wtKgsTotal: number;

  // Trims & CMT
  trimsTotal: number;
  cmtTopTotal: number;
  cmtBottomTotal: number;
  cmtTotal: number;

  // Summary block
  baseTotal: number;
  rejSampleAmt: number;
  ohAmt: number;
  marginAmt: number;
  commAmt: number;
  rateInr: number;
  fobUsd: number;
  diffUsd: number;
}

function n(v: unknown): number {
  const num = Number(v);
  return Number.isFinite(num) ? num : 0;
}

function todayDisplayDate(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function createBlankCostingTemplate(qty = 500): CostingTemplateData {
  return {
    enabled: true,
    sheetDate: todayDisplayDate(),
    styleLabel: 'Style',
    description: '',
    fabricSpec: '',
    sizeRange: 'Size S to 3XL',

    exchangeRate: 92,
    commPct: 2,
    marginPct: 10,
    ohPct: 10,
    rejSamplePct: 2,
    fobPct: 0.02,
    fobAmount: 0,
    testingPct: 0.01,
    testingAmount: 0,
    printLabel: 'PRINT x2',
    printAmount: 0,
    embLabel: 'emb',
    embAmount: 0,
    extra1Label: 'x',
    extra1Amount: 0,
    extra2Label: 'x',
    extra2Amount: 0,
    targetUsd: 0,

    yarnLabel: '34s 10sorg',
    yarnTop: 0,
    yarnBottom: 0,
    topLossPct: 12,
    bottomLossPct: 12,
    processRows: [
      { label: 'Knitt', top: 0, bottom: 0 },
      { label: 'H Set', top: 0, bottom: 0 },
      { label: 'Dyeing', top: 0, bottom: 0 },
      { label: 'Comp', top: 0, bottom: 0 },
      { label: 'Aop', top: 0, bottom: 0 },
      { label: 'Stend', top: 0, bottom: 0 },
      { label: 'Wash', top: 0, bottom: 0 },
      { label: 'O/Comp', top: 0, bottom: 0 },
      { label: 'CPL', top: 0, bottom: 0 },
    ],
    yarnBlend: [
      { count: '34s', pct: 70, rate: 0 },
      { count: '10s', pct: 30, rate: 0 },
    ],

    measureRows: [
      { label: 'W', top: 0, bottom: 0 },
      { label: 'L', top: 0, bottom: 0 },
      { label: 'AH', top: 0, bottom: 0 },
      { label: 'SL', top: 0, bottom: 0 },
    ],
    topGsm: 0,
    bottomGsm: 0,
    consumptionRows: [
      { label: 'Body', top: 0, bottom: 0, highlightYellow: true },
      { label: 'Slv', top: 0, bottom: 0, highlightYellow: true },
      { label: 'N Rib', top: 0, bottom: 0 },
      { label: 'Seri', top: 0, bottom: 0 },
      { label: 'Pocket', top: 0, bottom: 0 },
    ],
    qtyTop: qty,
    qtyBottom: qty,
    excessTopPct: 3,
    excessBottomPct: 3,

    trimsRows: [
      { label: 'min size', rate: 0 },
      { label: 'Size', rate: 0 },
      { label: 'wcl', rate: 0 },
      { label: 'Pri tag', rate: 0 },
      { label: 'Tab', rate: 0 },
      { label: 'Poly', rate: 0 },
      { label: 'Carton', rate: 0 },
      { label: 'N Tape', rate: 0 },
      { label: 's thread', rate: 0 },
      { label: 'back lab', rate: 0 },
      { label: 'TISSUE', rate: 0 },
      { label: 'Elastic', rate: 0 },
      { label: 'Rope', rate: 0 },
    ],

    cmtRows: [
      { label: 'cutt', top: 0, bottom: 0 },
      { label: 'str', top: 0, bottom: 0 },
      { label: 'PT', top: 0, bottom: 0 },
      { label: 'sing', top: 0, bottom: 0 },
      { label: 'check', top: 0, bottom: 0 },
      { label: 'iron', top: 0, bottom: 0 },
      { label: 'packing', top: 0, bottom: 0 },
      { label: 'Fusing', top: 0, bottom: 0 },
      { label: 'Others', top: 0, bottom: 0 },
    ],
  };
}

/**
 * Exact reference sample matching the user's attached costing sheet template.
 */
export function createSampleCostingTemplate(): CostingTemplateData {
  return {
    enabled: true,
    sheetDate: '23-12-2026',
    styleLabel: 'Style',
    description: 'MENS T SHIRT',
    fabricSpec: '240 GSM, TERRY, 100% COTTON',
    sizeRange: 'Size S to 3XL',

    exchangeRate: 92,
    commPct: 2,
    marginPct: 10,
    ohPct: 10,
    rejSamplePct: 2,
    fobPct: 0.02,
    fobAmount: 4,
    testingPct: 0.01,
    testingAmount: 1,
    printLabel: 'PRINT x2',
    printAmount: 14,
    embLabel: 'emb',
    embAmount: 10,
    extra1Label: 'x',
    extra1Amount: 0,
    extra2Label: 'x',
    extra2Amount: 0,
    targetUsd: 1.3,

    yarnLabel: '34s 10sorg',
    yarnTop: 341,
    yarnBottom: 329,
    topLossPct: 12,
    bottomLossPct: 12,
    processRows: [
      { label: 'Knitt', top: 16, bottom: 45 },
      { label: 'H Set', top: 0, bottom: 0 },
      { label: 'Dyeing', top: 75, bottom: 75 },
      { label: 'Comp', top: 11, bottom: 6 },
      { label: 'Aop', top: 0, bottom: 0 },
      { label: 'Stend', top: 23, bottom: 0 },
      { label: 'Wash', top: 0, bottom: 0 },
      { label: 'O/Comp', top: 0, bottom: 0 },
      { label: 'CPL', top: 7.16, bottom: 0.2 },
    ],
    yarnBlend: [
      { count: '34s', pct: 70, rate: 353 },
      { count: '10s', pct: 30, rate: 316 },
    ],

    measureRows: [
      { label: 'W', top: 44, bottom: 0 },
      { label: 'L', top: 58, bottom: 0 },
      { label: 'AH', top: 38, bottom: 0 },
      { label: 'SL', top: 18, bottom: 0 },
    ],
    topGsm: 0,
    bottomGsm: 0,
    consumptionRows: [
      { label: 'Body', top: 0, bottom: 0, highlightYellow: true },
      { label: 'Slv', top: 0, bottom: 0, highlightYellow: true },
      { label: 'N Rib', top: 355, bottom: 10 },
      { label: 'Seri', top: 3, bottom: 0 },
      { label: 'Pocket', top: 0, bottom: 0 },
    ],
    qtyTop: 500,
    qtyBottom: 500,
    excessTopPct: 3,
    excessBottomPct: 3,

    trimsRows: [
      { label: 'min size', rate: 4.5 },
      { label: 'Size', rate: 0 },
      { label: 'wcl', rate: 1 },
      { label: 'Pri tag', rate: 3.5 },
      { label: 'Tab', rate: 0.4 },
      { label: 'Poly', rate: 2.5 },
      { label: 'Carton', rate: 1.5 },
      { label: 'N Tape', rate: 0 },
      { label: 's thread', rate: 2 },
      { label: 'back lab', rate: 8 },
      { label: 'TISSUE', rate: 0.2 },
      { label: 'Elastic', rate: 0 },
      { label: 'Rope', rate: 0 },
    ],

    cmtRows: [
      { label: 'cutt', top: 4, bottom: 0 },
      { label: 'str', top: 0.4, bottom: 0 },
      { label: 'PT', top: 10, bottom: 0 },
      { label: 'sing', top: 3, bottom: 0 },
      { label: 'check', top: 4.5, bottom: 0 },
      { label: 'iron', top: 3, bottom: 0 },
      { label: 'packing', top: 3, bottom: 0 },
      { label: 'Fusing', top: 0, bottom: 0 },
      { label: 'Others', top: 2, bottom: 0 },
    ],
  };
}

export function parseCostingTemplateJson(raw?: string | null): CostingTemplateData | null {
  if (!raw || raw.trim() === '' || raw.trim() === '{}') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CostingTemplateData>;
    if (!parsed || typeof parsed !== 'object' || !parsed.enabled) return null;
    const base = createBlankCostingTemplate();
    return {
      ...base,
      ...parsed,
      enabled: true,
      processRows: Array.isArray(parsed.processRows) ? parsed.processRows : base.processRows,
      yarnBlend: Array.isArray(parsed.yarnBlend) ? parsed.yarnBlend : base.yarnBlend,
      measureRows: Array.isArray(parsed.measureRows) ? parsed.measureRows : base.measureRows,
      consumptionRows: Array.isArray(parsed.consumptionRows) ? parsed.consumptionRows : base.consumptionRows,
      trimsRows: Array.isArray(parsed.trimsRows) ? parsed.trimsRows : base.trimsRows,
      cmtRows: Array.isArray(parsed.cmtRows) ? parsed.cmtRows : base.cmtRows,
    };
  } catch {
    return null;
  }
}

export function computeCostingTemplate(data: CostingTemplateData): ComputedCostingTemplate {
  // Yarn blend calculation
  const blendLines = (data.yarnBlend || []).map((row) => {
    const pct = n(row.pct);
    const rate = n(row.rate);
    return {
      count: row.count || '',
      pct,
      rate,
      contribution: Number(((pct / 100) * rate).toFixed(2)),
    };
  });
  const blendTotalRate = Number(blendLines.reduce((s, r) => s + r.contribution, 0).toFixed(1));

  // Fabric process totals (Top & bottom)
  const procTop = (data.processRows || []).reduce((s, r) => s + n(r.top), 0);
  const procBottom = (data.processRows || []).reduce((s, r) => s + n(r.bottom), 0);
  const topTotRaw = n(data.yarnTop) + procTop;
  const bottomTotRaw = n(data.yarnBottom) + procBottom;
  const topTot = Math.round(topTotRaw);
  const bottomTot = Math.round(bottomTotRaw);

  const topLossPct = n(data.topLossPct);
  const bottomLossPct = n(data.bottomLossPct);
  const topFabCost = Math.round(topTotRaw * (1 + topLossPct / 100));
  const bottomFabCost = Math.round(bottomTotRaw * (1 + bottomLossPct / 100));

  // Consumption totals (grams / pc)
  const topConsumption = (data.consumptionRows || []).reduce((s, r) => s + n(r.top), 0);
  const bottomConsumption = (data.consumptionRows || []).reduce((s, r) => s + n(r.bottom), 0);
  const totalConsumption = topConsumption + bottomConsumption;

  // Cost / pc from fabric
  const topCostPerPc = topConsumption > 0 ? Math.ceil((topFabCost * topConsumption) / 1000) : 0;
  const bottomCostPerPc = bottomConsumption > 0 ? Math.ceil((bottomFabCost * bottomConsumption) / 1000) : 0;
  const fabTotal = topCostPerPc + bottomCostPerPc;

  // Order Weight / Kgs calculator
  const qtyTop = n(data.qtyTop);
  const qtyBottom = n(data.qtyBottom);
  const excessTopPct = n(data.excessTopPct);
  const excessBottomPct = n(data.excessBottomPct);

  const qtyKgsTopRaw = (topConsumption * qtyTop * (1 + excessTopPct / 100)) / 1000;
  const qtyKgsBottomRaw = (bottomConsumption * qtyBottom * (1 + excessBottomPct / 100)) / 1000;
  const qtyKgsTop = Math.ceil(qtyKgsTopRaw);
  const qtyKgsBottom = Math.ceil(qtyKgsBottomRaw);
  const qtyKgsTotal = qtyKgsTop + qtyKgsBottom;

  const lossKgsTop = Math.round((qtyKgsTop * topLossPct) / 100);
  const lossKgsBottom = Math.round((qtyKgsBottom * bottomLossPct) / 100);
  const wtKgsTop = qtyKgsTop + lossKgsTop;
  const wtKgsBottom = qtyKgsBottom + lossKgsBottom;
  const wtKgsTotal = wtKgsTop + wtKgsBottom;

  // Trims total
  const trimsTotal = Number((data.trimsRows || []).reduce((s, r) => s + n(r.rate), 0).toFixed(2));

  // CMT total
  const cmtTopTotal = Number((data.cmtRows || []).reduce((s, r) => s + n(r.top), 0).toFixed(2));
  const cmtBottomTotal = Number((data.cmtRows || []).reduce((s, r) => s + n(r.bottom), 0).toFixed(2));
  const cmtTotal = Number((cmtTopTotal + cmtBottomTotal).toFixed(2));

  // Summary cascading math matching attached Excel format:
  // baseTotal = FAB + CMT + TRIMS + fob + TESTING + PRINT + emb + extra1 + extra2
  const trimsRounded = Math.round(trimsTotal);
  const cmtRounded = Math.round(cmtTotal);
  const baseTotal =
    fabTotal +
    cmtRounded +
    trimsRounded +
    n(data.fobAmount) +
    n(data.testingAmount) +
    n(data.printAmount) +
    n(data.embAmount) +
    n(data.extra1Amount) +
    n(data.extra2Amount);

  const rejSampleAmt = Math.round(baseTotal * (n(data.rejSamplePct) / 100));
  const ohAmt = Math.round((baseTotal + rejSampleAmt) * (n(data.ohPct) / 100));
  const marginAmt = Math.round((baseTotal + rejSampleAmt + ohAmt) * (n(data.marginPct) / 100));
  const commAmt = Math.round((baseTotal + rejSampleAmt + ohAmt + marginAmt) * (n(data.commPct) / 100));
  const rateInr = Math.round(baseTotal + rejSampleAmt + ohAmt + marginAmt + commAmt);

  const exRate = n(data.exchangeRate) > 0 ? n(data.exchangeRate) : 1;
  const fobUsd = Number((rateInr / exRate).toFixed(2));
  const diffUsd = Number((n(data.targetUsd) - fobUsd).toFixed(2));

  return {
    blendLines,
    blendTotalRate,
    topTot,
    bottomTot,
    topFabCost,
    bottomFabCost,
    topConsumption,
    bottomConsumption,
    totalConsumption,
    topCostPerPc,
    bottomCostPerPc,
    fabTotal,
    qtyKgsTop,
    qtyKgsBottom,
    qtyKgsTotal,
    lossKgsTop,
    lossKgsBottom,
    wtKgsTop,
    wtKgsBottom,
    wtKgsTotal,
    trimsTotal,
    cmtTopTotal,
    cmtBottomTotal,
    cmtTotal,
    baseTotal,
    rejSampleAmt,
    ohAmt,
    marginAmt,
    commAmt,
    rateInr,
    fobUsd,
    diffUsd,
  };
}

/**
 * Converts exact template data into the standard costing_sheets itemized arrays
 * so existing PO/Supplier Bill budget caps, dashboards, and summaries stay in sync.
 */
export function templateToLegacyItems(data: CostingTemplateData) {
  const calc = computeCostingTemplate(data);

  const fabricItems = [
    ...(calc.topConsumption > 0 || calc.topFabCost > 0
      ? [
          {
            fabricType: 'Top Fabric',
            composition: data.fabricSpec || data.yarnLabel || '',
            gsm: n(data.topGsm),
            width: '',
            consumption: Number((calc.topConsumption / 1000).toFixed(4)),
            wastagePct: n(data.topLossPct),
            rate: calc.topTot,
          },
        ]
      : []),
    ...(calc.bottomConsumption > 0 || calc.bottomFabCost > 0
      ? [
          {
            fabricType: 'Bottom Fabric',
            composition: data.fabricSpec || data.yarnLabel || '',
            gsm: n(data.bottomGsm),
            width: '',
            consumption: Number((calc.bottomConsumption / 1000).toFixed(4)),
            wastagePct: n(data.bottomLossPct),
            rate: calc.bottomTot,
          },
        ]
      : []),
  ];

  const trimsItems = (data.trimsRows || [])
    .filter((t) => n(t.rate) > 0)
    .map((t) => ({ name: t.label || 'Trim', qty: 1, rate: n(t.rate) }));

  const printingItems = [
    ...(n(data.printAmount) > 0 ? [{ name: data.printLabel || 'PRINT', qty: 1, rate: n(data.printAmount) }] : []),
    ...(n(data.embAmount) > 0 ? [{ name: data.embLabel || 'Embroidery', qty: 1, rate: n(data.embAmount) }] : []),
  ];

  const manufacturingItems = (data.cmtRows || [])
    .filter((c) => n(c.top) + n(c.bottom) > 0)
    .map((c) => ({ stage: c.label || 'CMT', rate: Number((n(c.top) + n(c.bottom)).toFixed(2)) }));

  const otherCosts = [
    ...(n(data.fobAmount) > 0 ? [{ stage: 'FOB', rate: n(data.fobAmount) }] : []),
    ...(n(data.testingAmount) > 0 ? [{ stage: 'Testing', rate: n(data.testingAmount) }] : []),
    ...(n(data.extra1Amount) > 0 ? [{ stage: data.extra1Label || 'Extra 1', rate: n(data.extra1Amount) }] : []),
    ...(n(data.extra2Amount) > 0 ? [{ stage: data.extra2Label || 'Extra 2', rate: n(data.extra2Amount) }] : []),
    ...(calc.rejSampleAmt > 0 ? [{ stage: `Rej+Sample (${data.rejSamplePct}%)`, rate: calc.rejSampleAmt }] : []),
    ...(calc.ohAmt > 0 ? [{ stage: `O/H exp (${data.ohPct}%)`, rate: calc.ohAmt }] : []),
    ...(calc.commAmt > 0 ? [{ stage: `Commission (${data.commPct}%)`, rate: calc.commAmt }] : []),
  ];

  return {
    fabricItems,
    trimsItems,
    printingItems,
    manufacturingItems,
    otherCosts,
    profitMarginPct: n(data.marginPct),
    calculated: calc,
  };
}

/**
 * Converts any legacy costing sheet record (or AI-extracted costing JSON)
 * into the exact 4-block Excel costing template so every sheet opens, edits,
 * views, and exports in the user's exact format.
 */
export function legacySheetToTemplate(input: {
  styleNumber?: string;
  description?: string;
  orderQty?: number;
  profitMarginPct?: number;
  fabricItems?: Array<{
    fabricType?: string;
    composition?: string;
    gsm?: number;
    consumption?: number;
    wastagePct?: number;
    rate?: number;
  }>;
  trimsItems?: Array<{ name?: string; qty?: number; rate?: number }>;
  printingItems?: Array<{ name?: string; qty?: number; rate?: number }>;
  manufacturingItems?: Array<{ stage?: string; rate?: number }>;
  otherCosts?: Array<{ stage?: string; rate?: number }>;
  createdAt?: string;
}): CostingTemplateData {
  const qty = Math.max(0, Math.round(n(input.orderQty) || 500));
  const base = createBlankCostingTemplate(qty);
  const fabList = Array.isArray(input.fabricItems) ? input.fabricItems : [];
  const trimList = Array.isArray(input.trimsItems) ? input.trimsItems : [];
  const printList = Array.isArray(input.printingItems) ? input.printingItems : [];
  const mfgList = Array.isArray(input.manufacturingItems) ? input.manufacturingItems : [];
  const otherList = Array.isArray(input.otherCosts) ? input.otherCosts : [];

  const firstFab = fabList[0];
  const secondFab = fabList[1];

  const toGrams = (cons?: number) => {
    const c = n(cons);
    if (c <= 0) return 0;
    // Legacy stores consumption in kg/pc (e.g. 0.358) -> convert to grams/pc (358)
    return c < 5 ? Math.round(c * 1000) : Math.round(c);
  };

  const fabricSpecParts = [
    firstFab?.gsm ? `${firstFab.gsm} GSM` : '',
    firstFab?.composition || '',
  ].filter(Boolean);

  // Map trims items into template rows (preserving blank template structure if empty)
  const mappedTrims: TemplateTrimRow[] = trimList.length
    ? trimList.map((t) => ({
        label: t.name || 'Trim',
        rate: Number((n(t.qty || 1) * n(t.rate)).toFixed(2)),
      }))
    : base.trimsRows;

  // Map printing/embroidery items into PRINT / emb fields
  let printLabel = base.printLabel;
  let printAmount = 0;
  let embLabel = base.embLabel;
  let embAmount = 0;
  for (const p of printList) {
    const amt = Number((n(p.qty || 1) * n(p.rate)).toFixed(2));
    const nm = (p.name || '').toLowerCase();
    if (nm.includes('emb')) {
      embLabel = p.name || 'emb';
      embAmount += amt;
    } else if (printAmount === 0) {
      printLabel = p.name || 'PRINT';
      printAmount += amt;
    } else {
      embLabel = p.name || embLabel;
      embAmount += amt;
    }
  }

  // Map CMT rows
  const mappedCmt: TemplateCmtRow[] = mfgList.length
    ? mfgList.map((m) => ({
        label: m.stage || 'Stage',
        top: Number(n(m.rate).toFixed(2)),
        bottom: 0,
      }))
    : base.cmtRows;

  // Map other costs into fob / TESTING / extra1 / extra2
  let fobAmount = 0;
  let testingAmount = 0;
  let extra1Label = 'x';
  let extra1Amount = 0;
  let extra2Label = 'x';
  let extra2Amount = 0;
  for (const o of otherList) {
    const nm = (o.stage || '').toLowerCase();
    const r = Number(n(o.rate).toFixed(2));
    if (nm.includes('fob')) {
      fobAmount += r;
    } else if (nm.includes('test')) {
      testingAmount += r;
    } else if (extra1Amount === 0) {
      extra1Label = o.stage || 'x';
      extra1Amount = r;
    } else {
      extra2Label = o.stage || 'x';
      extra2Amount += r;
    }
  }

  const consumptionRows: TemplateConsumptionRow[] = [
    { label: 'Body', top: toGrams(firstFab?.consumption), bottom: toGrams(secondFab?.consumption), highlightYellow: true },
    { label: 'Slv', top: 0, bottom: 0, highlightYellow: true },
    { label: 'N Rib', top: 0, bottom: 0 },
    { label: 'Seri', top: 0, bottom: 0 },
    { label: 'Pocket', top: 0, bottom: 0 },
  ];

  // If 3+ legacy fabric rows exist (e.g. Contrast/Trim/Rib), slot them cleanly
  if (fabList.length > 2) {
    for (let i = 2; i < fabList.length && i < 5; i += 1) {
      consumptionRows[i] = {
        label: fabList[i].fabricType?.replace(/\s*fabric$/i, '') || consumptionRows[i].label,
        top: toGrams(fabList[i].consumption),
        bottom: 0,
      };
    }
  }

  let formattedDate = base.sheetDate;
  if (input.createdAt) {
    const d = new Date(input.createdAt);
    if (!Number.isNaN(d.getTime())) {
      formattedDate = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
    }
  }

  return {
    ...base,
    sheetDate: formattedDate,
    description: input.description || input.styleNumber || '',
    fabricSpec: fabricSpecParts.join(', '),
    marginPct: input.profitMarginPct !== undefined ? n(input.profitMarginPct) : base.marginPct,
    yarnTop: firstFab ? Math.round(n(firstFab.rate)) : 0,
    yarnBottom: secondFab ? Math.round(n(secondFab.rate)) : 0,
    topLossPct: firstFab && n(firstFab.wastagePct) > 0 ? n(firstFab.wastagePct) : base.topLossPct,
    bottomLossPct: secondFab && n(secondFab.wastagePct) > 0 ? n(secondFab.wastagePct) : base.bottomLossPct,
    topGsm: firstFab ? Math.round(n(firstFab.gsm)) : 0,
    bottomGsm: secondFab ? Math.round(n(secondFab.gsm)) : 0,
    consumptionRows,
    qtyTop: qty,
    qtyBottom: qty,
    trimsRows: mappedTrims,
    cmtRows: mappedCmt,
    printLabel,
    printAmount,
    embLabel,
    embAmount,
    fobAmount,
    testingAmount,
    extra1Label,
    extra1Amount,
    extra2Label,
    extra2Amount,
  };
}

