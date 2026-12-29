import {
  computeCostingTemplate,
  legacySheetToTemplate,
  parseCostingTemplateJson,
  type CostingTemplateData,
} from './costing-template.ts';
import type { PoLineItem } from './po-templates.ts';

export type CostBucketKey = 'fabric' | 'trims' | 'printing' | 'mfg' | 'other';

export const COST_BUCKET_LABELS: Record<CostBucketKey, string> = {
  fabric: 'Fabric / Yarn / Process',
  trims: 'Trims & Packing',
  printing: 'Print & Embroidery',
  mfg: 'CMT / Job Work',
  other: 'Other Costs',
};

export interface CostingLineCap {
  key: string;
  bucket: CostBucketKey;
  group: 'Fabric' | 'Fabric Process' | 'Trims' | 'Print & Emb' | 'CMT / Process' | 'Other';
  label: string;
  unit: 'kg' | 'pc';
  fixedRate: number;
  rateNote: string;
  fixedQty: number;
  fixedBudgetInr: number;
}

export interface CostingLineRollup extends CostingLineCap {
  alreadyUsedInr: number;
  alreadyUsedQty: number;
  thisPoInr: number;
  thisPoQty: number;
  availableInr: number;
  newTotalUsedInr: number;
  varianceInr: number;
  variancePct: number;
  status: 'within' | 'over' | 'unused';
}

export interface PoLineEvaluation {
  rowIndex: number;
  item: string;
  costingLineKey: string;
  costingLineLabel: string;
  bucket: CostBucketKey;
  group: string;
  unit: string;
  poQty: number;
  poRateInr: number;
  poAmountInr: number;
  fixedRate: number;
  fixedQty: number;
  fixedBudgetInr: number;
  alreadyUsedInr: number;
  availableInr: number;
  newTotalUsedInr: number;
  rateExceeded: boolean;
  rateVariance: number;
  budgetExceeded: boolean;
  budgetVarianceInr: number;
  variancePct: number;
  status: 'ok' | 'rate_over' | 'budget_over' | 'both_over' | 'unmapped';
  reason: string;
}

export interface PoBucketEvaluation {
  bucket: CostBucketKey;
  label: string;
  fixedInr: number;
  alreadyUsedInr: number;
  thisPoInr: number;
  availableInr: number;
  newTotalUsedInr: number;
  overByInr: number;
  exceeded: boolean;
}

export interface PoCostViolation {
  scope: 'line_rate' | 'line_budget' | 'bucket' | 'total';
  key: string;
  label: string;
  fixedValue: number;
  usedValue: number;
  thisPoValue: number;
  overBy: number;
  unit: 'INR/unit' | 'INR';
  message: string;
}

export interface PoCostEvaluation {
  hasCosting: boolean;
  withinLimit: boolean;
  requiresAdminApproval: boolean;
  statusSummary: string;
  lineResults: PoLineEvaluation[];
  costingLineRollup: CostingLineRollup[];
  bucketResults: PoBucketEvaluation[];
  totalCheck: {
    fixedInr: number;
    alreadyUsedInr: number;
    thisPoInr: number;
    availableInr: number;
    newTotalUsedInr: number;
    overByInr: number;
    exceeded: boolean;
  };
  violations: PoCostViolation[];
}

export interface CostingSheetLike {
  id?: number;
  styleNumber?: string;
  versionNo?: number;
  currency?: string;
  orderQty?: number;
  profitMarginPct?: number;
  fabricTotal?: number;
  trimsTotal?: number;
  printingTotal?: number;
  manufacturingTotal?: number;
  otherTotal?: number;
  totalProductionCost?: number;
  fabricItemsJson?: string | null;
  trimsItemsJson?: string | null;
  printingItemsJson?: string | null;
  manufacturingItemsJson?: string | null;
  otherCostsJson?: string | null;
  templateJson?: string | null;
  createdAt?: string | Date | null;
}

function n(v: unknown): number {
  const num = Number(v);
  return Number.isFinite(num) ? num : 0;
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function slugKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function safeParseArray<T>(raw?: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function normalizeCostBucket(department = '', category = ''): CostBucketKey {
  const s = `${department} ${category}`.toLowerCase();
  if (s.includes('trim') || s.includes('pack') || s.includes('label') || s.includes('access') || s.includes('poly') || s.includes('carton')) {
    return 'trims';
  }
  if (s.includes('print') || s.includes('emb')) return 'printing';
  if (s.includes('cmt') || s.includes('job') || s.includes('sew') || s.includes('cut') || s.includes('stitch') || s.includes('finish') || s.includes('wash') || s.includes('iron') || s.includes('manufact')) {
    return 'mfg';
  }
  if (s.includes('fab') || s.includes('yarn') || s.includes('knit') || s.includes('dye') || s.includes('comp') || s.includes('stend') || s.includes('stenter') || s.includes('aop') || s.includes('heat')) {
    return 'fabric';
  }
  return 'other';
}

function toInrFactor(currency = 'INR', explicitRate?: number): number {
  const cur = String(currency || 'INR').toUpperCase();
  if (cur === 'INR') return 1;
  if (explicitRate && explicitRate > 0) return explicitRate;
  if (cur === 'USD') return 84;
  if (cur === 'EUR') return 91;
  if (cur === 'GBP') return 106;
  if (cur === 'AED') return 22.9;
  return 1;
}

/**
 * Extracts every single line-level cost cap (fabric/yarn, each fabric process,
 * each trim, printing, embroidery, each CMT stage, and other direct costs)
 * from a saved costing sheet so POs can be mapped and strictly restricted per line.
 */
export function buildCostingLineCaps(
  sheet: CostingSheetLike,
  fallbackOrderQty = 0,
  fxToInr = 1,
): CostingLineCap[] {
  const parsedTpl = parseCostingTemplateJson(sheet.templateJson);
  const factor = parsedTpl ? 1 : fxToInr > 0 ? fxToInr : toInrFactor(sheet.currency);
  const tpl: CostingTemplateData =
    parsedTpl ??
    legacySheetToTemplate({
      styleNumber: sheet.styleNumber,
      orderQty: sheet.orderQty || fallbackOrderQty,
      profitMarginPct: sheet.profitMarginPct,
      fabricItems: safeParseArray(sheet.fabricItemsJson),
      trimsItems: safeParseArray(sheet.trimsItemsJson),
      printingItems: safeParseArray(sheet.printingItemsJson),
      manufacturingItems: safeParseArray(sheet.manufacturingItemsJson),
      otherCosts: safeParseArray(sheet.otherCostsJson),
    });

  const calc = computeCostingTemplate(tpl);
  const qtyTop = Math.max(n(tpl.qtyTop || sheet.orderQty || fallbackOrderQty), 0);
  const qtyBottom = Math.max(n(tpl.qtyBottom || sheet.orderQty || fallbackOrderQty), 0);
  const orderQty = Math.max(n(sheet.orderQty || fallbackOrderQty || qtyTop || qtyBottom), 1);
  const caps: CostingLineCap[] = [];

  // 1. All-in Fabric caps (Top / Bottom) — for ready fabric POs
  if (calc.topFabCost > 0 || calc.wtKgsTop > 0) {
    caps.push({
      key: 'fabric:top-all-in',
      bucket: 'fabric',
      group: 'Fabric',
      label: 'Top Fabric (All-In)',
      unit: 'kg',
      fixedRate: round2(calc.topTot * factor),
      rateNote: `₹${round2(calc.topTot * factor)}/kg (incl. ${tpl.topLossPct}% loss: ₹${round2(calc.topFabCost * factor)}/kg)`,
      fixedQty: Math.max(calc.wtKgsTop, calc.qtyKgsTop),
      fixedBudgetInr: round2(calc.topCostPerPc * (qtyTop || orderQty) * factor),
    });
  }
  if (calc.bottomFabCost > 0 || calc.wtKgsBottom > 0) {
    caps.push({
      key: 'fabric:bottom-all-in',
      bucket: 'fabric',
      group: 'Fabric',
      label: 'Bottom Fabric (All-In)',
      unit: 'kg',
      fixedRate: round2(calc.bottomTot * factor),
      rateNote: `₹${round2(calc.bottomTot * factor)}/kg (incl. ${tpl.bottomLossPct}% loss: ₹${round2(calc.bottomFabCost * factor)}/kg)`,
      fixedQty: Math.max(calc.wtKgsBottom, calc.qtyKgsBottom),
      fixedBudgetInr: round2(calc.bottomCostPerPc * (qtyBottom || orderQty) * factor),
    });
  }

  // 2. Yarn purchase cap
  if (n(tpl.yarnTop) > 0 || n(tpl.yarnBottom) > 0) {
    const topWt = Math.max(calc.wtKgsTop, calc.qtyKgsTop);
    const botWt = Math.max(calc.wtKgsBottom, calc.qtyKgsBottom);
    const totalYarnKg = topWt + botWt;
    const totalYarnBudget = (topWt * n(tpl.yarnTop) + botWt * n(tpl.yarnBottom)) * factor;
    const maxRate = Math.max(n(tpl.yarnTop), n(tpl.yarnBottom)) * factor;
    caps.push({
      key: 'process:yarn',
      bucket: 'fabric',
      group: 'Fabric Process',
      label: `Yarn (${tpl.yarnLabel || 'Raw Yarn'})`,
      unit: 'kg',
      fixedRate: round2(maxRate),
      rateNote:
        n(tpl.yarnBottom) > 0 && n(tpl.yarnTop) > 0
          ? `Top ₹${round2(n(tpl.yarnTop) * factor)} / Bot ₹${round2(n(tpl.yarnBottom) * factor)} /kg`
          : `₹${round2(maxRate)}/kg`,
      fixedQty: round2(totalYarnKg),
      fixedBudgetInr: round2(totalYarnBudget),
    });
  }

  // 3. Individual Fabric Process caps (Knitt, H Set, Dyeing, Comp, Aop, Stend, Wash, O/Comp, CPL)
  for (const proc of tpl.processRows || []) {
    const topRate = n(proc.top);
    const botRate = n(proc.bottom);
    if (topRate <= 0 && botRate <= 0) continue;
    const label = (proc.label || 'Process').trim();
    const topWt = Math.max(calc.wtKgsTop, calc.qtyKgsTop);
    const botWt = Math.max(calc.wtKgsBottom, calc.qtyKgsBottom);
    const totalWt = (topRate > 0 ? topWt : 0) + (botRate > 0 ? botWt : 0) || Math.max(calc.wtKgsTotal, 0);
    const maxRate = Math.max(topRate, botRate) * factor;
    const budget = (topRate * topWt + botRate * botWt) * factor;
    caps.push({
      key: `process:${slugKey(label)}`,
      bucket: 'fabric',
      group: 'Fabric Process',
      label: `${label}`,
      unit: 'kg',
      fixedRate: round2(maxRate),
      rateNote:
        topRate > 0 && botRate > 0 && topRate !== botRate
          ? `Top ₹${round2(topRate * factor)} / Bot ₹${round2(botRate * factor)} /kg`
          : `₹${round2(maxRate)}/kg`,
      fixedQty: round2(totalWt),
      fixedBudgetInr: round2(budget),
    });
  }

  // 4. Individual Trim caps (every trim row with rate > 0)
  for (const tr of tpl.trimsRows || []) {
    const rate = n(tr.rate);
    if (rate <= 0) continue;
    const label = (tr.label || 'Trim').trim();
    caps.push({
      key: `trim:${slugKey(label)}`,
      bucket: 'trims',
      group: 'Trims',
      label,
      unit: 'pc',
      fixedRate: round2(rate * factor),
      rateNote: `₹${round2(rate * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(rate * orderQty * factor),
    });
  }

  // 5. Printing & Embroidery caps
  if (n(tpl.printAmount) > 0) {
    const label = (tpl.printLabel || 'PRINT').trim();
    caps.push({
      key: 'print:print',
      bucket: 'printing',
      group: 'Print & Emb',
      label,
      unit: 'pc',
      fixedRate: round2(n(tpl.printAmount) * factor),
      rateNote: `₹${round2(n(tpl.printAmount) * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(n(tpl.printAmount) * orderQty * factor),
    });
  }
  if (n(tpl.embAmount) > 0) {
    const label = (tpl.embLabel || 'Embroidery').trim();
    caps.push({
      key: 'print:emb',
      bucket: 'printing',
      group: 'Print & Emb',
      label,
      unit: 'pc',
      fixedRate: round2(n(tpl.embAmount) * factor),
      rateNote: `₹${round2(n(tpl.embAmount) * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(n(tpl.embAmount) * orderQty * factor),
    });
  }

  // 6. Individual CMT / Manufacturing stage caps
  for (const cm of tpl.cmtRows || []) {
    const totalRate = n(cm.top) + n(cm.bottom);
    if (totalRate <= 0) continue;
    const label = (cm.label || 'CMT Stage').trim();
    caps.push({
      key: `cmt:${slugKey(label)}`,
      bucket: 'mfg',
      group: 'CMT / Process',
      label: `CMT · ${label}`,
      unit: 'pc',
      fixedRate: round2(totalRate * factor),
      rateNote:
        n(cm.bottom) > 0 && n(cm.top) > 0
          ? `Top ₹${round2(n(cm.top) * factor)} + Bot ₹${round2(n(cm.bottom) * factor)} /pc`
          : `₹${round2(totalRate * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(totalRate * orderQty * factor),
    });
  }

  // 7. Other direct cost lines (FOB, Testing, Extra 1, Extra 2 — excluding overheads/margin/commission)
  if (n(tpl.fobAmount) > 0) {
    caps.push({
      key: 'other:fob',
      bucket: 'other',
      group: 'Other',
      label: 'FOB / Logistics',
      unit: 'pc',
      fixedRate: round2(n(tpl.fobAmount) * factor),
      rateNote: `₹${round2(n(tpl.fobAmount) * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(n(tpl.fobAmount) * orderQty * factor),
    });
  }
  if (n(tpl.testingAmount) > 0) {
    caps.push({
      key: 'other:testing',
      bucket: 'other',
      group: 'Other',
      label: 'Testing / Lab',
      unit: 'pc',
      fixedRate: round2(n(tpl.testingAmount) * factor),
      rateNote: `₹${round2(n(tpl.testingAmount) * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(n(tpl.testingAmount) * orderQty * factor),
    });
  }
  if (n(tpl.extra1Amount) > 0) {
    const label = (tpl.extra1Label && tpl.extra1Label !== 'x' ? tpl.extra1Label : 'Extra Cost 1').trim();
    caps.push({
      key: 'other:extra1',
      bucket: 'other',
      group: 'Other',
      label,
      unit: 'pc',
      fixedRate: round2(n(tpl.extra1Amount) * factor),
      rateNote: `₹${round2(n(tpl.extra1Amount) * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(n(tpl.extra1Amount) * orderQty * factor),
    });
  }
  if (n(tpl.extra2Amount) > 0) {
    const label = (tpl.extra2Label && tpl.extra2Label !== 'x' ? tpl.extra2Label : 'Extra Cost 2').trim();
    caps.push({
      key: 'other:extra2',
      bucket: 'other',
      group: 'Other',
      label,
      unit: 'pc',
      fixedRate: round2(n(tpl.extra2Amount) * factor),
      rateNote: `₹${round2(n(tpl.extra2Amount) * factor)}/pc`,
      fixedQty: orderQty,
      fixedBudgetInr: round2(n(tpl.extra2Amount) * orderQty * factor),
    });
  }

  return caps;
}

export interface BudgetSheetLineItem {
  key: string;
  bucket: CostBucketKey;
  group: 'Fabric' | 'Fabric Process' | 'Trims' | 'Print & Emb' | 'CMT / Process' | 'Other';
  label: string;
  unit: 'kg' | 'pc';
  costingRate: number;
  costingQty: number;
  costingAmountInr: number;
  fixedRate: number;
  fixedQty: number;
  fixedBudgetInr: number;
  remarks: string;
  topQty?: number;
  topRate?: number;
  bottomQty?: number;
  bottomRate?: number;
  costingTopRate?: number;
  costingBottomRate?: number;
}

const DEFAULT_PROCESS_LIST = [
  'Knitt',
  'H Set',
  'Dyeing',
  'Comp',
  'Aop',
  'Stend',
  'Wash',
  'O/Comp',
  'CPL',
];

const DEFAULT_TRIMS_LIST = [
  'min size',
  'Size',
  'wcl',
  'Pri tag',
  'Tab',
  'Poly',
  'Carton',
  'N Tape',
  's thread',
  'back lab',
  'TISSUE',
  'Elastic',
  'Rope',
];

const DEFAULT_CMT_LIST = [
  'cutt',
  'str',
  'PT',
  'sing',
  'check',
  'iron',
  'packing',
  'Fusing',
  'Others',
];

/**
 * Extracts every single itemized cost row from a Costing Sheet for the separate
 * Fixed Budget Sheet — including Yarn, ALL fabric processes (Knitt, H Set,
 * Dyeing, Comp, Aop, Stend, Wash, O/Comp, CPL), ALL trims/labels, ALL CMT stages,
 * and Print/Emb/FOB/Testing — keeping 0-rate rows editable and preserving Top/Bottom
 * rates WITHOUT double-counting "Fabric (All-In)".
 */
export function buildBudgetSheetRefLines(
  sheet: CostingSheetLike | null,
  fallbackOrderQty = 0,
  fxToInr = 1,
): { lines: BudgetSheetLineItem[]; topWtKg: number; bottomWtKg: number; orderQty: number } {
  const orderQty = Math.max(n(sheet?.orderQty || fallbackOrderQty), 1);
  if (!sheet) {
    const lines: BudgetSheetLineItem[] = [
      {
        key: 'process:yarn',
        bucket: 'fabric',
        group: 'Fabric Process',
        label: 'Yarn',
        unit: 'kg',
        costingRate: 0,
        costingQty: 0,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: 0,
        fixedBudgetInr: 0,
        remarks: '',
        topQty: 0,
        topRate: 0,
        bottomQty: 0,
        bottomRate: 0,
        costingTopRate: 0,
        costingBottomRate: 0,
      },
      ...DEFAULT_PROCESS_LIST.map((label) => ({
        key: `process:${slugKey(label)}`,
        bucket: 'fabric' as const,
        group: 'Fabric Process' as const,
        label,
        unit: 'kg' as const,
        costingRate: 0,
        costingQty: 0,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: 0,
        fixedBudgetInr: 0,
        remarks: '',
        topQty: 0,
        topRate: 0,
        bottomQty: 0,
        bottomRate: 0,
        costingTopRate: 0,
        costingBottomRate: 0,
      })),
      ...DEFAULT_TRIMS_LIST.map((label) => ({
        key: `trim:${slugKey(label)}`,
        bucket: 'trims' as const,
        group: 'Trims' as const,
        label,
        unit: 'pc' as const,
        costingRate: 0,
        costingQty: orderQty,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: orderQty,
        fixedBudgetInr: 0,
        remarks: '',
      })),
      ...DEFAULT_CMT_LIST.map((label) => ({
        key: `cmt:${slugKey(label)}`,
        bucket: 'mfg' as const,
        group: 'CMT / Process' as const,
        label,
        unit: 'pc' as const,
        costingRate: 0,
        costingQty: orderQty,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: orderQty,
        fixedBudgetInr: 0,
        remarks: '',
        topQty: orderQty,
        topRate: 0,
        bottomQty: orderQty,
        bottomRate: 0,
        costingTopRate: 0,
        costingBottomRate: 0,
      })),
      {
        key: 'print:print',
        bucket: 'printing',
        group: 'Print & Emb',
        label: 'PRINT',
        unit: 'pc',
        costingRate: 0,
        costingQty: orderQty,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: orderQty,
        fixedBudgetInr: 0,
        remarks: '',
      },
      {
        key: 'print:emb',
        bucket: 'printing',
        group: 'Print & Emb',
        label: 'Embroidery',
        unit: 'pc',
        costingRate: 0,
        costingQty: orderQty,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: orderQty,
        fixedBudgetInr: 0,
        remarks: '',
      },
      {
        key: 'other:fob',
        bucket: 'other',
        group: 'Other',
        label: 'FOB / Logistics',
        unit: 'pc',
        costingRate: 0,
        costingQty: orderQty,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: orderQty,
        fixedBudgetInr: 0,
        remarks: '',
      },
      {
        key: 'other:testing',
        bucket: 'other',
        group: 'Other',
        label: 'Testing / Lab',
        unit: 'pc',
        costingRate: 0,
        costingQty: orderQty,
        costingAmountInr: 0,
        fixedRate: 0,
        fixedQty: orderQty,
        fixedBudgetInr: 0,
        remarks: '',
      },
    ];
    return { lines, topWtKg: 0, bottomWtKg: 0, orderQty };
  }

  const parsedTpl = parseCostingTemplateJson(sheet.templateJson);
  const factor = parsedTpl ? 1 : fxToInr > 0 ? fxToInr : toInrFactor(sheet.currency);
  const tpl: CostingTemplateData =
    parsedTpl ??
    legacySheetToTemplate({
      styleNumber: sheet.styleNumber,
      orderQty: sheet.orderQty || fallbackOrderQty,
      profitMarginPct: sheet.profitMarginPct,
      fabricItems: safeParseArray(sheet.fabricItemsJson),
      trimsItems: safeParseArray(sheet.trimsItemsJson),
      printingItems: safeParseArray(sheet.printingItemsJson),
      manufacturingItems: safeParseArray(sheet.manufacturingItemsJson),
      otherCosts: safeParseArray(sheet.otherCostsJson),
    });

  const calc = computeCostingTemplate(tpl);
  const topWtKg = round2(Math.max(calc.wtKgsTop, calc.qtyKgsTop));
  const bottomWtKg = round2(Math.max(calc.wtKgsBottom, calc.qtyKgsBottom));
  const qty = Math.max(n(tpl.qtyTop || sheet.orderQty || fallbackOrderQty), 1);
  const usedKeys = new Set<string>();
  const uniqKey = (base: string) => {
    let k = base;
    let i = 1;
    while (usedKeys.has(k)) {
      k = `${base}-${i++}`;
    }
    usedKeys.add(k);
    return k;
  };

  const lines: BudgetSheetLineItem[] = [];

  // 1. Yarn line (Top & Bottom kg + rate)
  const yarnTopRate = round2(n(tpl.yarnTop) * factor);
  const yarnBotRate = round2(n(tpl.yarnBottom) * factor);
  const yarnQty = round2(topWtKg + bottomWtKg);
  const yarnAmt = round2(topWtKg * yarnTopRate + bottomWtKg * yarnBotRate);
  const yarnMaxRate = Math.max(yarnTopRate, yarnBotRate);
  const yarnLabel = tpl.yarnLabel?.trim() ? `Yarn (${tpl.yarnLabel.trim()})` : 'Yarn';
  lines.push({
    key: uniqKey('process:yarn'),
    bucket: 'fabric',
    group: 'Fabric Process',
    label: yarnLabel,
    unit: 'kg',
    costingRate: yarnMaxRate,
    costingQty: yarnQty,
    costingAmountInr: yarnAmt,
    fixedRate: yarnMaxRate,
    fixedQty: yarnQty,
    fixedBudgetInr: yarnAmt,
    remarks: '',
    topQty: topWtKg,
    topRate: yarnTopRate,
    bottomQty: bottomWtKg,
    bottomRate: yarnBotRate,
    costingTopRate: yarnTopRate,
    costingBottomRate: yarnBotRate,
  });

  // 2. ALL Fabric Process lines (include even 0-rate rows like H Set, Aop, Wash, O/Comp)
  const procRows = Array.isArray(tpl.processRows) && tpl.processRows.length > 0
    ? tpl.processRows
    : DEFAULT_PROCESS_LIST.map((label) => ({ label, top: 0, bottom: 0 }));

  for (const proc of procRows) {
    const label = (proc.label || '').trim();
    if (!label) continue;
    const tRate = round2(n(proc.top) * factor);
    const bRate = round2(n(proc.bottom) * factor);
    const tQ = topWtKg;
    const bQ = bottomWtKg;
    const totalWt = round2(tQ + bQ);
    const amt = round2(tQ * tRate + bQ * bRate);
    const maxRate = Math.max(tRate, bRate);
    lines.push({
      key: uniqKey(`process:${slugKey(label)}`),
      bucket: 'fabric',
      group: 'Fabric Process',
      label,
      unit: 'kg',
      costingRate: maxRate,
      costingQty: totalWt,
      costingAmountInr: amt,
      fixedRate: maxRate,
      fixedQty: totalWt,
      fixedBudgetInr: amt,
      remarks: '',
      topQty: tQ,
      topRate: tRate,
      bottomQty: bQ,
      bottomRate: bRate,
      costingTopRate: tRate,
      costingBottomRate: bRate,
    });
  }

  // 3. ALL Trims & Labels lines (include even 0-rate rows like Size, N Tape, Elastic, Rope)
  const trimRows = Array.isArray(tpl.trimsRows) && tpl.trimsRows.length > 0
    ? tpl.trimsRows
    : DEFAULT_TRIMS_LIST.map((label) => ({ label, rate: 0 }));

  for (const tr of trimRows) {
    const label = (tr.label || '').trim();
    if (!label) continue;
    const rate = round2(n(tr.rate) * factor);
    const amt = round2(rate * qty);
    lines.push({
      key: uniqKey(`trim:${slugKey(label)}`),
      bucket: 'trims',
      group: 'Trims',
      label,
      unit: 'pc',
      costingRate: rate,
      costingQty: qty,
      costingAmountInr: amt,
      fixedRate: rate,
      fixedQty: qty,
      fixedBudgetInr: amt,
      remarks: '',
    });
  }

  // 4. ALL CMT / Manufacturing process lines (Top & Bottom per pc — include 0-rate rows!)
  const cmtRows = Array.isArray(tpl.cmtRows) && tpl.cmtRows.length > 0
    ? tpl.cmtRows
    : DEFAULT_CMT_LIST.map((label) => ({ label, top: 0, bottom: 0 }));

  for (const cm of cmtRows) {
    const label = (cm.label || '').trim();
    if (!label) continue;
    const tRate = round2(n(cm.top) * factor);
    const bRate = round2(n(cm.bottom) * factor);
    const totalRate = round2(tRate + bRate);
    const amt = round2(totalRate * qty);
    lines.push({
      key: uniqKey(`cmt:${slugKey(label)}`),
      bucket: 'mfg',
      group: 'CMT / Process',
      label,
      unit: 'pc',
      costingRate: totalRate,
      costingQty: qty,
      costingAmountInr: amt,
      fixedRate: totalRate,
      fixedQty: qty,
      fixedBudgetInr: amt,
      remarks: '',
      topQty: qty,
      topRate: tRate,
      bottomQty: qty,
      bottomRate: bRate,
      costingTopRate: tRate,
      costingBottomRate: bRate,
    });
  }

  // 5. Print & Embroidery (always visible)
  const printRate = round2(n(tpl.printAmount) * factor);
  lines.push({
    key: uniqKey('print:print'),
    bucket: 'printing',
    group: 'Print & Emb',
    label: (tpl.printLabel || 'PRINT').trim(),
    unit: 'pc',
    costingRate: printRate,
    costingQty: qty,
    costingAmountInr: round2(printRate * qty),
    fixedRate: printRate,
    fixedQty: qty,
    fixedBudgetInr: round2(printRate * qty),
    remarks: '',
  });
  const embRate = round2(n(tpl.embAmount) * factor);
  lines.push({
    key: uniqKey('print:emb'),
    bucket: 'printing',
    group: 'Print & Emb',
    label: (tpl.embLabel || 'Embroidery').trim(),
    unit: 'pc',
    costingRate: embRate,
    costingQty: qty,
    costingAmountInr: round2(embRate * qty),
    fixedRate: embRate,
    fixedQty: qty,
    fixedBudgetInr: round2(embRate * qty),
    remarks: '',
  });

  // 6. Other direct cost lines (FOB, Testing, Extras)
  const fobRate = round2(n(tpl.fobAmount) * factor);
  lines.push({
    key: uniqKey('other:fob'),
    bucket: 'other',
    group: 'Other',
    label: 'FOB / Logistics',
    unit: 'pc',
    costingRate: fobRate,
    costingQty: qty,
    costingAmountInr: round2(fobRate * qty),
    fixedRate: fobRate,
    fixedQty: qty,
    fixedBudgetInr: round2(fobRate * qty),
    remarks: '',
  });
  const testRate = round2(n(tpl.testingAmount) * factor);
  lines.push({
    key: uniqKey('other:testing'),
    bucket: 'other',
    group: 'Other',
    label: 'Testing / Lab',
    unit: 'pc',
    costingRate: testRate,
    costingQty: qty,
    costingAmountInr: round2(testRate * qty),
    fixedRate: testRate,
    fixedQty: qty,
    fixedBudgetInr: round2(testRate * qty),
    remarks: '',
  });
  if (n(tpl.extra1Amount) > 0 || (tpl.extra1Label && tpl.extra1Label.trim() !== '' && tpl.extra1Label.trim() !== 'x')) {
    const r = round2(n(tpl.extra1Amount) * factor);
    lines.push({
      key: uniqKey('other:extra1'),
      bucket: 'other',
      group: 'Other',
      label: (tpl.extra1Label && tpl.extra1Label !== 'x' ? tpl.extra1Label : 'Extra Cost 1').trim(),
      unit: 'pc',
      costingRate: r,
      costingQty: qty,
      costingAmountInr: round2(r * qty),
      fixedRate: r,
      fixedQty: qty,
      fixedBudgetInr: round2(r * qty),
      remarks: '',
    });
  }
  if (n(tpl.extra2Amount) > 0 || (tpl.extra2Label && tpl.extra2Label.trim() !== '' && tpl.extra2Label.trim() !== 'x')) {
    const r = round2(n(tpl.extra2Amount) * factor);
    lines.push({
      key: uniqKey('other:extra2'),
      bucket: 'other',
      group: 'Other',
      label: (tpl.extra2Label && tpl.extra2Label !== 'x' ? tpl.extra2Label : 'Extra Cost 2').trim(),
      unit: 'pc',
      costingRate: r,
      costingQty: qty,
      costingAmountInr: round2(r * qty),
      fixedRate: r,
      fixedQty: qty,
      fixedBudgetInr: round2(r * qty),
      remarks: '',
    });
  }

  return { lines, topWtKg, bottomWtKg, orderQty: qty };
}

const KEYWORD_ALIASES: Array<{ match: RegExp; prefer: RegExp }> = [
  { match: /knit/i, prefer: /knit/i },
  { match: /heat\s*seat|heat\s*set|h\s*set/i, prefer: /h\s*set|heat/i },
  { match: /dye/i, prefer: /dye/i },
  { match: /o\s*\/?\s*comp/i, prefer: /o\s*\/?\s*comp/i },
  { match: /comp/i, prefer: /^comp|compact/i },
  { match: /aop|all\s*over|rotary/i, prefer: /aop/i },
  { match: /stend|stenter/i, prefer: /stend|stenter/i },
  { match: /wash\s*care|care\s*lab|\bwcl\b/i, prefer: /wcl|care/i },
  { match: /wash|bio/i, prefer: /^wash|bio/i },
  { match: /cpl/i, prefer: /cpl/i },
  { match: /yarn|34s|10s|30s|24s|40s/i, prefer: /yarn/i },
  { match: /single\s*jersey|terry|fleece|pique|interlock|rib|lycra|body\s*fabric|bottom\s*fabric/i, prefer: /fabric\s*\(all-in\)|yarn/i },
  { match: /main\s*size|min\s*size/i, prefer: /min\s*size|main\s*size/i },
  { match: /size\s*label|size\s*sticker|^size$/i, prefer: /^size$/i },
  { match: /pri\s*tag|price\s*tag|hang\s*tag|tag/i, prefer: /pri\s*tag|tag/i },
  { match: /back\s*lab|main\s*lab|woven\s*lab|brand\s*lab/i, prefer: /back\s*lab|main\s*lab/i },
  { match: /poly/i, prefer: /poly/i },
  { match: /carton|box|corrugat/i, prefer: /carton/i },
  { match: /n\s*tape|neck\s*tape|twill\s*tape/i, prefer: /n\s*tape|tape/i },
  { match: /sewing\s*thread|s\s*thread|thread|cone/i, prefer: /s\s*thread|thread/i },
  { match: /tissue/i, prefer: /tissue/i },
  { match: /elastic/i, prefer: /elastic/i },
  { match: /rope|draw\s*cord|cord/i, prefer: /rope|cord/i },
  { match: /\btab\b/i, prefer: /\btab\b/i },
  { match: /emb|embroid/i, prefer: /emb/i },
  { match: /print|screen|dtf|plastisol/i, prefer: /print/i },
  { match: /cutt/i, prefer: /cutt/i },
  { match: /stitch|sew|\bpt\b/i, prefer: /\bpt\b|stitch/i },
  { match: /sing|singer/i, prefer: /sing/i },
  { match: /check|qc|inspect/i, prefer: /check/i },
  { match: /iron|press|steam/i, prefer: /iron/i },
  { match: /pack/i, prefer: /pack/i },
  { match: /fus/i, prefer: /fus/i },
  { match: /test|lab/i, prefer: /test/i },
  { match: /fob|freight|transport/i, prefer: /fob/i },
];

export function suggestCostingLineKey(
  itemText: string,
  caps: CostingLineCap[],
  preferredBucket?: CostBucketKey,
): string {
  const txt = String(itemText || '').trim().toLowerCase();
  if (!txt || caps.length === 0) return '';

  // Direct exact label match
  const exact = caps.find((c) => c.label.toLowerCase() === txt || c.key.toLowerCase() === txt);
  if (exact) return exact.key;

  // Substring label match (longest label first)
  const sorted = [...caps].sort((a, b) => b.label.length - a.label.length);
  const sub = sorted.find(
    (c) =>
      c.label.length >= 2 &&
      (txt.includes(c.label.toLowerCase()) || c.label.toLowerCase().includes(txt)),
  );
  if (sub) return sub.key;

  // Keyword alias matching
  const pool = preferredBucket ? [...caps.filter((c) => c.bucket === preferredBucket), ...caps] : caps;
  for (const rule of KEYWORD_ALIASES) {
    if (rule.match.test(txt)) {
      const hit = pool.find((c) => rule.prefer.test(c.label) || rule.prefer.test(c.key));
      if (hit) return hit.key;
    }
  }

  return '';
}

export function evaluatePoAgainstCosting(params: {
  hasCosting: boolean;
  costingVersionLabel?: string;
  lineCaps: CostingLineCap[];
  budgets: Record<CostBucketKey | 'total', number>;
  committedByBucket: Record<CostBucketKey | 'total', number>;
  committedByLine: Record<string, { amountInr: number; qty: number }>;
  poDepartment: string;
  poCategory: string;
  poCurrency: string;
  poItems: PoLineItem[];
  poFxToInr?: number;
}): PoCostEvaluation {
  const fx = params.poFxToInr && params.poFxToInr > 0 ? params.poFxToInr : toInrFactor(params.poCurrency);
  const defaultBucket = normalizeCostBucket(params.poDepartment, params.poCategory);
  const capMap = new Map(params.lineCaps.map((c) => [c.key, c]));

  if (!params.hasCosting) {
    const subtotalInr = params.poItems.reduce(
      (s, it) => s + n(it.qty) * n(it.rate) * fx,
      0,
    );
    return {
      hasCosting: false,
      withinLimit: true,
      requiresAdminApproval: false,
      statusSummary: 'No saved costing sheet linked to this order yet.',
      lineResults: [],
      costingLineRollup: [],
      bucketResults: [],
      totalCheck: {
        fixedInr: 0,
        alreadyUsedInr: 0,
        thisPoInr: round2(subtotalInr),
        availableInr: 0,
        newTotalUsedInr: round2(subtotalInr),
        overByInr: 0,
        exceeded: false,
      },
      violations: [],
    };
  }

  const lineResults: PoLineEvaluation[] = [];
  const violations: PoCostViolation[] = [];
  const thisPoByLine = new Map<string, { amountInr: number; qty: number }>();
  const thisPoByBucket: Record<CostBucketKey, number> = {
    fabric: 0,
    trims: 0,
    printing: 0,
    mfg: 0,
    other: 0,
  };
  let thisPoTotalInr = 0;

  params.poItems.forEach((rawItem, idx) => {
    const itemName = String(rawItem.item || '').trim();
    const qty = Math.max(0, n(rawItem.qty));
    const rateInr = round2(Math.max(0, n(rawItem.rate)) * fx);
    const amountInr = round2(qty * rateInr);
    if (!itemName && amountInr === 0) return;

    thisPoTotalInr += amountInr;
    const mappedKey =
      rawItem.costingLineKey && capMap.has(rawItem.costingLineKey)
        ? rawItem.costingLineKey
        : suggestCostingLineKey(itemName, params.lineCaps, defaultBucket);
    const cap = mappedKey ? capMap.get(mappedKey) : undefined;
    const bucket = cap?.bucket ?? defaultBucket;
    thisPoByBucket[bucket] += amountInr;

    if (!cap) {
      lineResults.push({
        rowIndex: idx,
        item: itemName || `Line ${idx + 1}`,
        costingLineKey: '',
        costingLineLabel: 'Unmapped (Bucket Cap)',
        bucket,
        group: COST_BUCKET_LABELS[bucket],
        unit: rawItem.unit || 'pc',
        poQty: qty,
        poRateInr: rateInr,
        poAmountInr: amountInr,
        fixedRate: 0,
        fixedQty: 0,
        fixedBudgetInr: 0,
        alreadyUsedInr: 0,
        availableInr: 0,
        newTotalUsedInr: amountInr,
        rateExceeded: false,
        rateVariance: 0,
        budgetExceeded: false,
        budgetVarianceInr: 0,
        variancePct: 0,
        status: 'unmapped',
        reason: `Checked against ${COST_BUCKET_LABELS[bucket]} total cap.`,
      });
      return;
    }

    const prevCommitted = params.committedByLine[cap.key] ?? { amountInr: 0, qty: 0 };
    const prevThisPo = thisPoByLine.get(cap.key) ?? { amountInr: 0, qty: 0 };
    const nextThisPo = {
      amountInr: round2(prevThisPo.amountInr + amountInr),
      qty: round2(prevThisPo.qty + qty),
    };
    thisPoByLine.set(cap.key, nextThisPo);

    const newTotalUsedInr = round2(prevCommitted.amountInr + nextThisPo.amountInr);
    const availableInr = round2(Math.max(0, cap.fixedBudgetInr - prevCommitted.amountInr));
    const rateExceeded =
      cap.fixedRate > 0 ? rateInr > cap.fixedRate + 0.01 : rateInr > 0.01;
    const budgetExceeded =
      cap.fixedBudgetInr > 0 ? newTotalUsedInr > cap.fixedBudgetInr + 1 : nextThisPo.amountInr > 1;
    const rateVariance = round2(rateInr - cap.fixedRate);
    const budgetVarianceInr = round2(newTotalUsedInr - cap.fixedBudgetInr);
    const variancePct =
      cap.fixedBudgetInr > 0
        ? Number(((budgetVarianceInr / cap.fixedBudgetInr) * 100).toFixed(1))
        : budgetExceeded
          ? 100
          : 0;

    let status: PoLineEvaluation['status'] = 'ok';
    const reasons: string[] = [];
    if (rateExceeded && budgetExceeded) {
      status = 'both_over';
      reasons.push(
        `Rate ₹${rateInr}/${cap.unit} > fixed ₹${cap.fixedRate}/${cap.unit} (+₹${rateVariance})`,
        `Total ₹${newTotalUsedInr} > fixed ₹${cap.fixedBudgetInr} (+₹${budgetVarianceInr})`,
      );
    } else if (rateExceeded) {
      status = 'rate_over';
      reasons.push(`Rate ₹${rateInr}/${cap.unit} > fixed ₹${cap.fixedRate}/${cap.unit} (+₹${rateVariance})`);
    } else if (budgetExceeded) {
      status = 'budget_over';
      reasons.push(`Total ₹${newTotalUsedInr} > fixed ₹${cap.fixedBudgetInr} (+₹${budgetVarianceInr})`);
    }

    if (rateExceeded) {
      violations.push({
        scope: 'line_rate',
        key: cap.key,
        label: cap.label,
        fixedValue: cap.fixedRate,
        usedValue: 0,
        thisPoValue: rateInr,
        overBy: rateVariance,
        unit: 'INR/unit',
        message:
          cap.fixedRate > 0
            ? `${cap.label}: PO rate ₹${rateInr.toLocaleString('en-IN')}/${cap.unit} exceeds fixed frozen budget rate ₹${cap.fixedRate.toLocaleString('en-IN')}/${cap.unit} by ₹${rateVariance.toLocaleString('en-IN')}.`
            : `${cap.label}: Fixed frozen budget rate is ₹0/${cap.unit}. Update & re-freeze the Budget Sheet before purchasing at ₹${rateInr.toLocaleString('en-IN')}/${cap.unit}.`,
      });
    }
    if (budgetExceeded) {
      violations.push({
        scope: 'line_budget',
        key: cap.key,
        label: cap.label,
        fixedValue: cap.fixedBudgetInr,
        usedValue: round2(prevCommitted.amountInr),
        thisPoValue: nextThisPo.amountInr,
        overBy: budgetVarianceInr,
        unit: 'INR',
        message:
          cap.fixedBudgetInr > 0
            ? `${cap.label}: Cumulative ₹${Math.round(newTotalUsedInr).toLocaleString('en-IN')} exceeds fixed frozen line budget ₹${Math.round(cap.fixedBudgetInr).toLocaleString('en-IN')} by ₹${Math.round(budgetVarianceInr).toLocaleString('en-IN')}.`
            : `${cap.label}: Fixed frozen line budget is ₹0. Update & re-freeze the Budget Sheet before creating this PO.`,
      });
    }

    lineResults.push({
      rowIndex: idx,
      item: itemName || cap.label,
      costingLineKey: cap.key,
      costingLineLabel: cap.label,
      bucket: cap.bucket,
      group: cap.group,
      unit: cap.unit,
      poQty: qty,
      poRateInr: rateInr,
      poAmountInr: amountInr,
      fixedRate: cap.fixedRate,
      fixedQty: cap.fixedQty,
      fixedBudgetInr: cap.fixedBudgetInr,
      alreadyUsedInr: round2(prevCommitted.amountInr),
      availableInr,
      newTotalUsedInr,
      rateExceeded,
      rateVariance,
      budgetExceeded,
      budgetVarianceInr,
      variancePct,
      status,
      reason: reasons.length > 0 ? reasons.join(' · ') : 'Within fixed costing limit.',
    });
  });

  // Rollup across all costing lines (for Calculating Mapping table)
  const costingLineRollup: CostingLineRollup[] = params.lineCaps.map((cap) => {
    const prev = params.committedByLine[cap.key] ?? { amountInr: 0, qty: 0 };
    const curr = thisPoByLine.get(cap.key) ?? { amountInr: 0, qty: 0 };
    const newTotalUsedInr = round2(prev.amountInr + curr.amountInr);
    const availableInr = round2(Math.max(0, cap.fixedBudgetInr - prev.amountInr));
    const varianceInr = round2(newTotalUsedInr - cap.fixedBudgetInr);
    const variancePct =
      cap.fixedBudgetInr > 0 ? Number(((varianceInr / cap.fixedBudgetInr) * 100).toFixed(1)) : 0;
    const isOver = cap.fixedBudgetInr > 0 && newTotalUsedInr > cap.fixedBudgetInr + 1;
    const lineRateOver = lineResults.some(
      (lr) => lr.costingLineKey === cap.key && lr.rateExceeded,
    );
    return {
      ...cap,
      alreadyUsedInr: round2(prev.amountInr),
      alreadyUsedQty: round2(prev.qty),
      thisPoInr: round2(curr.amountInr),
      thisPoQty: round2(curr.qty),
      availableInr,
      newTotalUsedInr,
      varianceInr,
      variancePct,
      status: isOver || lineRateOver ? 'over' : newTotalUsedInr > 0 ? 'within' : 'unused',
    };
  });

  // Bucket-level caps
  const bucketKeys: CostBucketKey[] = ['fabric', 'trims', 'printing', 'mfg', 'other'];
  const bucketResults: PoBucketEvaluation[] = bucketKeys.map((bucket) => {
    const fixedInr = round2(params.budgets[bucket] ?? 0);
    const alreadyUsedInr = round2(params.committedByBucket[bucket] ?? 0);
    const thisPoInr = round2(thisPoByBucket[bucket] ?? 0);
    const newTotalUsedInr = round2(alreadyUsedInr + thisPoInr);
    const availableInr = round2(Math.max(0, fixedInr - alreadyUsedInr));
    const exceeded = thisPoInr > 0 && fixedInr > 0 && newTotalUsedInr > fixedInr + 1;
    const overByInr = exceeded ? round2(newTotalUsedInr - fixedInr) : 0;
    if (exceeded) {
      violations.push({
        scope: 'bucket',
        key: bucket,
        label: COST_BUCKET_LABELS[bucket],
        fixedValue: fixedInr,
        usedValue: alreadyUsedInr,
        thisPoValue: thisPoInr,
        overBy: overByInr,
        unit: 'INR',
        message: `${COST_BUCKET_LABELS[bucket]} bucket total ₹${Math.round(newTotalUsedInr).toLocaleString('en-IN')} exceeds fixed ₹${Math.round(fixedInr).toLocaleString('en-IN')} by ₹${Math.round(overByInr).toLocaleString('en-IN')}.`,
      });
    }
    return {
      bucket,
      label: COST_BUCKET_LABELS[bucket],
      fixedInr,
      alreadyUsedInr,
      thisPoInr,
      availableInr,
      newTotalUsedInr,
      overByInr,
      exceeded,
    };
  });

  // Order Total cap
  const totalFixed = round2(params.budgets.total ?? 0);
  const totalUsed = round2(params.committedByBucket.total ?? 0);
  const totalThisPo = round2(thisPoTotalInr);
  const totalNewUsed = round2(totalUsed + totalThisPo);
  const totalAvailable = round2(Math.max(0, totalFixed - totalUsed));
  const totalExceeded = totalThisPo > 0 && totalFixed > 0 && totalNewUsed > totalFixed + 1;
  const totalOverBy = totalExceeded ? round2(totalNewUsed - totalFixed) : 0;

  if (totalExceeded) {
    violations.push({
      scope: 'total',
      key: 'total',
      label: 'Total Order Cost',
      fixedValue: totalFixed,
      usedValue: totalUsed,
      thisPoValue: totalThisPo,
      overBy: totalOverBy,
      unit: 'INR',
      message: `Total order PO spend ₹${Math.round(totalNewUsed).toLocaleString('en-IN')} exceeds fixed order costing ₹${Math.round(totalFixed).toLocaleString('en-IN')} by ₹${Math.round(totalOverBy).toLocaleString('en-IN')}.`,
    });
  }

  // Deduplicate violations by scope+key
  const uniqueViolations: PoCostViolation[] = [];
  const seenKeys = new Set<string>();
  for (const v of violations) {
    const id = `${v.scope}:${v.key}`;
    if (seenKeys.has(id)) continue;
    seenKeys.add(id);
    uniqueViolations.push(v);
  }

  const withinLimit = uniqueViolations.length === 0;
  const label = params.costingVersionLabel ? ` (${params.costingVersionLabel})` : '';
  return {
    hasCosting: true,
    withinLimit,
    requiresAdminApproval: !withinLimit,
    statusSummary: withinLimit
      ? `All trims, processes, rates, and budgets are within fixed costing${label}.`
      : `${uniqueViolations.length} cost limit(s) exceeded${label} — Admin Manager approval required before making this PO.`,
    lineResults,
    costingLineRollup,
    bucketResults,
    totalCheck: {
      fixedInr: totalFixed,
      alreadyUsedInr: totalUsed,
      thisPoInr: totalThisPo,
      availableInr: totalAvailable,
      newTotalUsedInr: totalNewUsed,
      overByInr: totalOverBy,
      exceeded: totalExceeded,
    },
    violations: uniqueViolations,
  };
}
