import React, { useState } from 'react';
import {
  X,
  ArrowRight,
  Download,
  FileSpreadsheet,
  BookOpen,
  Lightbulb,
  Users,
  CheckCircle2,
} from 'lucide-react';
import type { NavModuleKey } from '../lib/erp-constants.ts';
import {
  downloadUserManualCsv,
  downloadUserManualPdf,
  ERP_MANUAL_SECTIONS,
  ERP_QUICK_START_FLOW,
  ERP_ROLE_MATRIX,
  type ManualSectionKey,
} from '../lib/user-manual.ts';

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
  const [activeTab, setActiveTab] = useState<ManualSectionKey>('quickstart');
  const [downloadedMsg, setDownloadedMsg] = useState('');

  if (!open) return null;

  const canOpen = (key: NavModuleKey) =>
    isAdmin || key === 'onhand' || allowedModules.has(key);

  const handleDownloadPdf = () => {
    downloadUserManualPdf();
    setDownloadedMsg('PDF User Manual downloaded (Ayngaran_Apparels_ERP_User_Manual.pdf).');
  };

  const handleDownloadCsv = () => {
    downloadUserManualCsv();
    setDownloadedMsg('SOP Checklist downloaded (Ayngaran_Apparels_ERP_SOP_Checklist.csv).');
  };

  const currentSection = ERP_MANUAL_SECTIONS.find((s) => s.key === activeTab);

  const tabs: Array<{ key: ManualSectionKey; label: string }> = [
    { key: 'quickstart', label: 'Start Flow & Roles' },
    ...ERP_MANUAL_SECTIONS.map((s) => ({ key: s.key, label: s.shortLabel })),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Ayngaran ERP User Manual"
    >
      <div
        className="w-full max-w-[980px] max-h-[90vh] bg-white rounded-xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F223D] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal-300 shrink-0" />
              <span>Ayngaran Apparels ERP — Complete User Manual &amp; SOP</span>
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Step-by-step guide for every department: Overview, Merchandising, Sourcing &amp; Stores, Production &amp; Dispatch, Finance &amp; Admin.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F766E] hover:bg-teal-600 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download PDF Manual
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white rounded cursor-pointer"
              aria-label="Close manual"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="px-4 pt-2 border-b border-slate-200 bg-slate-50 flex overflow-x-auto gap-1 shrink-0">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === t.key
                  ? 'border-[#0F766E] text-[#0F766E] bg-white rounded-t'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {downloadedMsg && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" /> {downloadedMsg}
            </span>
            <button type="button" onClick={() => setDownloadedMsg('')} className="underline cursor-pointer">
              OK
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'quickstart' ? (
            <>
              <div>
                <h3 className="text-sm font-semibold text-[#0F223D] mb-2">
                  End-to-End 10-Step Garment Order Workflow
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {ERP_QUICK_START_FLOW.map((s) => (
                    <div
                      key={s.step}
                      className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-[#0F223D] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                          {s.step}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0F223D]">
                            {s.stage} <span className="font-normal text-slate-500">· {s.owner}</span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">{s.action}</p>
                        </div>
                      </div>
                      {canOpen(s.moduleKey) && (
                        <button
                          type="button"
                          onClick={() => {
                            onNavigate(s.moduleKey);
                            onClose();
                          }}
                          className="self-end inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:text-[#0F223D] cursor-pointer"
                        >
                          Open <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-[#0F223D] mb-2 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#0F766E]" /> Role-by-Role Daily Access Guide
                </h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2 text-left">Role</th>
                          <th className="px-3 py-2 text-left">Modules Used Daily</th>
                          <th className="px-3 py-2 text-left">Core Responsibility</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ERP_ROLE_MATRIX.map((r) => (
                          <tr key={r.role}>
                            <td className="px-3 py-2 font-semibold text-[#0F223D] whitespace-nowrap">{r.role}</td>
                            <td className="px-3 py-2 text-slate-600">{r.dailyModules}</td>
                            <td className="px-3 py-2 text-slate-700">{r.keyResponsibility}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          ) : currentSection ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#0F223D]">{currentSection.title}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{currentSection.description}</p>
              </div>
              <div className="space-y-3">
                {currentSection.modules.map((m) => (
                  <div
                    key={m.moduleKey}
                    className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[13px] font-semibold text-[#0F223D]">{m.title}</div>
                        <div className="text-[11px] text-slate-500">Who uses: {m.whoUses}</div>
                      </div>
                      {canOpen(m.moduleKey) && (
                        <button
                          type="button"
                          onClick={() => {
                            onNavigate(m.moduleKey);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:text-[#0F223D] cursor-pointer"
                        >
                          Open module <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="p-4 space-y-2.5 text-xs">
                      <p className="text-slate-700 font-medium">{m.purpose}</p>
                      <ol className="list-decimal list-inside space-y-1 text-slate-600 leading-relaxed">
                        {m.steps.map((st, idx) => (
                          <li key={idx}>{st}</li>
                        ))}
                      </ol>
                      <div className="rounded-md bg-teal-50/70 border border-teal-200 px-3 py-2 text-[11px] text-teal-900 flex items-start gap-1.5">
                        <Lightbulb className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                        <span><strong>Tip:</strong> {m.importantTip}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0F766E] text-[#0F766E] bg-white font-semibold hover:bg-teal-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download Full PDF Manual
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 text-slate-700 bg-white font-semibold hover:bg-slate-100 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Download SOP Checklist (CSV)
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md bg-[#0F223D] text-white font-semibold hover:bg-[#193357] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
