import React from 'react';
import {
  X,
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Users,
  ClipboardList,
  Calculator,
  Target,
  CalendarClock,
  ShoppingBag,
  Factory,
  TrendingUp,
} from 'lucide-react';
import type { NavModuleKey } from '../lib/erp-constants.ts';

interface WorkflowStep {
  step: number;
  title: string;
  tip: string;
  module: NavModuleKey;
  icon: React.FC<{ className?: string }>;
}

const ERP_FLOW_STEPS: WorkflowStep[] = [
  {
    step: 1,
    title: 'Buyer & Merchandiser Setup',
    tip: 'Assign each buyer to their merchandiser login so dashboards and orders stay cleanly separated.',
    module: 'buyers',
    icon: Users,
  },
  {
    step: 2,
    title: 'Confirm Order & Size Breakdown',
    tip: 'Keep header Order Qty and Unit Price matched to the size/colour breakdown lines.',
    module: 'orders',
    icon: ClipboardList,
  },
  {
    step: 3,
    title: 'Costing Sheet (INR Rates)',
    tip: 'Enter fabric, trims, CMT & print rates in INR, then lock only the final approved revision.',
    module: 'costing',
    icon: Calculator,
  },
  {
    step: 4,
    title: 'Fix Order Budget Caps',
    tip: 'Enter total order fabric kg (not per-piece kg), verify totals vs costing, and lock for PO control.',
    module: 'budget',
    icon: Target,
  },
  {
    step: 5,
    title: 'Generate & Sync T&A Calendar',
    tip: 'Run "Generate & Sync All Missing" once per new order so POs, job work, and daily output auto-sync.',
    module: 'tna',
    icon: CalendarClock,
  },
  {
    step: 6,
    title: 'Supplier Mapping, POs & Job Work',
    tip: 'Tag every supplier under the right department (Fabric, Trims, Job Work) so PO dropdowns stay exact.',
    module: 'purchasing',
    icon: ShoppingBag,
  },
  {
    step: 7,
    title: 'Daily Production, QC & Packing',
    tip: 'Log daily line output, inline/final QC checks, and packing lists to keep T&A and buyer status live.',
    module: 'production',
    icon: Factory,
  },
  {
    step: 8,
    title: 'Order P&L & Closure',
    tip: 'Compare confirmed revenue vs fixed budget, PO spend, and job work before closing shipped orders.',
    module: 'pnl',
    icon: TrendingUp,
  },
];

export function ErpGuideModal({
  open,
  onClose,
  allowedModules,
  isAdmin,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  allowedModules: Set<string>;
  isAdmin: boolean;
  onNavigate: (key: NavModuleKey) => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Garment ERP Workflow Guide"
    >
      <div
        className="w-full max-w-[780px] max-h-[86vh] bg-white rounded-xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#0F223D] text-white flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Ayngaran ERP — Recommended Workflow &amp; Tips</h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Follow this proven garment-manufacturing sequence for accurate T&amp;A, costing, PO control, and P&amp;L.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded cursor-pointer"
            aria-label="Close guide"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ERP_FLOW_STEPS.map((s) => {
              const Icon = s.icon;
              const allowed = isAdmin || allowedModules.has(s.module);
              return (
                <div
                  key={s.step}
                  className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#0F223D] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                      {s.step}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[#0F223D] flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span>{s.title}</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{s.tip}</p>
                    </div>
                  </div>
                  {allowed && (
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate(s.module);
                        onClose();
                      }}
                      className="self-end inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:text-[#0F223D] cursor-pointer"
                    >
                      Open module <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="p-4 rounded-lg border border-teal-200 bg-teal-50/70 space-y-2">
            <div className="text-xs font-semibold text-[#0F223D] flex items-center gap-1.5">
              <Lightbulb className="w-4 h-4 text-[#0F766E]" />
              Ready-to-Use Advanced Knitwear ERP Features (Live Now)
            </div>
            <ul className="text-xs text-slate-700 space-y-1.5">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                <span><strong>Tiruppur Knit Suite (7 Tabs):</strong> Yarn-to-Fabric BOM, GST Sec 143 1-year job-work ageing, Piece-Rate Wages, ISO AQL / 4-Point / Needle QC, SMV &amp; Line Load (with live DHU %), EU Digital Product Passport (ESG / CO₂e / ZLD), and DBK / RoDTEP / LUT tracking.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                <span><strong>Budget Freeze &amp; Costing Sync:</strong> Approved cost sheet prices sync directly into Budget Fixing; once locked, POs are strictly controlled against the fixed cap.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                <span><strong>Official Accessory PO Format (No. 2047 Style):</strong> Print/PDF-ready GST purchase orders with Indian rupee words, declarations, and signatory blocks for all 20 accessories.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                <span><strong>Quick Find (Ctrl+K) &amp; Barcode/QR Bundles:</strong> Instant search across buyers, orders, styles, suppliers, and POs, plus serialized QR bundle tracking.</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
          <span>Existing data and workflows are unchanged by this guide.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-[#0F223D] text-white font-semibold hover:bg-[#193357] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
