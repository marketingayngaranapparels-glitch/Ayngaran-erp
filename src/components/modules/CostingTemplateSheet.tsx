import React from 'react';
import { Plus, Trash2, Sparkles, Calculator } from 'lucide-react';
import {
  computeCostingTemplate,
  CostingTemplateData,
  createBlankCostingTemplate,
  createSampleCostingTemplate,
} from '../../lib/costing-template.ts';

interface Props {
  data: CostingTemplateData;
  onChange?: (next: CostingTemplateData) => void;
  readonly?: boolean;
  onLoadSample?: () => void;
}

const cellInput =
  'w-full bg-transparent text-inherit font-inherit outline-none px-1 py-0.5 text-right tabular-nums focus:bg-white focus:ring-1 focus:ring-[#0F766E] rounded-xs';
const cellLabelInput =
  'w-full bg-transparent text-inherit font-inherit outline-none px-1 py-0.5 text-left focus:bg-white focus:ring-1 focus:ring-[#0F766E] rounded-xs';

function numVal(v: string): number {
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function CostingTemplateSheet({ data, onChange, readonly = false }: Props) {
  const calc = computeCostingTemplate(data);
  const editable = !readonly && Boolean(onChange);

  const update = (patch: Partial<CostingTemplateData>) => {
    if (!onChange) return;
    onChange({ ...data, ...patch, enabled: true });
  };

  const applyBlendToYarnTop = () => {
    update({ yarnTop: Math.floor(calc.blendTotalRate) });
  };

  const addTrimRow = () => {
    update({ trimsRows: [...data.trimsRows, { label: '', rate: 0 }] });
  };

  const addCmtRow = () => {
    update({ cmtRows: [...data.cmtRows, { label: '', top: 0, bottom: 0 }] });
  };

  const addProcessRow = () => {
    update({ processRows: [...data.processRows, { label: '', top: 0, bottom: 0 }] });
  };

  const fmt0 = (v: number) => Math.round(v).toLocaleString('en-IN');
  const fmt2 = (v: number) => Number(v || 0).toFixed(2);
  const fmtSmart = (v: number) => {
    const n = Number(v || 0);
    return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
  };

  return (
    <div className="space-y-2.5">
      {editable && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs">
          <div className="flex items-center gap-2 text-slate-700 font-medium">
            <Calculator className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>Exact Costing Sheet Format — click any white cell to edit; yellow cells auto-calculate.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange?.(createSampleCostingTemplate())}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-[#0F223D] flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3 text-[#0F766E]" /> Load Sample
            </button>
            <button
              type="button"
              onClick={() => onChange?.(createBlankCostingTemplate(data.qtyTop || 500))}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-600 cursor-pointer"
            >
              Clear Numbers
            </button>
          </div>
        </div>
      )}

      {/* Printable Excel-style Sheet Wrapper */}
      <div className="bg-white border border-slate-300 rounded-md p-3 overflow-x-auto shadow-xs font-sans text-[12px] text-slate-900">
        <div className="min-w-[820px] space-y-3">
          {/* ===== TOP HEADER ROW ===== */}
          <div className="flex flex-wrap items-center gap-3 pb-2 border-b border-slate-200">
            <div className="w-[105px] shrink-0">
              {editable ? (
                <input
                  className="w-full text-[12px] font-bold text-slate-900 border-b border-dashed border-slate-300 focus:border-[#0F766E] outline-none bg-transparent py-0.5"
                  value={data.sheetDate}
                  onChange={(e) => update({ sheetDate: e.target.value })}
                  placeholder="DD-MM-YYYY"
                />
              ) : (
                <span className="font-bold text-slate-900">{data.sheetDate}</span>
              )}
            </div>

            <div className="w-[82px] shrink-0">
              {editable ? (
                <input
                  className="w-full text-[13px] font-bold text-[#FF00AA] text-center border-b border-dashed border-slate-300 focus:border-[#0F766E] outline-none bg-transparent py-0.5"
                  value={data.styleLabel}
                  onChange={(e) => update({ styleLabel: e.target.value })}
                  placeholder="Style"
                />
              ) : (
                <span className="font-bold text-[#FF00AA] text-[13px]">{data.styleLabel}</span>
              )}
            </div>

            <div className="flex-1 min-w-[260px] flex flex-wrap items-center gap-2">
              {editable ? (
                <>
                  <input
                    className="w-44 text-[13px] font-bold text-[#0000CC] uppercase border-b border-dashed border-slate-300 focus:border-[#0F766E] outline-none bg-transparent py-0.5"
                    value={data.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder="MENS T SHIRT"
                  />
                  <input
                    className="flex-1 min-w-[160px] text-[12px] font-semibold text-slate-900 border-b border-dashed border-slate-300 focus:border-[#0F766E] outline-none bg-transparent py-0.5"
                    value={data.fabricSpec}
                    onChange={(e) => update({ fabricSpec: e.target.value })}
                    placeholder="240 GSM, TERRY, 100% COTTON"
                  />
                </>
              ) : (
                <div className="flex items-baseline gap-2">
                  <span className="text-[13px] font-bold text-[#0000CC] uppercase">{data.description || 'STYLE'}</span>
                  <span className="text-[12px] font-semibold text-slate-900">{data.fabricSpec}</span>
                </div>
              )}
            </div>

            <div className="w-[150px] shrink-0">
              {editable ? (
                <input
                  className="w-full text-[13px] font-bold text-[#0000CC] text-right border-b border-dashed border-slate-300 focus:border-[#0F766E] outline-none bg-transparent py-0.5"
                  value={data.sizeRange}
                  onChange={(e) => update({ sizeRange: e.target.value })}
                  placeholder="Size S to 3XL"
                />
              ) : (
                <div className="text-[13px] font-bold text-[#0000CC] text-right">{data.sizeRange}</div>
              )}
            </div>
          </div>

          {/* ===== MAIN 4-COLUMN EXCEL GRID ===== */}
          <div className="grid grid-cols-12 gap-3 items-start">
            {/* ==================== BLOCK 1: SUMMARY / US$ / RATE ==================== */}
            <div className="col-span-3 space-y-4">
              <table className="w-full border-collapse text-[12px]">
                <tbody>
                  {/* US$ | Exch Rate | FOB USD | Box */}
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-0.5 font-bold text-[#FF0066] w-[42%]">US$</td>
                    <td className="px-1 py-0.5 text-right font-semibold text-[#0000CC] w-[22%]">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={cellInput}
                          value={data.exchangeRate}
                          onChange={(e) => update({ exchangeRate: numVal(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.exchangeRate)
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] border border-slate-900 w-[26%] tabular-nums">
                      {fmt2(calc.fobUsd)}
                    </td>
                    <td className="px-1 py-0.5 border border-slate-900 w-[10%]" />
                  </tr>

                  {/* RATE */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-0.5 font-bold text-[#0000CC]">RATE</td>
                    <td />
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] bg-[#FFFF00] tabular-nums">
                      {fmt0(calc.rateInr)}
                    </td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* comm2+1 */}
                  <tr className="bg-[#D9EAD3]/80">
                    <td className="px-1.5 py-0.5 text-slate-900">comm2+1</td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums focus:bg-white rounded-xs"
                            value={data.commPct}
                            onChange={(e) => update({ commPct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.commPct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.commAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* Margin */}
                  <tr className="bg-[#D9EAD3]/80">
                    <td className="px-1.5 py-0.5 text-slate-900">Margin</td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums focus:bg-white rounded-xs"
                            value={data.marginPct}
                            onChange={(e) => update({ marginPct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.marginPct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.marginAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* O/H exp */}
                  <tr className="bg-[#D9EAD3]/80">
                    <td className="px-1.5 py-0.5 text-slate-900">O/H exp</td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums focus:bg-white rounded-xs"
                            value={data.ohPct}
                            onChange={(e) => update({ ohPct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.ohPct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.ohAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* Rej+Sample */}
                  <tr className="bg-[#D9EAD3]/80">
                    <td className="px-1.5 py-0.5 text-slate-900">Rej+Sample</td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums focus:bg-white rounded-xs"
                            value={data.rejSamplePct}
                            onChange={(e) => update({ rejSamplePct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.rejSamplePct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.rejSampleAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* total */}
                  <tr className="bg-[#D9EAD3]">
                    <td className="px-1.5 py-0.5 font-bold text-slate-900">total</td>
                    <td />
                    <td className="px-1.5 py-0.5 text-right font-bold bg-[#FFFF00] tabular-nums">{fmt0(calc.baseTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* FAB / CMT / TRIMS (auto-linked yellow) */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-0.5 font-medium">FAB</td>
                    <td />
                    <td className="px-1.5 py-0.5 text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.fabTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-0.5 font-medium">CMT</td>
                    <td />
                    <td className="px-1.5 py-0.5 text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.cmtTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-0.5 font-medium">TRIMS</td>
                    <td />
                    <td className="px-1.5 py-0.5 text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.trimsTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* fob */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-0.5">fob</td>
                    <td className="px-1 py-0.5 text-right text-[10px] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.01"
                          className={cellInput}
                          value={data.fobPct}
                          onChange={(e) => {
                            const p = numVal(e.target.value);
                            const autoAmt = Math.round(calc.fabTotal * p);
                            update({ fobPct: p, fobAmount: autoAmt });
                          }}
                        />
                      ) : (
                        fmt2(data.fobPct)
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={cellInput}
                          value={data.fobAmount}
                          onChange={(e) => update({ fobAmount: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.fobAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* TESTING */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-0.5">TESTING</td>
                    <td className="px-1 py-0.5 text-right text-[10px] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.01"
                          className={cellInput}
                          value={data.testingPct}
                          onChange={(e) => update({ testingPct: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt2(data.testingPct)
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={cellInput}
                          value={data.testingAmount}
                          onChange={(e) => update({ testingAmount: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.testingAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* PRINT x2 */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1 py-0.5" colSpan={2}>
                      {editable ? (
                        <input
                          className={cellLabelInput}
                          value={data.printLabel}
                          onChange={(e) => update({ printLabel: e.target.value })}
                        />
                      ) : (
                        data.printLabel
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={cellInput}
                          value={data.printAmount}
                          onChange={(e) => update({ printAmount: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.printAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* emb */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1 py-0.5" colSpan={2}>
                      {editable ? (
                        <input
                          className={cellLabelInput}
                          value={data.embLabel}
                          onChange={(e) => update({ embLabel: e.target.value })}
                        />
                      ) : (
                        data.embLabel
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={cellInput}
                          value={data.embAmount}
                          onChange={(e) => update({ embAmount: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.embAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* x extra 1 */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1 py-0.5" colSpan={2}>
                      {editable ? (
                        <input
                          className={cellLabelInput}
                          value={data.extra1Label}
                          onChange={(e) => update({ extra1Label: e.target.value })}
                        />
                      ) : (
                        data.extra1Label
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={cellInput}
                          value={data.extra1Amount || ''}
                          placeholder=""
                          onChange={(e) => update({ extra1Amount: numVal(e.target.value) })}
                        />
                      ) : data.extra1Amount ? (
                        fmtSmart(data.extra1Amount)
                      ) : (
                        ''
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* x extra 2 */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1 py-0.5" colSpan={2}>
                      {editable ? (
                        <input
                          className={cellLabelInput}
                          value={data.extra2Label}
                          onChange={(e) => update({ extra2Label: e.target.value })}
                        />
                      ) : (
                        data.extra2Label
                      )}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={cellInput}
                          value={data.extra2Amount || ''}
                          placeholder=""
                          onChange={(e) => update({ extra2Amount: numVal(e.target.value) })}
                        />
                      ) : data.extra2Amount ? (
                        fmtSmart(data.extra2Amount)
                      ) : (
                        ''
                      )}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>

              {/* diff / target */}
              <table className="w-full border-collapse text-[12px]">
                <tbody>
                  <tr>
                    <td className="px-2 py-0.5 text-right text-slate-800 w-1/2">diff</td>
                    <td
                      className={`px-2 py-0.5 text-right font-semibold tabular-nums ${
                        calc.diffUsd < 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {fmt2(calc.diffUsd)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-0.5 text-right text-slate-800">target</td>
                    <td className="px-2 py-0.5 text-right font-semibold tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.01"
                          className={`${cellInput} border-b border-dashed border-slate-300`}
                          value={data.targetUsd}
                          onChange={(e) => update({ targetUsd: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt2(data.targetUsd)
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* ==================== BLOCK 2: FABRIC PROCESS + YARN BLEND ==================== */}
            <div className="col-span-3 space-y-3">
              <table className="w-full border-collapse text-[11.5px]">
                <thead>
                  <tr>
                    <th className="w-[44%]" />
                    <th className="px-1 py-0.5 text-right font-semibold text-[#0000CC] w-[28%]">Top</th>
                    <th className="px-1 py-0.5 text-right font-semibold text-[#0000CC] w-[28%]">bottom</th>
                  </tr>
                  <tr>
                    <th />
                    <th />
                    <th className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] bg-[#FFFF00] tabular-nums">
                      {fmt0(calc.fabTotal)}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-0.5 font-semibold text-[#0000CC]">cost/pc</td>
                    <td className="px-1.5 py-0.5 text-right font-semibold text-[#0000CC] tabular-nums">
                      {fmt0(calc.topCostPerPc)}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-semibold text-[#0000CC] tabular-nums">
                      {fmt0(calc.bottomCostPerPc)}
                    </td>
                  </tr>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-0.5 text-[10px] font-medium text-[#FF00AA]">consumption</td>
                    <td className="px-1.5 py-0.5 text-right font-semibold text-[#FF00AA] tabular-nums">
                      {fmt0(calc.topConsumption)}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-semibold text-[#FF00AA] tabular-nums">
                      {fmt0(calc.bottomConsumption)}
                    </td>
                  </tr>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-0.5 font-semibold text-[#0000CC]">fab cost</td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.topFabCost)}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.bottomFabCost)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-1.5 py-0.5 text-slate-900">loss</td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums border-b border-dashed border-slate-200 focus:border-[#0F766E]"
                            value={data.topLossPct}
                            onChange={(e) => update({ topLossPct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.topLossPct)}%`
                      )}
                    </td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums border-b border-dashed border-slate-200 focus:border-[#0F766E]"
                            value={data.bottomLossPct}
                            onChange={(e) => update({ bottomLossPct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.bottomLossPct)}%`
                      )}
                    </td>
                  </tr>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-0.5 font-bold text-slate-900">tot</td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-slate-900 tabular-nums">{fmt0(calc.topTot)}</td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-slate-900 tabular-nums">{fmt0(calc.bottomTot)}</td>
                  </tr>

                  {/* Yarn base row */}
                  <tr>
                    <td className="px-1 py-0.5">
                      {editable ? (
                        <input
                          className={`${cellLabelInput} border-b border-dashed border-slate-200`}
                          value={data.yarnLabel}
                          onChange={(e) => update({ yarnLabel: e.target.value })}
                        />
                      ) : (
                        data.yarnLabel
                      )}
                    </td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={`${cellInput} border-b border-dashed border-slate-200`}
                          value={data.yarnTop}
                          onChange={(e) => update({ yarnTop: numVal(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.yarnTop)
                      )}
                    </td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={`${cellInput} border-b border-dashed border-slate-200`}
                          value={data.yarnBottom}
                          onChange={(e) => update({ yarnBottom: numVal(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.yarnBottom)
                      )}
                    </td>
                  </tr>

                  {/* Process rows */}
                  {data.processRows.map((row, idx) => (
                    <tr key={idx} className="group hover:bg-slate-50">
                      <td className="px-1 py-0.5 flex items-center gap-0.5">
                        {editable ? (
                          <>
                            <input
                              className={`${cellLabelInput} border-b border-dashed border-transparent focus:border-[#0F766E]`}
                              value={row.label}
                              onChange={(e) =>
                                update({
                                  processRows: data.processRows.map((r, i) =>
                                    i === idx ? { ...r, label: e.target.value } : r,
                                  ),
                                })
                              }
                            />
                            {data.processRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  update({ processRows: data.processRows.filter((_, i) => i !== idx) })
                                }
                                className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-rose-600 cursor-pointer shrink-0"
                                title="Remove row"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </>
                        ) : (
                          row.label
                        )}
                      </td>
                      <td className="px-1 py-0.5 text-right tabular-nums">
                        {editable ? (
                          <input
                            type="number"
                            step="0.01"
                            className={`${cellInput} border-b border-dashed border-slate-200`}
                            value={row.top}
                            onChange={(e) =>
                              update({
                                processRows: data.processRows.map((r, i) =>
                                  i === idx ? { ...r, top: numVal(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          fmtSmart(row.top)
                        )}
                      </td>
                      <td className="px-1 py-0.5 text-right tabular-nums">
                        {editable ? (
                          <input
                            type="number"
                            step="0.01"
                            className={`${cellInput} border-b border-dashed border-slate-200`}
                            value={row.bottom}
                            onChange={(e) =>
                              update({
                                processRows: data.processRows.map((r, i) =>
                                  i === idx ? { ...r, bottom: numVal(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          fmtSmart(row.bottom)
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {editable && (
                <button
                  type="button"
                  onClick={addProcessRow}
                  className="text-[10px] font-medium text-[#0F766E] hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" /> Add process
                </button>
              )}

              {/* Yarn Blend Mini-Table */}
              <div className="pt-2">
                <table className="w-full border-collapse text-[11px]">
                  <tbody>
                    {data.yarnBlend.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-1 py-0.5 w-[24%]">
                          {editable ? (
                            <input
                              className={`${cellLabelInput} border-b border-dashed border-slate-200`}
                              value={row.count}
                              onChange={(e) =>
                                update({
                                  yarnBlend: data.yarnBlend.map((r, i) =>
                                    i === idx ? { ...r, count: e.target.value } : r,
                                  ),
                                })
                              }
                            />
                          ) : (
                            row.count
                          )}
                        </td>
                        <td className="px-1 py-0.5 text-right w-[24%] tabular-nums">
                          {editable ? (
                            <div className="flex items-center justify-end">
                              <input
                                type="number"
                                className="w-9 bg-transparent outline-none text-right tabular-nums border-b border-dashed border-slate-200"
                                value={row.pct}
                                onChange={(e) =>
                                  update({
                                    yarnBlend: data.yarnBlend.map((r, i) =>
                                      i === idx ? { ...r, pct: numVal(e.target.value) } : r,
                                    ),
                                  })
                                }
                              />
                              <span>%</span>
                            </div>
                          ) : (
                            `${fmtSmart(row.pct)}%`
                          )}
                        </td>
                        <td className="px-1 py-0.5 text-right w-[24%] tabular-nums">
                          {editable ? (
                            <input
                              type="number"
                              step="0.5"
                              className={`${cellInput} border-b border-dashed border-slate-200`}
                              value={row.rate}
                              onChange={(e) =>
                                update({
                                  yarnBlend: data.yarnBlend.map((r, i) =>
                                    i === idx ? { ...r, rate: numVal(e.target.value) } : r,
                                  ),
                                })
                              }
                            />
                          ) : (
                            fmtSmart(row.rate)
                          )}
                        </td>
                        <td className="px-1 py-0.5 text-right font-medium w-[28%] tabular-nums">
                          {calc.blendLines[idx]?.contribution.toFixed(1) ?? '0.0'}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t border-slate-200">
                      <td colSpan={3} className="px-1 py-0.5">
                        {editable && (
                          <button
                            type="button"
                            onClick={applyBlendToYarnTop}
                            className="text-[10px] text-[#0F766E] hover:underline font-medium cursor-pointer"
                          >
                            Apply to Top yarn
                          </button>
                        )}
                      </td>
                      <td className="px-1 py-0.5 text-right font-bold text-slate-900 tabular-nums">
                        {calc.blendTotalRate.toFixed(1)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* ==================== BLOCK 3: MEASUREMENTS, CONSUMPTION & WT. KGS ==================== */}
            <div className="col-span-3 space-y-2">
              <table className="w-full border-collapse text-[11.5px]">
                <thead>
                  <tr>
                    <th className="w-[40%]" />
                    <th className="px-1 py-0.5 text-right font-semibold text-[#0000CC] w-[20%]">Top</th>
                    <th className="px-1 py-0.5 text-right font-semibold text-[#0000CC] w-[20%]">bottom</th>
                    <th className="w-[20%]" />
                  </tr>
                </thead>
                <tbody>
                  {/* Measurements W, L, AH, SL */}
                  {data.measureRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-1.5 py-0.5 text-slate-900">{row.label}</td>
                      <td className="px-1 py-0.5 text-right tabular-nums">
                        {editable ? (
                          <input
                            type="number"
                            step="0.5"
                            className={`${cellInput} border-b border-dashed border-slate-200`}
                            value={row.top}
                            onChange={(e) =>
                              update({
                                measureRows: data.measureRows.map((r, i) =>
                                  i === idx ? { ...r, top: numVal(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          fmtSmart(row.top)
                        )}
                      </td>
                      <td className="px-1 py-0.5 text-right tabular-nums">
                        {editable ? (
                          <input
                            type="number"
                            step="0.5"
                            className={`${cellInput} border-b border-dashed border-slate-200`}
                            value={row.bottom}
                            onChange={(e) =>
                              update({
                                measureRows: data.measureRows.map((r, i) =>
                                  i === idx ? { ...r, bottom: numVal(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          fmtSmart(row.bottom)
                        )}
                      </td>
                      <td />
                    </tr>
                  ))}

                  {/* GSM */}
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-0.5 font-semibold text-[#FF00AA]">GSM</td>
                    <td className="px-1 py-0.5 text-right font-semibold text-[#FF00AA] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          className={cellInput}
                          value={data.topGsm}
                          onChange={(e) => update({ topGsm: numVal(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.topGsm)
                      )}
                    </td>
                    <td className="px-1 py-0.5 text-right font-semibold text-[#FF00AA] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          className={cellInput}
                          value={data.bottomGsm}
                          onChange={(e) => update({ bottomGsm: numVal(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.bottomGsm)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* consumption heading */}
                  <tr>
                    <td colSpan={4} className="px-1.5 pt-1 pb-0.5 font-semibold text-[#0000CC] underline">
                      consumption
                    </td>
                  </tr>

                  {/* consumption total */}
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-0.5 text-[10px] font-bold text-[#0000CC]">consumption</td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.topConsumption)}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.bottomConsumption)}
                    </td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.totalConsumption)}
                    </td>
                  </tr>

                  {/* Body / Slv / N Rib / Seri / Pocket */}
                  {data.consumptionRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-1.5 py-0.5 text-slate-900">{row.label}</td>
                      <td
                        className={`px-1 py-0.5 text-right tabular-nums ${row.highlightYellow ? 'bg-[#FFFF00]' : ''}`}
                      >
                        {editable ? (
                          <input
                            type="number"
                            step="1"
                            className={`${cellInput} border-b border-dashed border-slate-200`}
                            value={row.top || ''}
                            placeholder="0"
                            onChange={(e) =>
                              update({
                                consumptionRows: data.consumptionRows.map((r, i) =>
                                  i === idx ? { ...r, top: numVal(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : row.highlightYellow || row.top ? (
                          fmtSmart(row.top)
                        ) : (
                          ''
                        )}
                      </td>
                      <td
                        className={`px-1 py-0.5 text-right tabular-nums ${row.highlightYellow ? 'bg-[#FFFF00]' : ''}`}
                      >
                        {editable ? (
                          <input
                            type="number"
                            step="1"
                            className={`${cellInput} border-b border-dashed border-slate-200`}
                            value={row.bottom || ''}
                            placeholder="0"
                            onChange={(e) =>
                              update({
                                consumptionRows: data.consumptionRows.map((r, i) =>
                                  i === idx ? { ...r, bottom: numVal(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : row.highlightYellow || row.bottom ? (
                          fmtSmart(row.bottom)
                        ) : (
                          ''
                        )}
                      </td>
                      <td />
                    </tr>
                  ))}

                  <tr>
                    <td colSpan={4} className="h-3" />
                  </tr>

                  {/* Qty-pcs */}
                  <tr>
                    <td className="px-1.5 py-0.5 text-slate-900">Qty-pcs</td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          className={`${cellInput} border-b border-dashed border-slate-200`}
                          value={data.qtyTop}
                          onChange={(e) => update({ qtyTop: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.qtyTop)
                      )}
                    </td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          className={`${cellInput} border-b border-dashed border-slate-200`}
                          value={data.qtyBottom}
                          onChange={(e) => update({ qtyBottom: numVal(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.qtyBottom)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* excess */}
                  <tr>
                    <td className="px-1.5 py-0.5 text-slate-900">excess</td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-8 bg-transparent outline-none text-right tabular-nums border-b border-dashed border-slate-200"
                            value={data.excessTopPct}
                            onChange={(e) => update({ excessTopPct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.excessTopPct)}%`
                      )}
                    </td>
                    <td className="px-1 py-0.5 text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-8 bg-transparent outline-none text-right tabular-nums border-b border-dashed border-slate-200"
                            value={data.excessBottomPct}
                            onChange={(e) => update({ excessBottomPct: numVal(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.excessBottomPct)}%`
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* kgs */}
                  <tr>
                    <td className="px-1.5 py-0.5 text-slate-900">kgs</td>
                    <td className="px-1.5 py-0.5 text-right tabular-nums">{fmt0(calc.qtyKgsTop)}</td>
                    <td className="px-1.5 py-0.5 text-right tabular-nums">{fmt0(calc.qtyKgsBottom)}</td>
                    <td className="px-1.5 py-0.5 text-right font-semibold tabular-nums">{fmt0(calc.qtyKgsTotal)}</td>
                  </tr>

                  {/* loss % (linked from Fabric block) */}
                  <tr>
                    <td className="px-1.5 py-0.5 text-slate-900">loss</td>
                    <td className="px-1.5 py-0.5 text-right tabular-nums">{fmtSmart(data.topLossPct)}%</td>
                    <td className="px-1.5 py-0.5 text-right tabular-nums">{fmtSmart(data.bottomLossPct)}%</td>
                    <td />
                  </tr>

                  {/* loss kgs */}
                  <tr>
                    <td className="px-1.5 py-0.5 text-slate-900">loss</td>
                    <td className="px-1.5 py-0.5 text-right tabular-nums">{fmt0(calc.lossKgsTop)}</td>
                    <td className="px-1.5 py-0.5 text-right tabular-nums">{fmt0(calc.lossKgsBottom)}</td>
                    <td />
                  </tr>

                  {/* Wt. kgs */}
                  <tr>
                    <td className="px-1.5 py-0.5 font-bold text-slate-900">Wt. kgs</td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#FF00AA] tabular-nums">{fmt0(calc.wtKgsTop)}</td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#FF00AA] tabular-nums">{fmt0(calc.wtKgsBottom)}</td>
                    <td className="px-1.5 py-0.5 text-right font-bold text-[#FF00AA] tabular-nums">{fmt0(calc.wtKgsTotal)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* ==================== BLOCK 4: TRIMS & CMT ==================== */}
            <div className="col-span-3 space-y-3">
              {/* 4A. TRIMS */}
              <div>
                <table className="w-full border-collapse text-[11.5px]">
                  <thead>
                    <tr className="bg-[#FFFF00]">
                      <th className="px-1.5 py-0.5 text-left font-bold text-[#0000CC]">trims</th>
                      <th className="px-1.5 py-0.5 text-right font-bold text-[#0000CC] tabular-nums">
                        {fmtSmart(calc.trimsTotal)}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.trimsRows.map((row, idx) => (
                      <tr key={idx} className="group hover:bg-slate-50">
                        <td className="px-1 py-0.5 flex items-center gap-0.5">
                          {editable ? (
                            <>
                              <input
                                className={`${cellLabelInput} border-b border-dashed border-transparent focus:border-[#0F766E]`}
                                value={row.label}
                                placeholder="Trim item"
                                onChange={(e) =>
                                  update({
                                    trimsRows: data.trimsRows.map((r, i) =>
                                      i === idx ? { ...r, label: e.target.value } : r,
                                    ),
                                  })
                                }
                              />
                              {data.trimsRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    update({ trimsRows: data.trimsRows.filter((_, i) => i !== idx) })
                                  }
                                  className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-rose-600 cursor-pointer shrink-0"
                                  title="Remove trim"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </>
                          ) : (
                            row.label
                          )}
                        </td>
                        <td className="px-1 py-0.5 text-right tabular-nums w-[36%]">
                          {editable ? (
                            <input
                              type="number"
                              step="0.1"
                              className={`${cellInput} border-b border-dashed border-slate-200`}
                              value={row.rate}
                              onChange={(e) =>
                                update({
                                  trimsRows: data.trimsRows.map((r, i) =>
                                    i === idx ? { ...r, rate: numVal(e.target.value) } : r,
                                  ),
                                })
                              }
                            />
                          ) : (
                            fmtSmart(row.rate)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {editable && (
                  <button
                    type="button"
                    onClick={addTrimRow}
                    className="mt-1 text-[10px] font-medium text-[#0F766E] hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" /> Add trim
                  </button>
                )}
              </div>

              {/* 4B. CMT */}
              <div>
                <table className="w-full border-collapse text-[11.5px]">
                  <thead>
                    <tr>
                      <th className="w-[46%]" />
                      <th className="px-1 py-0.5 text-right font-semibold text-[#0000CC] w-[27%]">Top</th>
                      <th className="px-1 py-0.5 text-right font-semibold text-[#0000CC] w-[27%]">bottom</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cmtRows.map((row, idx) => (
                      <tr key={idx} className="group hover:bg-slate-50">
                        <td className="px-1 py-0.5 flex items-center gap-0.5">
                          {editable ? (
                            <>
                              <input
                                className={`${cellLabelInput} border-b border-dashed border-transparent focus:border-[#0F766E]`}
                                value={row.label}
                                placeholder="CMT stage"
                                onChange={(e) =>
                                  update({
                                    cmtRows: data.cmtRows.map((r, i) =>
                                      i === idx ? { ...r, label: e.target.value } : r,
                                    ),
                                  })
                                }
                              />
                              {data.cmtRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    update({ cmtRows: data.cmtRows.filter((_, i) => i !== idx) })
                                  }
                                  className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-rose-600 cursor-pointer shrink-0"
                                  title="Remove CMT row"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </>
                          ) : (
                            row.label
                          )}
                        </td>
                        <td className="px-1 py-0.5 text-right tabular-nums">
                          {editable ? (
                            <input
                              type="number"
                              step="0.1"
                              className={`${cellInput} border-b border-dashed border-slate-200`}
                              value={row.top}
                              onChange={(e) =>
                                update({
                                  cmtRows: data.cmtRows.map((r, i) =>
                                    i === idx ? { ...r, top: numVal(e.target.value) } : r,
                                  ),
                                })
                              }
                            />
                          ) : (
                            fmtSmart(row.top)
                          )}
                        </td>
                        <td className="px-1 py-0.5 text-right tabular-nums">
                          {editable ? (
                            <input
                              type="number"
                              step="0.1"
                              className={`${cellInput} border-b border-dashed border-slate-200`}
                              value={row.bottom}
                              onChange={(e) =>
                                update({
                                  cmtRows: data.cmtRows.map((r, i) =>
                                    i === idx ? { ...r, bottom: numVal(e.target.value) } : r,
                                  ),
                                })
                              }
                            />
                          ) : (
                            fmtSmart(row.bottom)
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[#FFFF00] border-t border-slate-900">
                      <td />
                      <td className="px-1.5 py-0.5 text-right font-semibold tabular-nums">{fmtSmart(calc.cmtTopTotal)}</td>
                      <td className="px-1.5 py-0.5 text-right font-semibold tabular-nums">{fmtSmart(calc.cmtBottomTotal)}</td>
                    </tr>
                    <tr className="bg-[#FFFF00] border-t border-slate-900">
                      <td colSpan={3} className="px-1.5 py-0.5 text-center font-bold tabular-nums">
                        {fmtSmart(calc.cmtTotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                {editable && (
                  <button
                    type="button"
                    onClick={addCmtRow}
                    className="mt-1 text-[10px] font-medium text-[#0F766E] hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" /> Add CMT stage
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
