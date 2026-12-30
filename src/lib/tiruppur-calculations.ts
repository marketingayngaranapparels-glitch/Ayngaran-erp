export interface KnitProgrammeInput {
  orderQty: number;
  excessPct: number;
  consumptionPerPcKg: number;
  knittingLossPct: number;
  dyeingLossPct: number;
  compactingLossPct: number;
  cuttingLossPct: number;
  bagWeightKg?: number;
  actualIssuedKg?: number;
  actualCutPcs?: number;
  actualEndBitsKg?: number;
}

export interface KnitProgrammeResult {
  plannedPcs: number;
  netGarmentKg: number;
  cuttingFabricKg: number;
  dyedFabricKg: number;
  greyFabricKg: number;
  totalYarnKg: number;
  bagsRequired: number;
  overallLossPct: number;
  expectedCutFromIssuedPcs: number;
  actualConsumedPerPcKg: number;
  varianceKg: number;
  endBitPct: number;
}

function grossUp(kg: number, lossPct: number): number {
  const safeLoss = Math.min(Math.max(Number(lossPct || 0), 0), 50);
  if (safeLoss <= 0) return kg;
  return kg / (1 - safeLoss / 100);
}

/**
 * Tiruppur knitwear Yarn-to-Fabric BOM & Cutting Reconciliation formula.
 * Works backwards from finished garment weight through cutting, compacting,
 * dyeing, and knitting process losses to determine exact Grey Yarn kg & Bags.
 */
export function computeKnitProgramme(input: KnitProgrammeInput): KnitProgrammeResult {
  const orderQty = Math.max(0, Number(input.orderQty || 0));
  const excessPct = Math.max(0, Number(input.excessPct || 0));
  const cons = Math.max(0, Number(input.consumptionPerPcKg || 0));
  const bagWt = Math.max(1, Number(input.bagWeightKg || 60));

  const plannedPcs = Math.round(orderQty * (1 + excessPct / 100));
  const netGarmentKg = Number((plannedPcs * cons).toFixed(2));
  const cuttingFabricKg = Number(grossUp(netGarmentKg, input.cuttingLossPct).toFixed(2));
  const dyedFabricKg = Number(grossUp(cuttingFabricKg, input.compactingLossPct).toFixed(2));
  const greyFabricKg = Number(grossUp(dyedFabricKg, input.dyeingLossPct).toFixed(2));
  const totalYarnKg = Number(grossUp(greyFabricKg, input.knittingLossPct).toFixed(2));
  const bagsRequired = Number((totalYarnKg / bagWt).toFixed(2));
  const overallLossPct =
    netGarmentKg > 0 ? Number((((totalYarnKg - netGarmentKg) / totalYarnKg) * 100).toFixed(2)) : 0;

  const actualIssuedKg = Math.max(0, Number(input.actualIssuedKg || 0));
  const actualCutPcs = Math.max(0, Number(input.actualCutPcs || 0));
  const actualEndBitsKg = Math.max(0, Number(input.actualEndBitsKg || 0));
  const expectedCutFromIssuedPcs =
    cons > 0 ? Math.round((actualIssuedKg * (1 - Number(input.cuttingLossPct || 0) / 100)) / cons) : 0;
  const actualConsumedPerPcKg =
    actualCutPcs > 0 ? Number(((actualIssuedKg - actualEndBitsKg) / actualCutPcs).toFixed(4)) : 0;
  const expectedForActualCutKg =
    actualCutPcs > 0 ? grossUp(actualCutPcs * cons, input.cuttingLossPct) : 0;
  const varianceKg =
    actualCutPcs > 0 && actualIssuedKg > 0
      ? Number((actualIssuedKg - actualEndBitsKg - expectedForActualCutKg).toFixed(2))
      : 0;
  const endBitPct =
    actualIssuedKg > 0 ? Number(((actualEndBitsKg / actualIssuedKg) * 100).toFixed(2)) : 0;

  return {
    plannedPcs,
    netGarmentKg,
    cuttingFabricKg,
    dyedFabricKg,
    greyFabricKg,
    totalYarnKg,
    bagsRequired,
    overallLossPct,
    expectedCutFromIssuedPcs,
    actualConsumedPerPcKg,
    varianceKg,
    endBitPct,
  };
}

export const TIRUPPUR_KNIT_FABRIC_PRESETS = [
  'Single Jersey',
  '1x1 Rib',
  '2x1 Rib',
  'Interlock',
  'Pique / Polo',
  'French Terry',
  'Brushed Fleece',
  'Lycra Jersey',
  'Auto Striper',
] as const;

export const TIRUPPUR_YARN_COUNTS = [
  '20s Combed',
  '24s Combed',
  '26s Combed',
  '30s Combed',
  '34s Combed',
  '40s Combed',
  '30s Organic',
  '30s Melange',
  '24s PC (60/40)',
  '30s CVC (60/40)',
  '100% Recycled Cotton',
] as const;

export const TIRUPPUR_PIECE_RATE_PRESETS = [
  { department: 'Cutting', operationName: 'Layering & Cutting', defaultRate: 2.5 },
  { department: 'Sewing', operationName: '4-Thread Overlock (Body)', defaultRate: 4.0 },
  { department: 'Sewing', operationName: 'Flatlock (Hem / Sleeve)', defaultRate: 3.0 },
  { department: 'Sewing', operationName: 'Collar / Neckband Attach', defaultRate: 2.25 },
  { department: 'Sewing', operationName: 'Shoulder Tape / Back Neck', defaultRate: 1.75 },
  { department: 'Sewing', operationName: 'Single Needle (Singer)', defaultRate: 2.5 },
  { department: 'Sewing', operationName: 'Buttonhole / Bartack', defaultRate: 1.25 },
  { department: 'Sewing', operationName: 'Full Garment Make (CMT)', defaultRate: 22.0 },
  { department: 'Checking', operationName: 'Trimming & Initial Checking', defaultRate: 2.0 },
  { department: 'Checking', operationName: 'Final AQL Checking', defaultRate: 1.5 },
  { department: 'Ironing', operationName: 'Steam Ironing', defaultRate: 2.5 },
  { department: 'Packing', operationName: 'Tagging, Folding & Polybag', defaultRate: 2.25 },
  { department: 'Packing', operationName: 'Master Carton Packing', defaultRate: 0.75 },
] as const;

export const TIRUPPUR_PORTS = [
  'Tuticorin (INTUT1)',
  'Chennai Sea (INMAA1)',
  'Chennai Air (INMAA4)',
  'Coimbatore Air (INCJB4)',
  'ICD Tirupur (INTUP6)',
  'ICD Irugur (INIGU6)',
  'Cochin Sea (INCOK1)',
] as const;

// ================= ISO 2859-1 AQL GENERAL INSPECTION LEVEL II =================
export interface AqlRow {
  minLot: number;
  maxLot: number;
  code: string;
  sampleSize: number;
  ac15: number;
  re15: number;
  ac25: number;
  re25: number;
  ac40: number;
  re40: number;
}

const AQL_LEVEL_II_TABLE: AqlRow[] = [
  { minLot: 1, maxLot: 8, code: 'A', sampleSize: 2, ac15: 0, re15: 1, ac25: 0, re25: 1, ac40: 0, re40: 1 },
  { minLot: 9, maxLot: 15, code: 'B', sampleSize: 3, ac15: 0, re15: 1, ac25: 0, re25: 1, ac40: 0, re40: 1 },
  { minLot: 16, maxLot: 25, code: 'C', sampleSize: 5, ac15: 0, re15: 1, ac25: 0, re25: 1, ac40: 0, re40: 1 },
  { minLot: 26, maxLot: 50, code: 'D', sampleSize: 8, ac15: 0, re15: 1, ac25: 0, re25: 1, ac40: 1, re40: 2 },
  { minLot: 51, maxLot: 90, code: 'E', sampleSize: 13, ac15: 0, re15: 1, ac25: 1, re25: 2, ac40: 1, re40: 2 },
  { minLot: 91, maxLot: 150, code: 'F', sampleSize: 20, ac15: 1, re15: 2, ac25: 1, re25: 2, ac40: 2, re40: 3 },
  { minLot: 151, maxLot: 280, code: 'G', sampleSize: 32, ac15: 1, re15: 2, ac25: 2, re25: 3, ac40: 3, re40: 4 },
  { minLot: 281, maxLot: 500, code: 'H', sampleSize: 50, ac15: 2, re15: 3, ac25: 3, re25: 4, ac40: 5, re40: 6 },
  { minLot: 501, maxLot: 1200, code: 'J', sampleSize: 80, ac15: 3, re15: 4, ac25: 5, re25: 6, ac40: 7, re40: 8 },
  { minLot: 1201, maxLot: 3200, code: 'K', sampleSize: 125, ac15: 5, re15: 6, ac25: 7, re25: 8, ac40: 10, re40: 11 },
  { minLot: 3201, maxLot: 10000, code: 'L', sampleSize: 200, ac15: 7, re15: 8, ac25: 10, re25: 11, ac40: 14, re40: 15 },
  { minLot: 10001, maxLot: 35000, code: 'M', sampleSize: 315, ac15: 10, re15: 11, ac25: 14, re25: 15, ac40: 21, re40: 22 },
  { minLot: 35001, maxLot: 150000, code: 'N', sampleSize: 500, ac15: 14, re15: 15, ac25: 21, re25: 22, ac40: 21, re40: 22 },
  { minLot: 150001, maxLot: 500000, code: 'P', sampleSize: 800, ac15: 21, re15: 22, ac25: 21, re25: 22, ac40: 21, re40: 22 },
  { minLot: 500001, maxLot: Number.MAX_SAFE_INTEGER, code: 'Q', sampleSize: 1250, ac15: 21, re15: 22, ac25: 21, re25: 22, ac40: 21, re40: 22 },
];

export function evaluateAqlInspection(params: {
  lotSize: number;
  majorAql: '1.5' | '2.5' | '4.0';
  majorFound: number;
  minorFound: number;
}) {
  const lot = Math.max(1, Math.floor(Number(params.lotSize || 0)));
  const row = AQL_LEVEL_II_TABLE.find((r) => lot >= r.minLot && lot <= r.maxLot) ?? AQL_LEVEL_II_TABLE[0];
  const majorAc = params.majorAql === '1.5' ? row.ac15 : params.majorAql === '4.0' ? row.ac40 : row.ac25;
  const majorRe = params.majorAql === '1.5' ? row.re15 : params.majorAql === '4.0' ? row.re40 : row.re25;
  const minorAc = row.ac40;
  const minorRe = row.re40;
  const passed = Number(params.majorFound || 0) <= majorAc && Number(params.minorFound || 0) <= minorAc;
  return {
    code: row.code,
    sampleSize: Math.min(row.sampleSize, lot),
    majorAc,
    majorRe,
    minorAc,
    minorRe,
    verdict: passed ? ('Pass' as const) : ('Fail' as const),
  };
}

/**
 * ASTM D5430 4-Point Fabric Roll Inspection standard used by Tiruppur mills & buyers.
 * Standard passing limit: <= 40 points per 100 sq. yards.
 */
export function evaluateFourPointRoll(params: {
  defectPoints: number;
  rollLengthYds: number;
  rollWidthInch: number;
  maxAllowed?: number;
}) {
  const pts = Math.max(0, Number(params.defectPoints || 0));
  const len = Math.max(0, Number(params.rollLengthYds || 0));
  const wid = Math.max(0, Number(params.rollWidthInch || 0));
  const maxAllowed = Number(params.maxAllowed ?? 40);
  const pointsPer100SqYd = len > 0 && wid > 0 ? Number(((pts * 3600) / (len * wid)).toFixed(2)) : 0;
  return {
    pointsPer100SqYd,
    verdict: pointsPer100SqYd <= maxAllowed ? ('Pass' as const) : ('Fail' as const),
  };
}

/**
 * GST Section 143 statutory return deadline ageing for job-work inputs (1 year / 365 days).
 */
export function evaluateSection143Ageing(challanDate: string, balanceWeightKg: number) {
  if (!challanDate || balanceWeightKg <= 0.01) {
    return { daysElapsed: 0, daysRemaining: 365, band: 'Closed' as const };
  }
  const dt = new Date(challanDate);
  if (Number.isNaN(dt.getTime())) {
    return { daysElapsed: 0, daysRemaining: 365, band: 'Safe' as const };
  }
  const now = new Date();
  const daysElapsed = Math.max(0, Math.floor((now.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24)));
  const daysRemaining = 365 - daysElapsed;
  const band =
    daysElapsed > 330 ? ('Critical' as const) : daysElapsed > 270 ? ('Warning' as const) : ('Safe' as const);
  return { daysElapsed, daysRemaining, band };
}

// ================= INDUSTRIAL ENGINEERING (SMV / SAM & LINE BALANCING) =================
export const TIRUPPUR_SMV_PRESETS = [
  { garmentType: 'Basic Crew Neck T-Shirt', smvMinutes: 6.5, defaultOperators: 16, defaultEff: 70 },
  { garmentType: 'V-Neck / Graphic Tee', smvMinutes: 8.0, defaultOperators: 18, defaultEff: 65 },
  { garmentType: 'Polo Shirt (2-Button Placket)', smvMinutes: 14.5, defaultOperators: 26, defaultEff: 60 },
  { garmentType: 'Raglan Sweatshirt', smvMinutes: 13.0, defaultOperators: 22, defaultEff: 62 },
  { garmentType: 'Zip Hoodie (Fleece)', smvMinutes: 24.0, defaultOperators: 32, defaultEff: 55 },
  { garmentType: 'Kids Knit Set (Top + Bottom)', smvMinutes: 16.0, defaultOperators: 24, defaultEff: 60 },
  { garmentType: 'Joggers / Track Pant', smvMinutes: 15.5, defaultOperators: 24, defaultEff: 62 },
  { garmentType: 'Leggings / Lycra Bottom', smvMinutes: 7.5, defaultOperators: 16, defaultEff: 68 },
  { garmentType: 'Tank Top / Vest', smvMinutes: 5.5, defaultOperators: 14, defaultEff: 72 },
] as const;

export function computeIeLineBalance(input: {
  smvMinutes: number;
  operatorCount: number;
  shiftHours: number;
  targetEfficiencyPct: number;
  orderQty: number;
  hourlyWageInr: number;
}) {
  const smv = Math.max(0.5, Number(input.smvMinutes || 0));
  const ops = Math.max(1, Math.floor(Number(input.operatorCount || 1)));
  const shiftHrs = Math.max(1, Number(input.shiftHours || 8));
  const effPct = Math.min(100, Math.max(1, Number(input.targetEfficiencyPct || 65)));
  const qty = Math.max(0, Math.floor(Number(input.orderQty || 0)));
  const wageHr = Math.max(0, Number(input.hourlyWageInr || 85));

  const effRatio = effPct / 100;
  const targetPerHour = Math.max(1, Math.round((ops * 60 * effRatio) / smv));
  const targetPerDay = Math.round(targetPerHour * shiftHrs);
  const taktTimeMin = Number(((shiftHrs * 60) / Math.max(1, targetPerDay)).toFixed(2));
  const requiredLineDays = qty > 0 && targetPerDay > 0 ? Number((qty / targetPerDay).toFixed(2)) : 0;
  const dailyLineCostInr = ops * shiftHrs * wageHr;
  const cmtCostPerPcInr = targetPerDay > 0 ? Number((dailyLineCostInr / targetPerDay).toFixed(2)) : 0;
  const totalManMinutes = Number((qty * smv).toFixed(0));

  return {
    targetPerHour,
    targetPerDay,
    taktTimeMin,
    requiredLineDays,
    cmtCostPerPcInr,
    totalManMinutes,
  };
}

// ================= ESG, CARBON / WATER FOOTPRINT & DIGITAL PRODUCT PASSPORT (DPP) =================
export const ESG_FIBER_BENCHMARKS: Record<string, { co2PerKg: number; waterLitersPerKg: number; note: string }> = {
  'Organic Cotton': { co2PerKg: 5.9, waterLitersPerKg: 1450, note: 'Lower pesticide/fertilizer impact' },
  'Conventional Cotton': { co2PerKg: 8.5, waterLitersPerKg: 2400, note: 'Standard Tiruppur knit cotton benchmark' },
  'Recycled Cotton': { co2PerKg: 4.1, waterLitersPerKg: 620, note: 'GRS pre/post-consumer reclaimed cotton' },
  'BCI Cotton': { co2PerKg: 7.4, waterLitersPerKg: 1950, note: 'Better Cotton Initiative verified lint' },
  'CVC Blend (60/40)': { co2PerKg: 7.2, waterLitersPerKg: 1550, note: 'Cotton-poly knit blend' },
  'Recycled Polyester (rPET)': { co2PerKg: 5.2, waterLitersPerKg: 210, note: 'GRS bottle-to-yarn knit' },
  'Polyester': { co2PerKg: 9.5, waterLitersPerKg: 350, note: 'Virgin filament / spun polyester' },
  'Viscose / Modal': { co2PerKg: 6.8, waterLitersPerKg: 1200, note: 'Cellulosic knit fiber' },
};

export const COMPLIANCE_STANDARDS = [
  'GOTS (Organic Textile)',
  'OCS (Organic Content)',
  'GRS (Global Recycled)',
  'OEKO-TEX Standard 100',
  'BCI (Better Cotton)',
  'SEDEX / SMETA 4-Pillar',
  'WRAP',
  'BSCI (amfori)',
  'SA8000',
  'ZDHC / ZLD Dyeing Consent',
  'ISO 9001:2015',
  'HIGG FEM / FSLM',
] as const;

export function computeEsgFootprint(input: {
  fiberType: string;
  garmentWeightKg: number;
  zldDyeing: boolean;
  solarPowered: boolean;
  recycledPackaging: boolean;
}) {
  const bench = ESG_FIBER_BENCHMARKS[input.fiberType] ?? ESG_FIBER_BENCHMARKS['Conventional Cotton'];
  const wt = Math.max(0.01, Number(input.garmentWeightKg || 0.22));
  // Factor ~1.22x gross fabric weight for knitting/dyeing/cutting process losses
  const effectiveFiberKg = wt * 1.22;

  let co2 = effectiveFiberKg * bench.co2PerKg;
  let water = effectiveFiberKg * bench.waterLitersPerKg;

  if (input.zldDyeing) water *= 0.45; // Zero Liquid Discharge reclaims ~55% wet-process water
  if (input.solarPowered) co2 *= 0.80; // Rooftop solar/wind offsets ~20% plant energy CO2e
  if (input.recycledPackaging) co2 = Math.max(0.1, co2 - 0.08);

  return {
    co2KgPerPc: Number(co2.toFixed(2)),
    waterLitersPerPc: Math.round(water),
    benchmarkNote: bench.note,
  };
}

export function evaluateCertExpiry(validUntil: string): {
  daysRemaining: number | null;
  expiryBand: 'Active' | 'Expiring Soon' | 'Expired' | 'No Expiry';
} {
  if (!validUntil) return { daysRemaining: null, expiryBand: 'No Expiry' };
  const dt = new Date(validUntil);
  if (Number.isNaN(dt.getTime())) return { daysRemaining: null, expiryBand: 'No Expiry' };
  const now = new Date();
  const daysRemaining = Math.ceil((dt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  const expiryBand =
    daysRemaining < 0 ? ('Expired' as const) : daysRemaining <= 60 ? ('Expiring Soon' as const) : ('Active' as const);
  return { daysRemaining, expiryBand };
}

