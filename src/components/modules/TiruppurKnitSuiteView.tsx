import React, { useEffect, useMemo, useState } from 'react';
import {
  FileDown,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Clock,
  Wallet,
  ShieldCheck,
  Ship,
  Gauge,
  Leaf,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatNumber } from '../../lib/erp-constants.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
import {
  COMPLIANCE_STANDARDS,
  computeEsgFootprint,
  computeIeLineBalance,
  computeKnitProgramme,
  ESG_FIBER_BENCHMARKS,
  evaluateAqlInspection,
  evaluateFourPointRoll,
  TIRUPPUR_KNIT_FABRIC_PRESETS,
  TIRUPPUR_PIECE_RATE_PRESETS,
  TIRUPPUR_PORTS,
  TIRUPPUR_SMV_PRESETS,
  TIRUPPUR_YARN_COUNTS,
} from '../../lib/tiruppur-calculations.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  FormField,
  inputClass,
  PageHeader,
  selectClass,
  textareaClass,
} from '../ui/Primitives.tsx';

type SuiteTab = 'programme' | 'sec143' | 'piecerate' | 'qc' | 'ie' | 'esg' | 'export';

interface OrderOption {
  id: number;
  orderNo: string;
  buyerName?: string;
  buyerPoNumber?: string;
  styleNumber: string;
  orderQty: number;
  gsm?: number;
}

interface KnitProgrammeRow {
  id: number;
  programmeNo: string;
  orderId: number | null;
  orderNo?: string;
  buyerName: string;
  styleNumber: string;
  fabricType: string;
  yarnCount: string;
  gsm: number;
  diaInch: number;
  orderQty: number;
  excessPct: number;
  consumptionPerPcKg: number;
  knittingLossPct: number;
  dyeingLossPct: number;
  compactingLossPct: number;
  cuttingLossPct: number;
  bagWeightKg: number;
  netGarmentKg: number;
  cuttingFabricKg: number;
  dyedFabricKg: number;
  greyFabricKg: number;
  totalYarnKg: number;
  bagsRequired: number;
  actualIssuedKg: number;
  actualCutPcs: number;
  actualEndBitsKg: number;
  remarks: string;
}

interface Sec143Row {
  id: number;
  challanNo: string;
  challanDate: string;
  processName: string;
  supplierName: string;
  orderNo: string;
  styleNumber: string;
  outwardWeightKg: number;
  returnWeightKg: number;
  balanceWeightKg: number;
  actualLossPct: number;
  expectedLossPct: number;
  excessLossFlag: boolean;
  status: string;
  daysElapsed: number;
  daysRemaining: number;
  band: 'Closed' | 'Safe' | 'Warning' | 'Critical';
}

interface PieceRateRow {
  id: number;
  workDate: string;
  orderId: number | null;
  orderNo?: string;
  styleNumber?: string;
  workerOrContractor: string;
  department: string;
  operationName: string;
  qtyDone: number;
  ratePerPc: number;
  amountInr: number;
  paymentStatus: string;
  remarks: string;
}

interface QcLogRow {
  id: number;
  logType: string;
  logDate: string;
  orderId: number | null;
  orderNo?: string;
  styleNumber?: string;
  supplierOrLine: string;
  referenceNo: string;
  lotSize: number;
  sampleSize: number;
  aqlLevel: string;
  majorFound: number;
  minorFound: number;
  defectPoints: number;
  rollLengthYds: number;
  rollWidthInch: number;
  pointsPer100SqYd: number;
  needleTestResult: string;
  sensitivityMm: string;
  verdict: string;
  inspectorName: string;
  remarks: string;
}

interface ExportIncentiveRow {
  id: number;
  orderId: number | null;
  orderNo?: string;
  invoiceNo: string;
  shippingBillNo: string;
  shippingBillDate: string;
  buyerName: string;
  portOfLoading: string;
  hsnCode: string;
  lutNumber: string;
  ewayBillNo: string;
  fobValueInr: number;
  dbkRatePct: number;
  dbkAmountInr: number;
  rodtepRatePct: number;
  rodtepAmountInr: number;
  incentiveStatus: string;
  realizedDate: string;
  remarks: string;
}

interface IePlanRow {
  id: number;
  orderId: number | null;
  orderNo?: string;
  styleNumber: string;
  lineNumber: string;
  garmentType: string;
  smvMinutes: number;
  operatorCount: number;
  helperCount: number;
  shiftHours: number;
  targetEfficiencyPct: number;
  orderQty: number;
  hourlyWageInr: number;
  targetPerHour: number;
  targetPerDay: number;
  requiredLineDays: number;
  cmtCostPerPcInr: number;
  remarks: string;
}

interface FloorAnalyticsData {
  summary: {
    totalInspections: number;
    totalChecked: number;
    totalPassed: number;
    overallDhuPct: number;
    overallFpyPct: number;
    activeLines: number;
  };
  lines: Array<{
    lineNumber: string;
    stage: string;
    logsCount: number;
    totalTarget: number;
    totalActual: number;
    totalGood: number;
    totalRejected: number;
    totalRework: number;
    avgEfficiencyPct: number;
    dhuPct: number;
    firstPassYieldPct: number;
  }>;
}

interface DppRow {
  id: number;
  orderId: number | null;
  orderNo?: string;
  supplierName?: string;
  recordType: string;
  buyerName: string;
  styleNumber: string;
  fiberType: string;
  garmentWeightKg: number;
  zldDyeing: boolean;
  solarPowered: boolean;
  recycledPackaging: boolean;
  waterLitersPerPc: number;
  co2KgPerPc: number;
  certStandard: string;
  certNumber: string;
  issuingBody: string;
  validFrom: string;
  validUntil: string;
  scopeNotes: string;
  status: string;
  daysRemaining: number | null;
  expiryBand: 'Active' | 'Expiring Soon' | 'Expired' | 'No Expiry';
}

const today = () => new Date().toISOString().slice(0, 10);

export function TiruppurKnitSuiteView({
  canCreate,
  canEdit,
  canDelete,
  currentUserName = '',
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  currentUserName?: string;
}) {
  const [tab, setTab] = useState<SuiteTab>('programme');
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [programmes, setProgrammes] = useState<KnitProgrammeRow[]>([]);
  const [sec143, setSec143] = useState<Sec143Row[]>([]);
  const [pieceRates, setPieceRates] = useState<PieceRateRow[]>([]);
  const [qcLogs, setQcLogs] = useState<QcLogRow[]>([]);
  const [incentives, setIncentives] = useState<ExportIncentiveRow[]>([]);
  const [iePlans, setIePlans] = useState<IePlanRow[]>([]);
  const [floorAnalytics, setFloorAnalytics] = useState<FloorAnalyticsData | null>(null);
  const [dppRecords, setDppRecords] = useState<DppRow[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [secFilter, setSecFilter] = useState<'ALL' | 'OPEN' | 'Warning' | 'Critical'>('ALL');
  const [qcFilter, setQcFilter] = useState<'ALL' | 'AQL' | 'FOUR_POINT' | 'NEEDLE_DETECTOR'>('ALL');

  // Form states
  const [progForm, setProgForm] = useState({
    orderId: '',
    buyerName: '',
    styleNumber: '',
    fabricType: 'Single Jersey',
    yarnCount: '30s Combed',
    gsm: 180,
    diaInch: 30,
    orderQty: 1000,
    excessPct: 3,
    consumptionPerPcKg: 0.24,
    knittingLossPct: 2.5,
    dyeingLossPct: 7,
    compactingLossPct: 3,
    cuttingLossPct: 8,
    bagWeightKg: 60,
    actualIssuedKg: 0,
    actualCutPcs: 0,
    actualEndBitsKg: 0,
    remarks: '',
  });

  const [pieceForm, setPieceForm] = useState({
    workDate: today(),
    orderId: '',
    workerOrContractor: '',
    department: 'Sewing',
    operationName: '4-Thread Overlock (Body)',
    qtyDone: 0,
    ratePerPc: 4.0,
    paymentStatus: 'Pending',
    remarks: '',
  });

  const [qcForm, setQcForm] = useState({
    logType: 'AQL' as 'AQL' | 'FOUR_POINT' | 'NEEDLE_DETECTOR',
    logDate: today(),
    orderId: '',
    supplierOrLine: '',
    referenceNo: '',
    lotSize: 1000,
    aqlLevel: '2.5' as '1.5' | '2.5' | '4.0',
    majorFound: 0,
    minorFound: 0,
    defectPoints: 0,
    rollLengthYds: 100,
    rollWidthInch: 60,
    needleTestResult: 'Pass' as 'Pass' | 'Fail',
    sensitivityMm: '1.0 mm Fe',
    inspectorName: currentUserName,
    remarks: '',
  });

  const [incForm, setIncForm] = useState({
    orderId: '',
    invoiceNo: '',
    shippingBillNo: '',
    shippingBillDate: today(),
    buyerName: '',
    portOfLoading: 'Tuticorin (INTUT1)',
    hsnCode: '6109',
    lutNumber: '',
    ewayBillNo: '',
    fobValueInr: 0,
    dbkRatePct: 2.6,
    rodtepRatePct: 3.1,
    incentiveStatus: 'Pending',
    realizedDate: '',
    remarks: '',
  });

  const [ieForm, setIeForm] = useState({
    orderId: '',
    styleNumber: '',
    lineNumber: 'Line 01',
    garmentType: 'Basic Crew Neck T-Shirt',
    smvMinutes: 6.5,
    operatorCount: 16,
    helperCount: 4,
    shiftHours: 8,
    targetEfficiencyPct: 70,
    orderQty: 3000,
    hourlyWageInr: 85,
    remarks: '',
  });

  const [dppForm, setDppForm] = useState({
    recordType: 'DPP' as 'DPP' | 'Certificate',
    orderId: '',
    buyerName: '',
    styleNumber: '',
    fiberType: 'Organic Cotton',
    garmentWeightKg: 0.22,
    zldDyeing: true,
    solarPowered: false,
    recycledPackaging: true,
    certStandard: 'GOTS (Organic Textile)',
    certNumber: '',
    issuingBody: '',
    validFrom: today(),
    validUntil: '',
    scopeNotes: '',
  });

  async function loadAll() {
    const [oRes, pRes, sRes, prRes, qRes, iRes, ieRes, faRes, dRes] = await Promise.all([
      authFetch('/api/orders'),
      authFetch('/api/tiruppur/programmes'),
      authFetch('/api/tiruppur/sec143-ageing'),
      authFetch('/api/tiruppur/piece-rates'),
      authFetch('/api/tiruppur/qc-logs'),
      authFetch('/api/tiruppur/incentives'),
      authFetch('/api/tiruppur/ie-plans'),
      authFetch('/api/tiruppur/floor-analytics'),
      authFetch('/api/tiruppur/dpp-records'),
    ]);
    if (oRes.ok) setOrders(await oRes.json());
    if (pRes.ok) setProgrammes(await pRes.json());
    if (sRes.ok) setSec143(await sRes.json());
    if (prRes.ok) setPieceRates(await prRes.json());
    if (qRes.ok) setQcLogs(await qRes.json());
    if (iRes.ok) setIncentives(await iRes.json());
    if (ieRes.ok) setIePlans(await ieRes.json());
    if (faRes.ok) setFloorAnalytics(await faRes.json());
    if (dRes.ok) setDppRecords(await dRes.json());
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const liveProg = useMemo(() => computeKnitProgramme(progForm), [progForm]);
  const liveAql = useMemo(
    () =>
      evaluateAqlInspection({
        lotSize: qcForm.lotSize,
        majorAql: qcForm.aqlLevel,
        majorFound: qcForm.majorFound,
        minorFound: qcForm.minorFound,
      }),
    [qcForm.lotSize, qcForm.aqlLevel, qcForm.majorFound, qcForm.minorFound],
  );
  const live4p = useMemo(
    () =>
      evaluateFourPointRoll({
        defectPoints: qcForm.defectPoints,
        rollLengthYds: qcForm.rollLengthYds,
        rollWidthInch: qcForm.rollWidthInch,
      }),
    [qcForm.defectPoints, qcForm.rollLengthYds, qcForm.rollWidthInch],
  );
  const liveIe = useMemo(() => computeIeLineBalance(ieForm), [ieForm]);
  const liveEsg = useMemo(
    () =>
      computeEsgFootprint({
        fiberType: dppForm.fiberType,
        garmentWeightKg: dppForm.garmentWeightKg,
        zldDyeing: dppForm.zldDyeing,
        solarPowered: dppForm.solarPowered,
        recycledPackaging: dppForm.recycledPackaging,
      }),
    [dppForm.fiberType, dppForm.garmentWeightKg, dppForm.zldDyeing, dppForm.solarPowered, dppForm.recycledPackaging],
  );

  function flash(msg: string) {
    setError('');
    setNotice(msg);
  }

  async function saveProgramme(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch('/api/tiruppur/programmes', {
      method: 'POST',
      body: JSON.stringify(progForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return void setError(json.error || 'Failed to save knit programme.');
    flash(`Saved programme ${json.programmeNo} (${liveProg.totalYarnKg} kg yarn / ${liveProg.bagsRequired} bags).`);
    await loadAll();
  }

  async function savePieceRate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!pieceForm.workerOrContractor.trim()) return void setError('Enter worker or contractor name.');
    const res = await authFetch('/api/tiruppur/piece-rates', {
      method: 'POST',
      body: JSON.stringify(pieceForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return void setError(json.error || 'Failed to save piece-rate entry.');
    flash(`Piece-rate wage saved (${formatCurrency(json.amountInr, 'INR')}).`);
    setPieceForm((prev) => ({ ...prev, qtyDone: 0, remarks: '' }));
    await loadAll();
  }

  async function updatePieceStatus(id: number, paymentStatus: string) {
    const res = await authFetch(`/api/tiruppur/piece-rates/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ paymentStatus }),
    });
    if (res.ok) await loadAll();
  }

  async function saveQcLog(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch('/api/tiruppur/qc-logs', {
      method: 'POST',
      body: JSON.stringify(qcForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return void setError(json.error || 'Failed to save QC compliance log.');
    flash(`${json.logType} log saved — Verdict: ${json.verdict}.`);
    await loadAll();
  }

  async function saveIncentive(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch('/api/tiruppur/incentives', {
      method: 'POST',
      body: JSON.stringify(incForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return void setError(json.error || 'Failed to save export incentive record.');
    flash(`Saved DBK/RoDTEP record for ${json.invoiceNo || json.shippingBillNo || 'shipment'}.`);
    setIncForm((prev) => ({ ...prev, invoiceNo: '', shippingBillNo: '', ewayBillNo: '', fobValueInr: 0, remarks: '' }));
    await loadAll();
  }

  async function updateIncentiveStatus(id: number, incentiveStatus: string) {
    const res = await authFetch(`/api/tiruppur/incentives/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        incentiveStatus,
        realizedDate: incentiveStatus === 'Realized' ? today() : undefined,
      }),
    });
    if (res.ok) await loadAll();
  }

  async function saveIePlan(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch('/api/tiruppur/ie-plans', {
      method: 'POST',
      body: JSON.stringify(ieForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return void setError(json.error || 'Failed to save IE / SMV line plan.');
    flash(`Saved line plan for ${json.lineNumber} (${json.targetPerDay} pcs/day).`);
    setIeForm((prev) => ({ ...prev, remarks: '' }));
    await loadAll();
  }

  async function saveDppRecord(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch('/api/tiruppur/dpp-records', {
      method: 'POST',
      body: JSON.stringify(dppForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return void setError(json.error || 'Failed to save DPP / ESG compliance record.');
    flash(`Saved ${json.recordType} record (${json.certStandard || json.fiberType}).`);
    setDppForm((prev) => ({ ...prev, certNumber: '', scopeNotes: '' }));
    await loadAll();
  }

  async function deleteRecord(endpoint: string) {
    const res = await authFetch(endpoint, { method: 'DELETE' });
    if (res.ok) await loadAll();
  }

  const secOpen = sec143.filter((r) => r.balanceWeightKg > 0.01);
  const secWarning = sec143.filter((r) => r.band === 'Warning').length;
  const secCritical = sec143.filter((r) => r.band === 'Critical').length;
  const secPendingKg = secOpen.reduce((s, r) => s + r.balanceWeightKg, 0);
  const visibleSec = sec143.filter((r) => {
    if (secFilter === 'OPEN') return r.balanceWeightKg > 0.01;
    if (secFilter === 'Warning') return r.band === 'Warning';
    if (secFilter === 'Critical') return r.band === 'Critical';
    return true;
  });

  const totalDbk = incentives.reduce((s, r) => s + Number(r.dbkAmountInr || 0), 0);
  const totalRodtep = incentives.reduce((s, r) => s + Number(r.rodtepAmountInr || 0), 0);
  const realizedIncentive = incentives
    .filter((r) => r.incentiveStatus === 'Realized')
    .reduce((s, r) => s + Number(r.dbkAmountInr || 0) + Number(r.rodtepAmountInr || 0), 0);

  const piecePending = pieceRates
    .filter((r) => r.paymentStatus !== 'Paid')
    .reduce((s, r) => s + Number(r.amountInr || 0), 0);
  const piecePaid = pieceRates
    .filter((r) => r.paymentStatus === 'Paid')
    .reduce((s, r) => s + Number(r.amountInr || 0), 0);

  const expiringCerts = dppRecords.filter((r) => r.expiryBand === 'Expired' || r.expiryBand === 'Expiring Soon').length;

  const tabs: Array<{ key: SuiteTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { key: 'programme', label: 'Yarn-to-Fabric BOM', icon: Layers },
    { key: 'sec143', label: `Sec 143 Ageing (${secCritical > 0 ? `${secCritical}!` : secOpen.length})`, icon: Clock },
    { key: 'piecerate', label: 'Piece-Rate Wages', icon: Wallet },
    { key: 'qc', label: 'AQL / 4-Point / Needle', icon: ShieldCheck },
    { key: 'ie', label: 'SMV & Line Load', icon: Gauge },
    { key: 'esg', label: `ESG & DPP${expiringCerts > 0 ? ` (${expiringCerts}!)` : ''}`, icon: Leaf },
    { key: 'export', label: 'DBK / RoDTEP / LUT', icon: Ship },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tiruppur Knitwear ERP Suite"
        subtitle="Specialized knitwear exporter toolkit: Yarn-to-Fabric BOM, GST Sec 143 Ageing, Piece-Rate Wages, AQL / 4-Point / Needle QC, IE / SMV Line Balancing & live DHU %, EU Digital Product Passport (ESG / CO2 / ZLD), and DBK / RoDTEP / LUT."
      />

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs px-4 py-2.5 rounded-lg flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="underline cursor-pointer">Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-4 py-2.5 rounded-lg flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                tab === t.key
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: YARN-TO-FABRIC PROGRAMME & CUTTING RECONCILIATION ================= */}
      {tab === 'programme' && (
        <div className="space-y-5">
          <form onSubmit={saveProgramme} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#0F223D]">
                  Yarn → Knitting → Dyeing → Compacting → Cutting Programme
                </h2>
                <p className="text-xs text-slate-500">
                  Converts garment quantity into exact grey yarn kg and 60 kg yarn bags, factoring Tiruppur stage-wise process losses.
                </p>
              </div>
              {canCreate && (
                <button type="submit" className={btnTeal}>
                  <Plus className="w-3.5 h-3.5" /> Save Programme
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Link Order (optional)">
                <select
                  className={selectClass}
                  value={progForm.orderId}
                  onChange={(e) => {
                    const ord = orders.find((o) => String(o.id) === e.target.value);
                    setProgForm((prev) => ({
                      ...prev,
                      orderId: e.target.value,
                      buyerName: ord?.buyerName || prev.buyerName,
                      styleNumber: ord?.styleNumber || prev.styleNumber,
                      orderQty: ord?.orderQty || prev.orderQty,
                      gsm: ord?.gsm || prev.gsm,
                    }));
                  }}
                >
                  <option value="">Standalone programme...</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNo} · {o.styleNumber} ({formatNumber(o.orderQty)} pcs)
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Buyer Name">
                <input className={inputClass} value={progForm.buyerName} onChange={(e) => setProgForm({ ...progForm, buyerName: e.target.value })} />
              </FormField>
              <FormField label="Style Number">
                <input className={inputClass} value={progForm.styleNumber} onChange={(e) => setProgForm({ ...progForm, styleNumber: e.target.value })} />
              </FormField>
              <FormField label="Knit Structure">
                <select className={selectClass} value={progForm.fabricType} onChange={(e) => setProgForm({ ...progForm, fabricType: e.target.value })}>
                  {TIRUPPUR_KNIT_FABRIC_PRESETS.map((f) => <option key={f}>{f}</option>)}
                </select>
              </FormField>
              <FormField label="Yarn Count">
                <select className={selectClass} value={progForm.yarnCount} onChange={(e) => setProgForm({ ...progForm, yarnCount: e.target.value })}>
                  {TIRUPPUR_YARN_COUNTS.map((y) => <option key={y}>{y}</option>)}
                </select>
              </FormField>
              <FormField label="GSM">
                <input type="number" className={inputClass} value={progForm.gsm} onChange={(e) => setProgForm({ ...progForm, gsm: Number(e.target.value) })} />
              </FormField>
              <FormField label="Machine Dia (inch)">
                <input type="number" step="0.5" className={inputClass} value={progForm.diaInch} onChange={(e) => setProgForm({ ...progForm, diaInch: Number(e.target.value) })} />
              </FormField>
              <FormField label="Order Qty (pcs)">
                <input type="number" className={inputClass} value={progForm.orderQty} onChange={(e) => setProgForm({ ...progForm, orderQty: Number(e.target.value) })} />
              </FormField>
              <FormField label="Excess Cut %">
                <input type="number" step="0.5" className={inputClass} value={progForm.excessPct} onChange={(e) => setProgForm({ ...progForm, excessPct: Number(e.target.value) })} />
              </FormField>
              <FormField label="Net Cons. (kg/pc)">
                <input type="number" step="0.005" className={inputClass} value={progForm.consumptionPerPcKg} onChange={(e) => setProgForm({ ...progForm, consumptionPerPcKg: Number(e.target.value) })} />
              </FormField>
              <FormField label="Knitting Loss %">
                <input type="number" step="0.5" className={inputClass} value={progForm.knittingLossPct} onChange={(e) => setProgForm({ ...progForm, knittingLossPct: Number(e.target.value) })} />
              </FormField>
              <FormField label="Dyeing Loss %">
                <input type="number" step="0.5" className={inputClass} value={progForm.dyeingLossPct} onChange={(e) => setProgForm({ ...progForm, dyeingLossPct: Number(e.target.value) })} />
              </FormField>
              <FormField label="Compacting Loss %">
                <input type="number" step="0.5" className={inputClass} value={progForm.compactingLossPct} onChange={(e) => setProgForm({ ...progForm, compactingLossPct: Number(e.target.value) })} />
              </FormField>
              <FormField label="Cutting Wastage %">
                <input type="number" step="0.5" className={inputClass} value={progForm.cuttingLossPct} onChange={(e) => setProgForm({ ...progForm, cuttingLossPct: Number(e.target.value) })} />
              </FormField>
              <FormField label="Bag Weight (kg)">
                <input type="number" className={inputClass} value={progForm.bagWeightKg} onChange={(e) => setProgForm({ ...progForm, bagWeightKg: Number(e.target.value) })} />
              </FormField>
              <FormField label="Actual Issued (kg)">
                <input type="number" step="0.1" className={inputClass} value={progForm.actualIssuedKg} onChange={(e) => setProgForm({ ...progForm, actualIssuedKg: Number(e.target.value) })} />
              </FormField>
              <FormField label="Actual Cut Pcs">
                <input type="number" className={inputClass} value={progForm.actualCutPcs} onChange={(e) => setProgForm({ ...progForm, actualCutPcs: Number(e.target.value) })} />
              </FormField>
              <FormField label="End-Bits / Remnants (kg)">
                <input type="number" step="0.1" className={inputClass} value={progForm.actualEndBitsKg} onChange={(e) => setProgForm({ ...progForm, actualEndBitsKg: Number(e.target.value) })} />
              </FormField>
              <div className="sm:col-span-2">
                <FormField label="Notes / Mill Shade Remarks">
                  <input className={inputClass} value={progForm.remarks} onChange={(e) => setProgForm({ ...progForm, remarks: e.target.value })} placeholder="Loop length, bio-wash / enzyme instructions..." />
                </FormField>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2">
              {[
                ['Planned Pcs', `${formatNumber(liveProg.plannedPcs)} pcs`, 'text-slate-800'],
                ['Net Garment Wt', `${formatNumber(liveProg.netGarmentKg, 1)} kg`, 'text-slate-800'],
                ['Cutting Fabric', `${formatNumber(liveProg.cuttingFabricKg, 1)} kg`, 'text-slate-800'],
                ['Dyed / Compacted', `${formatNumber(liveProg.dyedFabricKg, 1)} kg`, 'text-slate-800'],
                ['Grey Fabric', `${formatNumber(liveProg.greyFabricKg, 1)} kg`, 'text-[#0F223D]'],
                ['Total Yarn / Bags', `${formatNumber(liveProg.totalYarnKg, 1)} kg · ${liveProg.bagsRequired} bags`, 'text-[#0F766E]'],
              ].map(([lbl, val, cls]) => (
                <div key={lbl} className="bg-slate-50 border border-slate-200 rounded-md p-2.5">
                  <div className="text-[10px] font-medium text-slate-500 uppercase">{lbl}</div>
                  <div className={`text-xs font-mono font-bold mt-0.5 ${cls}`}>{val}</div>
                </div>
              ))}
            </div>
            {(progForm.actualIssuedKg > 0 || progForm.actualCutPcs > 0) && (
              <div className="text-xs bg-teal-50/70 border border-teal-200 rounded-md px-3 py-2 flex flex-wrap gap-x-5 gap-y-1 text-teal-900">
                <span><strong>Overall Loss:</strong> {liveProg.overallLossPct}%</span>
                <span><strong>Actual Cons.:</strong> {liveProg.actualConsumedPerPcKg} kg/pc</span>
                <span><strong>End-Bits:</strong> {liveProg.endBitPct}%</span>
                <span>
                  <strong>Cutting Variance:</strong>{' '}
                  <span className={liveProg.varianceKg > 0 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                    {liveProg.varianceKg > 0 ? `+${liveProg.varianceKg} kg excess` : `${liveProg.varianceKg} kg saved`}
                  </span>
                </span>
              </div>
            )}
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F223D]">Saved Knit Programmes ({programmes.length})</span>
              {programmes.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportToCsv('tiruppur_knit_programmes', programmes as unknown as Array<Record<string, unknown>>)}
                  className={btnSecondary}
                >
                  <FileDown className="w-3.5 h-3.5" /> CSV
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Prog #</th>
                    <th className="px-3 py-2 text-left">Buyer / Style</th>
                    <th className="px-3 py-2 text-left">Fabric / Count</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Grey (kg)</th>
                    <th className="px-3 py-2 text-right">Yarn (kg)</th>
                    <th className="px-3 py-2 text-right">Bags</th>
                    <th className="px-3 py-2 text-right">Cut Recon</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {programmes.length === 0 ? (
                    <tr><td colSpan={9} className="px-4 py-6 text-center text-slate-400">No knit programmes saved yet. Use the calculator above to save your first Yarn-to-Fabric BOM.</td></tr>
                  ) : programmes.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-mono font-semibold text-[#0F223D]">{p.programmeNo}</td>
                      <td className="px-3 py-2">{[p.buyerName, p.styleNumber].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="px-3 py-2">{p.fabricType} · {p.yarnCount} · {p.gsm} GSM</td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(p.orderQty)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(p.greyFabricKg, 1)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-[#0F766E]">{formatNumber(p.totalYarnKg, 1)}</td>
                      <td className="px-3 py-2 text-right font-mono">{p.bagsRequired}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {p.actualCutPcs > 0 ? `${p.actualCutPcs} pcs / ${p.actualIssuedKg} kg` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {canDelete && (
                          <button type="button" onClick={() => void deleteRecord(`/api/tiruppur/programmes/${p.id}`)} className="text-rose-600 hover:text-rose-800 cursor-pointer" title="Delete">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: GST SECTION 143 JOB-WORK AGEING (LIVE READ-ONLY) ================= */}
      {tab === 'sec143' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ['Open Challans', String(secOpen.length), 'text-[#0F223D]'],
              ['Balance Outside (kg)', `${formatNumber(secPendingKg, 1)} kg`, 'text-[#0F766E]'],
              ['Warning (271–330 days)', String(secWarning), 'text-amber-700'],
              ['Critical (> 330 days)', String(secCritical), 'text-rose-700'],
            ].map(([lbl, val, cls]) => (
              <div key={lbl} className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] text-slate-500">{lbl}</div>
                <div className={`text-lg font-mono font-bold mt-0.5 ${cls}`}>{val}</div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(['ALL', 'OPEN', 'Warning', 'Critical'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSecFilter(f)}
                    className={`px-2.5 py-1 rounded border font-medium cursor-pointer ${
                      secFilter === f ? 'bg-[#0F223D] text-white border-[#0F223D]' : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {f === 'ALL' ? `All (${sec143.length})` : f === 'OPEN' ? `Open (${secOpen.length})` : f}
                  </button>
                ))}
              </div>
              {visibleSec.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportToCsv('gst_sec143_jobwork_ageing', visibleSec as unknown as Array<Record<string, unknown>>)}
                  className={btnSecondary}
                >
                  <FileDown className="w-3.5 h-3.5" /> CSV
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Challan</th>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Processor / Unit</th>
                    <th className="px-3 py-2 text-left">Process / Order</th>
                    <th className="px-3 py-2 text-right">Out (kg)</th>
                    <th className="px-3 py-2 text-right">Ret (kg)</th>
                    <th className="px-3 py-2 text-right">Bal (kg)</th>
                    <th className="px-3 py-2 text-right">Loss %</th>
                    <th className="px-3 py-2 text-right">Days Elapsed</th>
                    <th className="px-3 py-2 text-left">Sec 143 Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleSec.length === 0 ? (
                    <tr><td colSpan={10} className="px-4 py-6 text-center text-slate-400">No job-work challans match this filter.</td></tr>
                  ) : visibleSec.map((r) => (
                    <tr key={r.id} className={r.band === 'Critical' ? 'bg-rose-50/50' : r.band === 'Warning' ? 'bg-amber-50/40' : ''}>
                      <td className="px-3 py-2 font-mono font-semibold text-[#0F223D]">{r.challanNo}</td>
                      <td className="px-3 py-2 font-mono">{r.challanDate}</td>
                      <td className="px-3 py-2">{r.supplierName}</td>
                      <td className="px-3 py-2">{r.processName} · {r.orderNo}</td>
                      <td className="px-3 py-2 text-right font-mono">{r.outwardWeightKg.toFixed(1)}</td>
                      <td className="px-3 py-2 text-right font-mono">{r.returnWeightKg.toFixed(1)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{r.balanceWeightKg.toFixed(1)}</td>
                      <td className={`px-3 py-2 text-right font-mono ${r.excessLossFlag ? 'text-rose-700 font-bold' : ''}`}>
                        {r.actualLossPct}% / {r.expectedLossPct}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{r.band === 'Closed' ? '—' : `${r.daysElapsed}d`}</td>
                      <td className="px-3 py-2">
                        {r.band === 'Critical' ? (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-semibold"><AlertTriangle className="w-3 h-3" /> {r.daysRemaining < 0 ? `Overdue ${Math.abs(r.daysRemaining)}d` : `${r.daysRemaining}d left`}</span>
                        ) : r.band === 'Warning' ? (
                          <span className="text-amber-700 font-semibold">{r.daysRemaining}d left</span>
                        ) : r.band === 'Closed' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="w-3 h-3" /> Returned</span>
                        ) : (
                          <span className="text-slate-600">{r.daysRemaining}d left</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: PIECE-RATE WAGES ================= */}
      {tab === 'piecerate' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Total Output Logged</div>
              <div className="text-lg font-mono font-bold text-[#0F223D] mt-0.5">{formatNumber(pieceRates.reduce((s, r) => s + r.qtyDone, 0))} pcs</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Pending / Approved Payable</div>
              <div className="text-lg font-mono font-bold text-amber-700 mt-0.5">{formatCurrency(piecePending, 'INR')}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Paid Out</div>
              <div className="text-lg font-mono font-bold text-emerald-700 mt-0.5">{formatCurrency(piecePaid, 'INR')}</div>
            </div>
          </div>

          <form onSubmit={savePieceRate} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#0F223D]">Record Piece-Rate Output (Operators / Contractors)</h2>
              {canCreate && (
                <button type="submit" className={btnTeal}><Plus className="w-3.5 h-3.5" /> Add Wage Entry</button>
              )}
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Date">
                <input type="date" className={inputClass} value={pieceForm.workDate} onChange={(e) => setPieceForm({ ...pieceForm, workDate: e.target.value })} />
              </FormField>
              <FormField label="Worker / Contractor" required>
                <input className={inputClass} placeholder="e.g. Karthik Line A / Contractor" value={pieceForm.workerOrContractor} onChange={(e) => setPieceForm({ ...pieceForm, workerOrContractor: e.target.value })} />
              </FormField>
              <FormField label="Operation Preset">
                <select
                  className={selectClass}
                  value={pieceForm.operationName}
                  onChange={(e) => {
                    const preset = TIRUPPUR_PIECE_RATE_PRESETS.find((p) => p.operationName === e.target.value);
                    setPieceForm({
                      ...pieceForm,
                      operationName: e.target.value,
                      department: preset?.department || pieceForm.department,
                      ratePerPc: preset?.defaultRate ?? pieceForm.ratePerPc,
                    });
                  }}
                >
                  {TIRUPPUR_PIECE_RATE_PRESETS.map((p) => (
                    <option key={p.operationName} value={p.operationName}>{p.department}: {p.operationName} (₹{p.defaultRate})</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Linked Order (optional)">
                <select className={selectClass} value={pieceForm.orderId} onChange={(e) => setPieceForm({ ...pieceForm, orderId: e.target.value })}>
                  <option value="">General</option>
                  {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
                </select>
              </FormField>
              <FormField label="Output Qty (pcs)">
                <input type="number" min="0" className={inputClass} value={pieceForm.qtyDone} onChange={(e) => setPieceForm({ ...pieceForm, qtyDone: Number(e.target.value) })} />
              </FormField>
              <FormField label="Rate / pc (₹)">
                <input type="number" step="0.05" min="0" className={inputClass} value={pieceForm.ratePerPc} onChange={(e) => setPieceForm({ ...pieceForm, ratePerPc: Number(e.target.value) })} />
              </FormField>
              <FormField label="Amount Payable">
                <div className="h-9 px-3 flex items-center bg-slate-50 border border-slate-200 rounded-md font-mono font-bold text-[#0F766E] text-xs">
                  {formatCurrency(pieceForm.qtyDone * pieceForm.ratePerPc, 'INR')}
                </div>
              </FormField>
              <FormField label="Remarks">
                <input className={inputClass} value={pieceForm.remarks} onChange={(e) => setPieceForm({ ...pieceForm, remarks: e.target.value })} />
              </FormField>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F223D]">Piece-Rate Ledger ({pieceRates.length})</span>
              {pieceRates.length > 0 && (
                <button type="button" onClick={() => exportToCsv('tiruppur_piece_rate_wages', pieceRates as unknown as Array<Record<string, unknown>>)} className={btnSecondary}>
                  <FileDown className="w-3.5 h-3.5" /> CSV
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Worker / Contractor</th>
                    <th className="px-3 py-2 text-left">Operation</th>
                    <th className="px-3 py-2 text-left">Order</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pieceRates.length === 0 ? (
                    <tr><td colSpan={9} className="px-4 py-6 text-center text-slate-400">No piece-rate entries logged yet.</td></tr>
                  ) : pieceRates.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono">{r.workDate}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{r.workerOrContractor}</td>
                      <td className="px-3 py-2">{r.department} · {r.operationName}</td>
                      <td className="px-3 py-2 font-mono">{r.orderNo || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(r.qtyDone)}</td>
                      <td className="px-3 py-2 text-right font-mono">₹{r.ratePerPc.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-[#0F223D]">{formatCurrency(r.amountInr, 'INR')}</td>
                      <td className="px-3 py-2">
                        {canEdit ? (
                          <select
                            className="text-xs bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5"
                            value={r.paymentStatus}
                            onChange={(e) => void updatePieceStatus(r.id, e.target.value)}
                          >
                            <option>Pending</option>
                            <option>Approved</option>
                            <option>Paid</option>
                          </select>
                        ) : r.paymentStatus}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {canDelete && (
                          <button type="button" onClick={() => void deleteRecord(`/api/tiruppur/piece-rates/${r.id}`)} className="text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: AQL 2.5/4.0, 4-POINT FABRIC ROLL & NEEDLE DETECTOR ================= */}
      {tab === 'qc' && (
        <div className="space-y-4">
          <form onSubmit={saveQcLog} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['AQL', 'AQL 2.5 / 4.0 (ISO 2859-1)'],
                    ['FOUR_POINT', '4-Point Fabric Roll'],
                    ['NEEDLE_DETECTOR', 'Needle Detector Log'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setQcForm({ ...qcForm, logType: k })}
                    className={`px-3 py-1.5 text-xs font-semibold rounded border cursor-pointer ${
                      qcForm.logType === k ? 'bg-[#0F223D] text-white border-[#0F223D]' : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {canCreate && <button type="submit" className={btnTeal}><Plus className="w-3.5 h-3.5" /> Save QC Log</button>}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Inspection Date">
                <input type="date" className={inputClass} value={qcForm.logDate} onChange={(e) => setQcForm({ ...qcForm, logDate: e.target.value })} />
              </FormField>
              <FormField label="Linked Order">
                <select className={selectClass} value={qcForm.orderId} onChange={(e) => setQcForm({ ...qcForm, orderId: e.target.value })}>
                  <option value="">General</option>
                  {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
                </select>
              </FormField>
              <FormField label={qcForm.logType === 'FOUR_POINT' ? 'Mill / Dye House' : 'Line / Machine'}>
                <input className={inputClass} value={qcForm.supplierOrLine} onChange={(e) => setQcForm({ ...qcForm, supplierOrLine: e.target.value })} />
              </FormField>
              <FormField label={qcForm.logType === 'FOUR_POINT' ? 'Roll / Lot No.' : 'Carton / Batch Ref'}>
                <input className={inputClass} value={qcForm.referenceNo} onChange={(e) => setQcForm({ ...qcForm, referenceNo: e.target.value })} />
              </FormField>

              {qcForm.logType === 'AQL' && (
                <>
                  <FormField label="Lot Size (pcs)">
                    <input type="number" min="1" className={inputClass} value={qcForm.lotSize} onChange={(e) => setQcForm({ ...qcForm, lotSize: Number(e.target.value) })} />
                  </FormField>
                  <FormField label="Major AQL Level">
                    <select className={selectClass} value={qcForm.aqlLevel} onChange={(e) => setQcForm({ ...qcForm, aqlLevel: e.target.value as '1.5' | '2.5' | '4.0' })}>
                      <option value="1.5">AQL 1.5 (Strict)</option>
                      <option value="2.5">AQL 2.5 (Export Std)</option>
                      <option value="4.0">AQL 4.0 (Relaxed)</option>
                    </select>
                  </FormField>
                  <FormField label="Major Defects Found">
                    <input type="number" min="0" className={inputClass} value={qcForm.majorFound} onChange={(e) => setQcForm({ ...qcForm, majorFound: Number(e.target.value) })} />
                  </FormField>
                  <FormField label="Minor Defects Found">
                    <input type="number" min="0" className={inputClass} value={qcForm.minorFound} onChange={(e) => setQcForm({ ...qcForm, minorFound: Number(e.target.value) })} />
                  </FormField>
                </>
              )}

              {qcForm.logType === 'FOUR_POINT' && (
                <>
                  <FormField label="Roll Length (yards)">
                    <input type="number" step="0.1" className={inputClass} value={qcForm.rollLengthYds} onChange={(e) => setQcForm({ ...qcForm, rollLengthYds: Number(e.target.value) })} />
                  </FormField>
                  <FormField label="Roll Width (inches)">
                    <input type="number" step="0.5" className={inputClass} value={qcForm.rollWidthInch} onChange={(e) => setQcForm({ ...qcForm, rollWidthInch: Number(e.target.value) })} />
                  </FormField>
                  <FormField label="Total Defect Points">
                    <input type="number" step="1" className={inputClass} value={qcForm.defectPoints} onChange={(e) => setQcForm({ ...qcForm, defectPoints: Number(e.target.value) })} />
                  </FormField>
                  <FormField label="Points / 100 sq. yd">
                    <div className={`h-9 px-3 flex items-center rounded-md border font-mono text-xs font-bold ${live4p.verdict === 'Pass' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
                      {live4p.pointsPer100SqYd} · {live4p.verdict} (≤40 Pass)
                    </div>
                  </FormField>
                </>
              )}

              {qcForm.logType === 'NEEDLE_DETECTOR' && (
                <>
                  <FormField label="Test Sensitivity">
                    <input className={inputClass} value={qcForm.sensitivityMm} onChange={(e) => setQcForm({ ...qcForm, sensitivityMm: e.target.value })} />
                  </FormField>
                  <FormField label="Garment Qty Checked">
                    <input type="number" className={inputClass} value={qcForm.lotSize} onChange={(e) => setQcForm({ ...qcForm, lotSize: Number(e.target.value) })} />
                  </FormField>
                  <FormField label="Clearance Result">
                    <select className={selectClass} value={qcForm.needleTestResult} onChange={(e) => setQcForm({ ...qcForm, needleTestResult: e.target.value as 'Pass' | 'Fail' })}>
                      <option value="Pass">Pass (Metal-Free)</option>
                      <option value="Fail">Fail (Quarantined)</option>
                    </select>
                  </FormField>
                </>
              )}
              <FormField label="Inspector Name">
                <input className={inputClass} value={qcForm.inspectorName} onChange={(e) => setQcForm({ ...qcForm, inspectorName: e.target.value })} />
              </FormField>
            </div>

            {qcForm.logType === 'AQL' && (
              <div className={`px-3.5 py-2 rounded-md border text-xs flex flex-wrap gap-x-5 gap-y-1 ${liveAql.verdict === 'Pass' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
                <span><strong>Code:</strong> {liveAql.code}</span>
                <span><strong>Sample Size:</strong> {liveAql.sampleSize} pcs</span>
                <span><strong>Major Limit (AQL {qcForm.aqlLevel}):</strong> Ac {liveAql.majorAc} / Re {liveAql.majorRe}</span>
                <span><strong>Minor Limit (AQL 4.0):</strong> Ac {liveAql.minorAc} / Re {liveAql.minorRe}</span>
                <span className="font-bold">Verdict: {liveAql.verdict.toUpperCase()}</span>
              </div>
            )}
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5 text-xs">
                {(['ALL', 'AQL', 'FOUR_POINT', 'NEEDLE_DETECTOR'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setQcFilter(f)}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${qcFilter === f ? 'bg-[#0F223D] text-white border-[#0F223D]' : 'bg-slate-50 text-slate-600 border-slate-200'}`}
                  >
                    {f === 'ALL' ? `All (${qcLogs.length})` : f.replace('_', ' ')}
                  </button>
                ))}
              </div>
              {qcLogs.length > 0 && (
                <button type="button" onClick={() => exportToCsv('tiruppur_qc_compliance_logs', qcLogs as unknown as Array<Record<string, unknown>>)} className={btnSecondary}>
                  <FileDown className="w-3.5 h-3.5" /> CSV
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Type</th>
                    <th className="px-3 py-2 text-left">Order / Ref</th>
                    <th className="px-3 py-2 text-left">Details</th>
                    <th className="px-3 py-2 text-left">Inspector</th>
                    <th className="px-3 py-2 text-left">Verdict</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {qcLogs.filter((l) => qcFilter === 'ALL' || l.logType === qcFilter).length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No QC compliance logs recorded yet.</td></tr>
                  ) : qcLogs.filter((l) => qcFilter === 'ALL' || l.logType === qcFilter).map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 font-mono">{l.logDate}</td>
                      <td className="px-3 py-2 font-semibold text-[#0F223D]">{l.logType.replace('_', ' ')}</td>
                      <td className="px-3 py-2">{[l.orderNo, l.referenceNo].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="px-3 py-2 text-slate-600">
                        {l.logType === 'AQL'
                          ? `Lot ${l.lotSize} · Sample ${l.sampleSize} · Maj ${l.majorFound} / Min ${l.minorFound} (AQL ${l.aqlLevel})`
                          : l.logType === 'FOUR_POINT'
                            ? `${l.rollLengthYds} yd × ${l.rollWidthInch}" · ${l.defectPoints} pts (${l.pointsPer100SqYd}/100 sq yd)`
                            : `${l.sensitivityMm} · ${l.lotSize} pcs checked`}
                      </td>
                      <td className="px-3 py-2">{l.inspectorName || '—'}</td>
                      <td className={`px-3 py-2 font-bold ${l.verdict === 'Pass' ? 'text-emerald-700' : 'text-rose-700'}`}>{l.verdict}</td>
                      <td className="px-3 py-2 text-right">
                        {canDelete && (
                          <button type="button" onClick={() => void deleteRecord(`/api/tiruppur/qc-logs/${l.id}`)} className="text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 5: EXPORT INCENTIVES (DBK / RoDTEP / LUT / E-WAY BILL) ================= */}
      {tab === 'export' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Total DBK Receivable</div>
              <div className="text-lg font-mono font-bold text-[#0F223D] mt-0.5">{formatCurrency(totalDbk, 'INR')}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Total RoDTEP Receivable</div>
              <div className="text-lg font-mono font-bold text-[#0F766E] mt-0.5">{formatCurrency(totalRodtep, 'INR')}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Total Realized</div>
              <div className="text-lg font-mono font-bold text-emerald-700 mt-0.5">{formatCurrency(realizedIncentive, 'INR')}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Pending Realization</div>
              <div className="text-lg font-mono font-bold text-amber-700 mt-0.5">{formatCurrency(totalDbk + totalRodtep - realizedIncentive, 'INR')}</div>
            </div>
          </div>

          <form onSubmit={saveIncentive} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#0F223D]">Log Export Invoice, LUT, E-Way Bill, DBK &amp; RoDTEP</h2>
              {canCreate && <button type="submit" className={btnTeal}><Plus className="w-3.5 h-3.5" /> Save Export Record</button>}
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Linked Order">
                <select
                  className={selectClass}
                  value={incForm.orderId}
                  onChange={(e) => {
                    const ord = orders.find((o) => String(o.id) === e.target.value);
                    setIncForm({ ...incForm, orderId: e.target.value, buyerName: ord?.buyerName || incForm.buyerName });
                  }}
                >
                  <option value="">General Export</option>
                  {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
                </select>
              </FormField>
              <FormField label="Export Invoice No.">
                <input className={inputClass} value={incForm.invoiceNo} onChange={(e) => setIncForm({ ...incForm, invoiceNo: e.target.value })} />
              </FormField>
              <FormField label="Shipping Bill No.">
                <input className={inputClass} value={incForm.shippingBillNo} onChange={(e) => setIncForm({ ...incForm, shippingBillNo: e.target.value })} />
              </FormField>
              <FormField label="Shipping Bill Date">
                <input type="date" className={inputClass} value={incForm.shippingBillDate} onChange={(e) => setIncForm({ ...incForm, shippingBillDate: e.target.value })} />
              </FormField>
              <FormField label="Port of Loading">
                <select className={selectClass} value={incForm.portOfLoading} onChange={(e) => setIncForm({ ...incForm, portOfLoading: e.target.value })}>
                  {TIRUPPUR_PORTS.map((p) => <option key={p}>{p}</option>)}
                </select>
              </FormField>
              <FormField label="GST LUT Number">
                <input className={inputClass} placeholder="e.g. AD330426..." value={incForm.lutNumber} onChange={(e) => setIncForm({ ...incForm, lutNumber: e.target.value })} />
              </FormField>
              <FormField label="E-Way Bill No.">
                <input className={inputClass} value={incForm.ewayBillNo} onChange={(e) => setIncForm({ ...incForm, ewayBillNo: e.target.value })} />
              </FormField>
              <FormField label="HSN Code">
                <input className={`${inputClass} font-mono`} value={incForm.hsnCode} onChange={(e) => setIncForm({ ...incForm, hsnCode: e.target.value })} />
              </FormField>
              <FormField label="FOB Value (INR)">
                <input type="number" className={inputClass} value={incForm.fobValueInr} onChange={(e) => setIncForm({ ...incForm, fobValueInr: Number(e.target.value) })} />
              </FormField>
              <FormField label="DBK Rate %">
                <input type="number" step="0.1" className={inputClass} value={incForm.dbkRatePct} onChange={(e) => setIncForm({ ...incForm, dbkRatePct: Number(e.target.value) })} />
              </FormField>
              <FormField label="RoDTEP Rate %">
                <input type="number" step="0.1" className={inputClass} value={incForm.rodtepRatePct} onChange={(e) => setIncForm({ ...incForm, rodtepRatePct: Number(e.target.value) })} />
              </FormField>
              <FormField label="Est. Incentive (DBK + RoDTEP)">
                <div className="h-9 px-3 flex items-center bg-slate-50 border border-slate-200 rounded-md font-mono font-bold text-[#0F766E] text-xs">
                  {formatCurrency((incForm.fobValueInr * (incForm.dbkRatePct + incForm.rodtepRatePct)) / 100, 'INR')}
                </div>
              </FormField>
            </div>
            <FormField label="Remarks">
              <textarea rows={1} className={`${textareaClass} text-xs`} value={incForm.remarks} onChange={(e) => setIncForm({ ...incForm, remarks: e.target.value })} />
            </FormField>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F223D]">DBK / RoDTEP / LUT Register ({incentives.length})</span>
              {incentives.length > 0 && (
                <button type="button" onClick={() => exportToCsv('tiruppur_export_incentives', incentives as unknown as Array<Record<string, unknown>>)} className={btnSecondary}>
                  <FileDown className="w-3.5 h-3.5" /> CSV
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Invoice / SB</th>
                    <th className="px-3 py-2 text-left">Port / LUT / E-Way</th>
                    <th className="px-3 py-2 text-right">FOB (₹)</th>
                    <th className="px-3 py-2 text-right">DBK</th>
                    <th className="px-3 py-2 text-right">RoDTEP</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {incentives.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No export incentive records added yet.</td></tr>
                  ) : incentives.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono">
                        <div className="font-semibold text-[#0F223D]">{r.invoiceNo || '—'}</div>
                        <div className="text-slate-500">{r.shippingBillNo} {r.shippingBillDate ? `· ${r.shippingBillDate}` : ''}</div>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <div>{r.portOfLoading} · HSN {r.hsnCode}</div>
                        <div className="font-mono text-[11px]">{[r.lutNumber ? `LUT: ${r.lutNumber}` : '', r.ewayBillNo ? `EWB: ${r.ewayBillNo}` : ''].filter(Boolean).join(' · ') || '—'}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(r.fobValueInr, 'INR')}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(r.dbkAmountInr, 'INR')} ({r.dbkRatePct}%)</td>
                      <td className="px-3 py-2 text-right font-mono text-[#0F766E] font-semibold">{formatCurrency(r.rodtepAmountInr, 'INR')} ({r.rodtepRatePct}%)</td>
                      <td className="px-3 py-2">
                        {canEdit ? (
                          <select
                            className="text-xs bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5"
                            value={r.incentiveStatus}
                            onChange={(e) => void updateIncentiveStatus(r.id, e.target.value)}
                          >
                            <option>Pending</option>
                            <option>Filed</option>
                            <option>Sanctioned</option>
                            <option>Realized</option>
                          </select>
                        ) : r.incentiveStatus}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {canDelete && (
                          <button type="button" onClick={() => void deleteRecord(`/api/tiruppur/incentives/${r.id}`)} className="text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 6: IE / SMV, LINE BALANCING & LIVE DHU / EFFICIENCY ================= */}
      {tab === 'ie' && (
        <div className="space-y-5">
          {floorAnalytics && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Live Overall DHU %</div>
                <div className={`text-xl font-bold font-mono mt-0.5 ${floorAnalytics.summary.overallDhuPct > 4 ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {floorAnalytics.summary.overallDhuPct.toFixed(2)}%
                </div>
                <div className="text-[11px] text-slate-400">From {floorAnalytics.summary.totalInspections} QC checks</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-500">First-Pass Yield (FPY)</div>
                <div className="text-xl font-bold font-mono text-[#0F223D] mt-0.5">{floorAnalytics.summary.overallFpyPct.toFixed(1)}%</div>
                <div className="text-[11px] text-slate-400">{formatNumber(floorAnalytics.summary.totalPassed)} / {formatNumber(floorAnalytics.summary.totalChecked)} passed</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Active Production Lines</div>
                <div className="text-xl font-bold font-mono text-[#0F766E] mt-0.5">{floorAnalytics.summary.activeLines}</div>
                <div className="text-[11px] text-slate-400">Tracked from floor logs</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Saved SMV Line Plans</div>
                <div className="text-xl font-bold font-mono text-[#0F223D] mt-0.5">{iePlans.length}</div>
                <div className="text-[11px] text-slate-400">Capacity &amp; CMT plans</div>
              </div>
            </div>
          )}

          <form onSubmit={saveIePlan} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#0F223D]">
                  SMV / SAM Line Balancing &amp; Capacity Planner
                </h2>
                <p className="text-xs text-slate-500">
                  Calculates hourly/daily line target, takt time, required line-days, and estimated CMT cost per piece from style SMV.
                </p>
              </div>
              {canCreate && (
                <button type="submit" className={btnTeal}>
                  <Plus className="w-3.5 h-3.5" /> Save line plan
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <FormField label="Linked Order (optional)">
                <select
                  className={selectClass}
                  value={ieForm.orderId}
                  onChange={(e) => {
                    const ord = orders.find((o) => String(o.id) === e.target.value);
                    setIeForm((prev) => ({
                      ...prev,
                      orderId: e.target.value,
                      styleNumber: ord?.styleNumber || prev.styleNumber,
                      orderQty: ord?.orderQty || prev.orderQty,
                    }));
                  }}
                >
                  <option value="">— Standalone estimate —</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Garment SMV Preset">
                <select
                  className={selectClass}
                  value={ieForm.garmentType}
                  onChange={(e) => {
                    const p = TIRUPPUR_SMV_PRESETS.find((x) => x.garmentType === e.target.value);
                    setIeForm((prev) => ({
                      ...prev,
                      garmentType: e.target.value,
                      smvMinutes: p?.smvMinutes ?? prev.smvMinutes,
                      operatorCount: p?.defaultOperators ?? prev.operatorCount,
                      targetEfficiencyPct: p?.defaultEff ?? prev.targetEfficiencyPct,
                    }));
                  }}
                >
                  {TIRUPPUR_SMV_PRESETS.map((p) => (
                    <option key={p.garmentType} value={p.garmentType}>{p.garmentType} ({p.smvMinutes}m)</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Line Number">
                <input className={inputClass} value={ieForm.lineNumber} onChange={(e) => setIeForm({ ...ieForm, lineNumber: e.target.value })} placeholder="Line 01" />
              </FormField>
              <FormField label="Style Number">
                <input className={inputClass} value={ieForm.styleNumber} onChange={(e) => setIeForm({ ...ieForm, styleNumber: e.target.value })} />
              </FormField>
              <FormField label="Style SMV (mins)">
                <input type="number" step="0.1" min="0.5" className={inputClass} value={ieForm.smvMinutes} onChange={(e) => setIeForm({ ...ieForm, smvMinutes: Number(e.target.value) })} />
              </FormField>
              <FormField label="Operators">
                <input type="number" min="1" className={inputClass} value={ieForm.operatorCount} onChange={(e) => setIeForm({ ...ieForm, operatorCount: Number(e.target.value) })} />
              </FormField>
              <FormField label="Shift Hours">
                <input type="number" step="0.5" min="1" className={inputClass} value={ieForm.shiftHours} onChange={(e) => setIeForm({ ...ieForm, shiftHours: Number(e.target.value) })} />
              </FormField>
              <FormField label="Target Efficiency %">
                <input type="number" min="1" max="100" className={inputClass} value={ieForm.targetEfficiencyPct} onChange={(e) => setIeForm({ ...ieForm, targetEfficiencyPct: Number(e.target.value) })} />
              </FormField>
              <FormField label="Order Qty (pcs)">
                <input type="number" min="0" className={inputClass} value={ieForm.orderQty} onChange={(e) => setIeForm({ ...ieForm, orderQty: Number(e.target.value) })} />
              </FormField>
              <FormField label="Hourly Labor Cost (₹/op)">
                <input type="number" min="0" className={inputClass} value={ieForm.hourlyWageInr} onChange={(e) => setIeForm({ ...ieForm, hourlyWageInr: Number(e.target.value) })} />
              </FormField>
              <FormField label="Remarks" className="md:col-span-2">
                <input className={inputClass} value={ieForm.remarks} onChange={(e) => setIeForm({ ...ieForm, remarks: e.target.value })} placeholder="Operation bottlenecks, skill notes..." />
              </FormField>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
              <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[11px] text-slate-500">Target / Hour</div>
                <div className="font-mono font-bold text-[#0F223D]">{formatNumber(liveIe.targetPerHour)} pcs</div>
              </div>
              <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[11px] text-slate-500">Target / Day</div>
                <div className="font-mono font-bold text-[#0F766E]">{formatNumber(liveIe.targetPerDay)} pcs</div>
              </div>
              <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[11px] text-slate-500">Takt Time</div>
                <div className="font-mono font-bold text-[#0F223D]">{liveIe.taktTimeMin} min/pc</div>
              </div>
              <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[11px] text-slate-500">Line-Days Needed</div>
                <div className="font-mono font-bold text-[#0F223D]">{liveIe.requiredLineDays} days</div>
              </div>
              <div className="rounded-md bg-teal-50 border border-teal-200 p-2.5">
                <div className="text-[11px] text-teal-700">Est. CMT / Pc</div>
                <div className="font-mono font-bold text-[#0F766E]">{formatCurrency(liveIe.cmtCostPerPcInr, 'INR')}</div>
              </div>
            </div>
          </form>

          {floorAnalytics && floorAnalytics.lines.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#0F223D]">Live Floor Line Efficiency &amp; DHU % (from Production Logs)</h3>
                <button
                  type="button"
                  onClick={() => exportToCsv('tiruppur_line_dhu_efficiency.csv', floorAnalytics.lines as unknown as Array<Record<string, unknown>>)}
                  className={btnSecondary}
                >
                  <FileDown className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 text-left">Line / Stage</th>
                      <th className="px-3 py-2 text-right">Logs</th>
                      <th className="px-3 py-2 text-right">Target / Actual</th>
                      <th className="px-3 py-2 text-right">Rej / Rework</th>
                      <th className="px-3 py-2 text-right">Efficiency %</th>
                      <th className="px-3 py-2 text-right">DHU %</th>
                      <th className="px-3 py-2 text-right">FPY %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {floorAnalytics.lines.map((l) => (
                      <tr key={`${l.lineNumber}-${l.stage}`}>
                        <td className="px-3 py-2 font-semibold text-[#0F223D]">{l.lineNumber} <span className="font-normal text-slate-500">· {l.stage}</span></td>
                        <td className="px-3 py-2 text-right font-mono">{l.logsCount}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatNumber(l.totalTarget)} / {formatNumber(l.totalActual)}</td>
                        <td className="px-3 py-2 text-right font-mono text-rose-700">{l.totalRejected} / {l.totalRework}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{l.avgEfficiencyPct.toFixed(1)}%</td>
                        <td className={`px-3 py-2 text-right font-mono font-semibold ${l.dhuPct > 4 ? 'text-rose-700' : 'text-emerald-700'}`}>{l.dhuPct.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right font-mono text-[#0F766E]">{l.firstPassYieldPct.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#0F223D]">Saved SMV &amp; Line Balancing Plans</h3>
              <button
                type="button"
                onClick={() => exportToCsv('tiruppur_smv_line_plans.csv', iePlans as unknown as Array<Record<string, unknown>>)}
                className={btnSecondary}
              >
                <FileDown className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left">Line / Style</th>
                    <th className="px-3 py-2 text-left">Garment</th>
                    <th className="px-3 py-2 text-right">SMV / Ops</th>
                    <th className="px-3 py-2 text-right">Target/Day</th>
                    <th className="px-3 py-2 text-right">Order Qty / Days</th>
                    <th className="px-3 py-2 text-right">Est. CMT/Pc</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {iePlans.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No SMV line plans saved yet.</td></tr>
                  ) : iePlans.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#0F223D]">{p.lineNumber}</div>
                        <div className="font-mono text-slate-500">{p.orderNo || '—'} {p.styleNumber ? `· ${p.styleNumber}` : ''}</div>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{p.garmentType}</td>
                      <td className="px-3 py-2 text-right font-mono">{p.smvMinutes}m · {p.operatorCount} op ({p.targetEfficiencyPct}%)</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-[#0F766E]">{formatNumber(p.targetPerDay)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(p.orderQty)} ({p.requiredLineDays}d)</td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(p.cmtCostPerPcInr, 'INR')}</td>
                      <td className="px-3 py-2 text-right">
                        {canDelete && (
                          <button type="button" onClick={() => void deleteRecord(`/api/tiruppur/ie-plans/${p.id}`)} className="text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 7: EU DIGITAL PRODUCT PASSPORT (DPP), ESG & CERTIFICATIONS ================= */}
      {tab === 'esg' && (
        <div className="space-y-5">
          <form onSubmit={saveDppRecord} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#0F223D]">
                  EU Digital Product Passport (DPP), Carbon / Water LCA &amp; Compliance Vault
                </h2>
                <p className="text-xs text-slate-500">
                  Track style-level CO₂e &amp; water footprint (with Tiruppur ZLD dyeing &amp; solar offsets) and monitor GOTS / OEKO-TEX / GRS / SEDEX / WRAP / BSCI certificate expiry.
                </p>
              </div>
              {canCreate && (
                <button type="submit" className={btnTeal}>
                  <Plus className="w-3.5 h-3.5" /> Save record
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <FormField label="Record Type">
                <select
                  className={selectClass}
                  value={dppForm.recordType}
                  onChange={(e) => setDppForm({ ...dppForm, recordType: e.target.value as 'DPP' | 'Certificate' })}
                >
                  <option value="DPP">Digital Product Passport (ESG)</option>
                  <option value="Certificate">Factory / Mill Certificate</option>
                </select>
              </FormField>
              <FormField label="Linked Order (optional)">
                <select
                  className={selectClass}
                  value={dppForm.orderId}
                  onChange={(e) => {
                    const ord = orders.find((o) => String(o.id) === e.target.value);
                    setDppForm((prev) => ({
                      ...prev,
                      orderId: e.target.value,
                      buyerName: ord?.buyerName || prev.buyerName,
                      styleNumber: ord?.styleNumber || prev.styleNumber,
                    }));
                  }}
                >
                  <option value="">— Unit / general —</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Buyer / Brand">
                <input className={inputClass} value={dppForm.buyerName} onChange={(e) => setDppForm({ ...dppForm, buyerName: e.target.value })} />
              </FormField>
              <FormField label="Style Number">
                <input className={inputClass} value={dppForm.styleNumber} onChange={(e) => setDppForm({ ...dppForm, styleNumber: e.target.value })} />
              </FormField>
              <FormField label="Fiber Type">
                <select className={selectClass} value={dppForm.fiberType} onChange={(e) => setDppForm({ ...dppForm, fiberType: e.target.value })}>
                  {Object.keys(ESG_FIBER_BENCHMARKS).map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Garment Weight (kg)">
                <input type="number" step="0.01" min="0.05" className={inputClass} value={dppForm.garmentWeightKg} onChange={(e) => setDppForm({ ...dppForm, garmentWeightKg: Number(e.target.value) })} />
              </FormField>
              <FormField label="Certification Standard">
                <select className={selectClass} value={dppForm.certStandard} onChange={(e) => setDppForm({ ...dppForm, certStandard: e.target.value })}>
                  {COMPLIANCE_STANDARDS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Certificate / TC No.">
                <input className={inputClass} value={dppForm.certNumber} onChange={(e) => setDppForm({ ...dppForm, certNumber: e.target.value })} placeholder="GOTS-2026-IN..." />
              </FormField>
              <FormField label="Issuing Body">
                <input className={inputClass} value={dppForm.issuingBody} onChange={(e) => setDppForm({ ...dppForm, issuingBody: e.target.value })} placeholder="Control Union / Intertek / SGS" />
              </FormField>
              <FormField label="Valid From">
                <input type="date" className={inputClass} value={dppForm.validFrom} onChange={(e) => setDppForm({ ...dppForm, validFrom: e.target.value })} />
              </FormField>
              <FormField label="Valid Until">
                <input type="date" className={inputClass} value={dppForm.validUntil} onChange={(e) => setDppForm({ ...dppForm, validUntil: e.target.value })} />
              </FormField>
              <FormField label="Process Sustainability">
                <div className="flex flex-wrap gap-3 pt-1.5 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={dppForm.zldDyeing} onChange={(e) => setDppForm({ ...dppForm, zldDyeing: e.target.checked })} /> ZLD
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={dppForm.solarPowered} onChange={(e) => setDppForm({ ...dppForm, solarPowered: e.target.checked })} /> Solar
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={dppForm.recycledPackaging} onChange={(e) => setDppForm({ ...dppForm, recycledPackaging: e.target.checked })} /> Rec. Pack
                  </label>
                </div>
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
              <div className="rounded-md bg-emerald-50 border border-emerald-200 p-2.5">
                <div className="text-[11px] text-emerald-700">Est. Carbon Footprint / Garment</div>
                <div className="font-mono font-bold text-emerald-900">{liveEsg.co2KgPerPc} kg CO₂e</div>
              </div>
              <div className="rounded-md bg-sky-50 border border-sky-200 p-2.5">
                <div className="text-[11px] text-sky-700">Est. Water Usage / Garment</div>
                <div className="font-mono font-bold text-sky-900">{formatNumber(liveEsg.waterLitersPerPc)} L</div>
              </div>
              <div className="rounded-md bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[11px] text-slate-500">Benchmark Note</div>
                <div className="text-xs font-medium text-slate-700 mt-0.5">{liveEsg.benchmarkNote}</div>
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#0F223D]">Registered Digital Product Passports &amp; Compliance Certificates</h3>
              <button
                type="button"
                onClick={() => exportToCsv('tiruppur_dpp_esg_compliance.csv', dppRecords as unknown as Array<Record<string, unknown>>)}
                className={btnSecondary}
              >
                <FileDown className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left">Type / Standard</th>
                    <th className="px-3 py-2 text-left">Order / Style</th>
                    <th className="px-3 py-2 text-left">Fiber &amp; Process</th>
                    <th className="px-3 py-2 text-right">CO₂e / Water</th>
                    <th className="px-3 py-2 text-left">Validity</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dppRecords.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No DPP or compliance certificates recorded yet.</td></tr>
                  ) : dppRecords.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#0F223D]">{r.certStandard}</div>
                        <div className="text-slate-500">{r.recordType}{r.certNumber ? ` · ${r.certNumber}` : ''}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        <div>{r.orderNo || r.buyerName || 'Unit-wide'}</div>
                        <div className="text-[11px]">{r.styleNumber || '—'}</div>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <div>{r.fiberType} ({r.garmentWeightKg} kg)</div>
                        <div className="text-[11px] text-emerald-700">
                          {[r.zldDyeing ? 'ZLD' : '', r.solarPowered ? 'Solar' : '', r.recycledPackaging ? 'Rec. Pack' : ''].filter(Boolean).join(' · ') || 'Standard'}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        <div className="font-semibold text-emerald-800">{r.co2KgPerPc} kg CO₂e</div>
                        <div className="text-sky-700">{formatNumber(r.waterLitersPerPc)} L</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-mono">{r.validUntil || '—'}</div>
                        <span className={`inline-block mt-0.5 text-[11px] font-semibold ${
                          r.expiryBand === 'Expired' ? 'text-rose-700' : r.expiryBand === 'Expiring Soon' ? 'text-amber-700' : 'text-emerald-700'
                        }`}>
                          {r.expiryBand}{r.daysRemaining !== null ? ` (${r.daysRemaining}d)` : ''}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {canDelete && (
                          <button type="button" onClick={() => void deleteRecord(`/api/tiruppur/dpp-records/${r.id}`)} className="text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
