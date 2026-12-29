import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Lock, ShieldAlert } from 'lucide-react';
import { formatCurrency, formatNumber } from '../../lib/erp-constants.ts';
import type {
  CostingLineRollup,
  PoCostEvaluation,
} from '../../lib/costing-po-mapping.ts';

export interface OrderBudgetApiResponse {
  hasFixedCost: boolean;
  costingStatus?: string;
  costingVersionLabel?: string;
  budgetSource?: 'budget_sheet' | 'costing' | 'none';
  buyerName?: string;
  buyerCode?: string;
  buyerPoNumber?: string;
  styleNumber?: string;
  colour?: string;
  availableColours?: string[];
  versionNo: number | null;
  currency: string;
  orderQty: number;
  isLocked?: boolean;
  approvedBy: string;
  approvedAt: string;
  budgets: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
  committedPos: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
  committedByLine?: Record<string, { amountInr: number; qty: number }>;
  lineCaps?: Array<{
    key: string;
    bucket: 'fabric' | 'trims' | 'printing' | 'mfg' | 'other';
    group: 'Fabric' | 'Fabric Process' | 'Trims' | 'Print & Emb' | 'CMT / Process' | 'Other';
    label: string;
    unit: 'kg' | 'pc';
    fixedRate: number;
    rateNote: string;
    fixedQty: number;
    fixedBudgetInr: number;
  }>;
  lineRollup?: CostingLineRollup[];
  pendingApprovalPos?: Array<{
    id: number;
    poNumber: string;
    totalAmount: number;
    currency: string;
    costApprovalReason: string;
  }>;
  billedFinanceInr: number;
  remainingForPo: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
  remainingTotalBillInr: number;
}

export function PoCostMappingPanel({
  title = 'Costing-to-PO Calculating Mapping',
  versionLabel,
  orderQty,
  rows,
  evaluation,
  defaultExpanded = true,
  compact = false,
}: {
  title?: string;
  versionLabel?: string;
  orderQty?: number;
  rows: CostingLineRollup[];
  evaluation?: PoCostEvaluation | null;
  defaultExpanded?: boolean;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');

  const groups = ['ALL', ...Array.from(new Set(rows.map((r) => r.group)))];
  const visibleRows = groupFilter === 'ALL' ? rows : rows.filter((r) => r.group === groupFilter);
  const overCount = rows.filter((r) => r.status === 'over').length;
  const activeCount = rows.filter((r) => r.alreadyUsedInr > 0 || r.thisPoInr > 0).length;
  const violations = evaluation?.violations ?? [];
  const hasViolation = violations.length > 0;

  const fixedSum = rows.reduce((s, r) => s + r.fixedBudgetInr, 0);
  const usedSum = rows.reduce((s, r) => s + r.alreadyUsedInr, 0);
  const thisPoSum = rows.reduce((s, r) => s + r.thisPoInr, 0);
  const totalCheck = evaluation?.totalCheck;

  return (
    <div
      className={`rounded-lg border overflow-hidden ${
        hasViolation
          ? 'border-rose-300 bg-rose-50/40'
          : 'border-slate-200 bg-white'
      }`}
    >
      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className={`w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer ${
          hasViolation ? 'bg-rose-50 border-b border-rose-200' : 'bg-[#0F223D] text-white'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          {hasViolation ? (
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <Lock className="w-3.5 h-3.5 text-teal-300 shrink-0" />
          )}
          <span className={hasViolation ? 'text-rose-900' : 'text-white'}>
            {title}
            {versionLabel ? ` (${versionLabel})` : ''}
          </span>
          {orderQty ? (
            <span className={`font-mono text-[11px] font-normal ${hasViolation ? 'text-rose-700' : 'text-slate-300'}`}>
              · {formatNumber(orderQty)} pcs
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          {hasViolation ? (
            <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold">
              {violations.length} Exceeded — Admin Approval Needed
            </span>
          ) : rows.length > 0 ? (
            <span className="px-2 py-0.5 rounded bg-emerald-600/90 text-white font-semibold inline-flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Within Fixed Costing ({activeCount} mapped)
            </span>
          ) : null}
          {expanded ? (
            <ChevronUp className={`w-4 h-4 ${hasViolation ? 'text-rose-700' : 'text-slate-300'}`} />
          ) : (
            <ChevronDown className={`w-4 h-4 ${hasViolation ? 'text-rose-700' : 'text-slate-300'}`} />
          )}
        </div>
      </button>

      {expanded && (
        <div className="p-3 space-y-3">
          {/* Violation Alert List */}
          {hasViolation && (
            <div className="p-2.5 rounded-md bg-rose-100/80 border border-rose-300 text-xs text-rose-900 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                Cannot save/issue this PO normally — value is above fixed costing:
              </div>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                {violations.map((v, i) => (
                  <li key={i}>{v.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Bucket Rollup Summary Strip */}
          {evaluation && evaluation.bucketResults.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
              {evaluation.bucketResults.map((b) => (
                <div
                  key={b.bucket}
                  className={`p-2 rounded border ${
                    b.exceeded
                      ? 'bg-rose-50 border-rose-300 text-rose-900'
                      : b.thisPoInr > 0
                        ? 'bg-teal-50/60 border-teal-200 text-[#0F223D]'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <div className="font-medium truncate">{b.label}</div>
                  <div className="font-mono font-semibold mt-0.5">
                    {formatCurrency(b.newTotalUsedInr, 'INR')}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    of {formatCurrency(b.fixedInr, 'INR')}
                    {b.thisPoInr > 0 && (
                      <span className="text-[#0F766E] font-medium"> (+{formatNumber(Math.round(b.thisPoInr))})</span>
                    )}
                  </div>
                </div>
              ))}
              {totalCheck && (
                <div
                  className={`p-2 rounded border ${
                    totalCheck.exceeded
                      ? 'bg-rose-600 text-white border-rose-700'
                      : 'bg-[#0F223D] text-white border-[#0F223D]'
                  }`}
                >
                  <div className="font-medium">Total Order Cap</div>
                  <div className="font-mono font-semibold mt-0.5">
                    {formatCurrency(totalCheck.newTotalUsedInr, 'INR')}
                  </div>
                  <div className={`text-[10px] ${totalCheck.exceeded ? 'text-rose-100' : 'text-teal-300'}`}>
                    of {formatCurrency(totalCheck.fixedInr, 'INR')}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Group Filter Tabs */}
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {groups.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGroupFilter(g)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer transition-colors ${
                      groupFilter === g
                        ? 'bg-[#0F223D] text-white border-[#0F223D]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {g === 'ALL' ? `All (${rows.length})` : g}
                  </button>
                ))}
              </div>
              {overCount > 0 && (
                <span className="text-[11px] font-semibold text-rose-700">
                  {overCount} line(s) over budget
                </span>
              )}
            </div>
          )}

          {/* Line-by-Line Calculating Mapping Table */}
          {rows.length > 0 ? (
            <div className={`border border-slate-200 rounded-md overflow-x-auto ${compact ? 'max-h-64 overflow-y-auto' : ''}`}>
              <table className="w-full text-[11px] min-w-[740px]">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="px-2.5 py-2 text-left">Costing Item / Process</th>
                    <th className="px-2.5 py-2 text-left">Group</th>
                    <th className="px-2.5 py-2 text-right">Fixed Rate</th>
                    <th className="px-2.5 py-2 text-right">Fixed Qty</th>
                    <th className="px-2.5 py-2 text-right">Fixed Budget</th>
                    <th className="px-2.5 py-2 text-right">Used in POs</th>
                    <th className="px-2.5 py-2 text-right">This PO</th>
                    <th className="px-2.5 py-2 text-right">Balance / Var.</th>
                    <th className="px-2.5 py-2 text-center">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {visibleRows.map((r) => {
                    const remainingAfter = r.fixedBudgetInr - r.newTotalUsedInr;
                    return (
                      <tr
                        key={r.key}
                        className={
                          r.status === 'over'
                            ? 'bg-rose-50/80 text-rose-900'
                            : r.thisPoInr > 0
                              ? 'bg-teal-50/40'
                              : ''
                        }
                      >
                        <td className="px-2.5 py-1.5 font-medium text-[#0F223D]">
                          {r.label}
                          {r.rateNote && r.rateNote !== `₹${r.fixedRate}/${r.unit}` && (
                            <div className="text-[10px] text-slate-500 font-normal">{r.rateNote}</div>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-500 whitespace-nowrap">{r.group}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono whitespace-nowrap">
                          ₹{formatNumber(r.fixedRate, 2)}/{r.unit}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono whitespace-nowrap">
                          {formatNumber(r.fixedQty, r.unit === 'kg' ? 1 : 0)} {r.unit}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono font-medium whitespace-nowrap">
                          {formatCurrency(r.fixedBudgetInr, 'INR')}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono text-slate-600 whitespace-nowrap">
                          {r.alreadyUsedInr > 0 ? formatCurrency(r.alreadyUsedInr, 'INR') : '—'}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-[#0F766E] whitespace-nowrap">
                          {r.thisPoInr > 0 ? formatCurrency(r.thisPoInr, 'INR') : '—'}
                        </td>
                        <td
                          className={`px-2.5 py-1.5 text-right font-mono font-semibold whitespace-nowrap ${
                            remainingAfter < -1 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {remainingAfter < -1
                            ? `+${formatCurrency(Math.abs(remainingAfter), 'INR')} over`
                            : formatCurrency(Math.max(0, remainingAfter), 'INR')}
                        </td>
                        <td className="px-2.5 py-1.5 text-center whitespace-nowrap">
                          {r.status === 'over' ? (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 font-semibold text-[10px]">
                              OVER
                            </span>
                          ) : r.thisPoInr > 0 || r.alreadyUsedInr > 0 ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold text-[10px]">
                              OK
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-[#0F223D]">
                  <tr>
                    <td className="px-2.5 py-1.5" colSpan={4}>
                      Direct Cost Line Total (Mapped)
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono">{formatCurrency(fixedSum, 'INR')}</td>
                    <td className="px-2.5 py-1.5 text-right font-mono">{formatCurrency(usedSum, 'INR')}</td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-[#0F766E]">
                      {thisPoSum > 0 ? formatCurrency(thisPoSum, 'INR') : '—'}
                    </td>
                    <td
                      className={`px-2.5 py-1.5 text-right font-mono ${
                        fixedSum - usedSum - thisPoSum < -1 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {fixedSum - usedSum - thisPoSum < -1
                        ? `+${formatCurrency(Math.abs(fixedSum - usedSum - thisPoSum), 'INR')} over`
                        : formatCurrency(Math.max(0, fixedSum - usedSum - thisPoSum), 'INR')}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-2">
              No itemized lines found on this costing sheet.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
