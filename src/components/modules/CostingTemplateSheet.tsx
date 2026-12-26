import React from 'react';
import { Plus, Trash2, Sparkles, RotateCcw } from 'lucide-react';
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
}

const numInput =
  'w-full bg-transparent text-inherit font-inherit outline-none px-1 py-[2px] text-right tabular-nums hover:bg-white/70 focus:bg-white focus:ring-1 focus:ring-[#0F766E] transition-colors';
const lblInput =
  'w-full bg-transparent text-inherit font-inherit outline-none px-1 py-[2px] text-left hover:bg-white/70 focus:bg-white focus:ring-1 focus:ring-[#0F766E] transition-colors';

function parseNum(v: string): number {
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

  const fmt0 = (v: number) => Math.round(v).toLocaleString('en-IN');
  const fmt2 = (v: number) => Number(v || 0).toFixed(2);
  const fmtSmart = (v: number) => {
    const n = Number(v || 0);
    return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
  };

  const gridBorder = 'border border-slate-200/80';

  return (
    <div className="space-y-2">
      {/* Subtle Excel Sheet Action Toolbar (edit mode only) */}
      {editable && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 text-[11px]">
          <span className="text-slate-600">
            Click any cell to edit labels or values · <span className="font-semibold bg-[#FFFF00] px-1 text-slate-900">Yellow</span> cells auto-calculate · Tab moves cell to cell
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChange?.(createSampleCostingTemplate())}
              className="px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 font-medium text-[#0F223D] flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3 text-[#0F766E]" /> Load Sample
            </button>
            <button
              type="button"
              onClick={() => onChange?.(createBlankCostingTemplate(data.qtyTop || 500))}
              className="px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 font-medium text-slate-600 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Blank Sheet
            </button>
          </div>
        </div>
      )}

      {/* Exact 4-Block Excel Costing Sheet */}
      <div className="bg-white border-2 border-slate-300 rounded-sm p-3 overflow-x-auto text-[12px] text-slate-900 shadow-xs leading-tight">
        <div className="min-w-[880px] space-y-2.5">
          {/* ==================== TOP HEADER ROW ==================== */}
          <div className="grid grid-cols-12 gap-2 items-center pb-1.5 border-b border-slate-300">
            <div className="col-span-2 flex items-center gap-2">
              {editable ? (
                <input
                  aria-label="Sheet Date"
                  className="w-24 text-[12.5px] font-bold text-slate-900 border border-transparent hover:border-slate-300 focus:border-[#0F766E] focus:bg-white outline-none px-1 py-0.5"
                  value={data.sheetDate}
                  onChange={(e) => update({ sheetDate: e.target.value })}
                  placeholder="DD-MM-YYYY"
                />
              ) : (
                <span className="text-[12.5px] font-bold text-slate-900 px-1">{data.sheetDate}</span>
              )}
              {editable ? (
                <input
                  aria-label="Style Label"
                  className="w-16 text-[13px] font-bold text-[#FF00AA] text-center border border-transparent hover:border-slate-300 focus:border-[#0F766E] focus:bg-white outline-none px-1 py-0.5"
                  value={data.styleLabel}
                  onChange={(e) => update({ styleLabel: e.target.value })}
                  placeholder="Style"
                />
              ) : (
                <span className="text-[13px] font-bold text-[#FF00AA]">{data.styleLabel}</span>
              )}
            </div>

            <div className="col-span-7 flex items-center gap-2">
              {editable ? (
                <>
                  <input
                    aria-label="Garment Title"
                    className="w-44 text-[13.5px] font-bold text-[#0000CC] uppercase border border-transparent hover:border-slate-300 focus:border-[#0F766E] focus:bg-white outline-none px-1 py-0.5"
                    value={data.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder="MENS T SHIRT"
                  />
                  <input
                    aria-label="Fabric Spec"
                    className="flex-1 text-[12.5px] font-bold text-slate-900 border border-transparent hover:border-slate-300 focus:border-[#0F766E] focus:bg-white outline-none px-1 py-0.5"
                    value={data.fabricSpec}
                    onChange={(e) => update({ fabricSpec: e.target.value })}
                    placeholder="240 GSM, TERRY, 100% COTTON"
                  />
                </>
              ) : (
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[13.5px] font-bold text-[#0000CC] uppercase">{data.description || '—'}</span>
                  <span className="text-[12.5px] font-bold text-slate-900">{data.fabricSpec}</span>
                </div>
              )}
            </div>

            <div className="col-span-3 text-right">
              {editable ? (
                <input
                  aria-label="Size Range"
                  className="w-full text-[13.5px] font-bold text-[#0000CC] text-right border border-transparent hover:border-slate-300 focus:border-[#0F766E] focus:bg-white outline-none px-1 py-0.5"
                  value={data.sizeRange}
                  onChange={(e) => update({ sizeRange: e.target.value })}
                  placeholder="Size S to 3XL"
                />
              ) : (
                <span className="text-[13.5px] font-bold text-[#0000CC]">{data.sizeRange}</span>
              )}
            </div>
          </div>

          {/* ==================== 4-BLOCK SPREADSHEET BODY ==================== */}
          <div className="grid grid-cols-12 gap-4 items-start">
            {/* ========== BLOCK 1: US$ / RATE / SUMMARY ========== */}
            <div className="col-span-3 space-y-5">
              <table className="w-full border-collapse text-[12px]">
                <tbody>
                  {/* US$ | Exch Rate | FOB USD | empty yellow box */}
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-[3px] font-bold text-[#FF0066] w-[42%]">US$</td>
                    <td className="px-0.5 py-[2px] text-right font-bold text-[#0000CC] w-[20%]">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.exchangeRate}
                          onChange={(e) => update({ exchangeRate: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.exchangeRate)
                      )}
                    </td>
                    <td className="px-1.5 py-[3px] text-right font-bold text-[#0000CC] border-[1.5px] border-slate-900 w-[26%] tabular-nums">
                      {fmt2(calc.fobUsd)}
                    </td>
                    <td className="border-[1.5px] border-slate-900 w-[12%]" />
                  </tr>

                  {/* RATE */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-[3px] font-bold text-[#0000CC]">RATE</td>
                    <td />
                    <td className="px-1.5 py-[3px] text-right font-bold text-[#0000CC] bg-[#FFFF00] tabular-nums">
                      {fmt0(calc.rateInr)}
                    </td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* comm2+1 */}
                  <tr className="bg-[#D9EAD3]">
                    <td className="px-1.5 py-[3px] text-slate-900">comm2+1</td>
                    <td className="px-0.5 py-[2px] text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums hover:bg-white/70 focus:bg-white focus:ring-1 focus:ring-[#0F766E]"
                            value={data.commPct}
                            onChange={(e) => update({ commPct: parseNum(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.commPct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-[3px] text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.commAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* Margin */}
                  <tr className="bg-[#D9EAD3]">
                    <td className="px-1.5 py-[3px] text-slate-900">Margin</td>
                    <td className="px-0.5 py-[2px] text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums hover:bg-white/70 focus:bg-white focus:ring-1 focus:ring-[#0F766E]"
                            value={data.marginPct}
                            onChange={(e) => update({ marginPct: parseNum(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.marginPct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-[3px] text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.marginAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* O/H exp */}
                  <tr className="bg-[#D9EAD3]">
                    <td className="px-1.5 py-[3px] text-slate-900">O/H exp</td>
                    <td className="px-0.5 py-[2px] text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums hover:bg-white/70 focus:bg-white focus:ring-1 focus:ring-[#0F766E]"
                            value={data.ohPct}
                            onChange={(e) => update({ ohPct: parseNum(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.ohPct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-[3px] text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.ohAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* Rej+Sample */}
                  <tr className="bg-[#D9EAD3]">
                    <td className="px-1.5 py-[3px] text-slate-900">Rej+Sample</td>
                    <td className="px-0.5 py-[2px] text-right tabular-nums">
                      {editable ? (
                        <div className="flex items-center justify-end">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums hover:bg-white/70 focus:bg-white focus:ring-1 focus:ring-[#0F766E]"
                            value={data.rejSamplePct}
                            onChange={(e) => update({ rejSamplePct: parseNum(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.rejSamplePct)}%`
                      )}
                    </td>
                    <td className="px-1.5 py-[3px] text-right font-semibold bg-[#FFFF00] tabular-nums">{fmt0(calc.rejSampleAmt)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* total */}
                  <tr className="bg-[#D9EAD3]">
                    <td className="px-1.5 py-[3px] font-bold text-slate-900">total</td>
                    <td />
                    <td className="px-1.5 py-[3px] text-right font-bold bg-[#FFFF00] tabular-nums">{fmt0(calc.baseTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* FAB / CMT / TRIMS (linked yellow) */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-[3px] text-slate-900">FAB</td>
                    <td />
                    <td className="px-1.5 py-[3px] text-right font-medium bg-[#FFFF00] tabular-nums">{fmt0(calc.fabTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-[3px] text-slate-900">CMT</td>
                    <td />
                    <td className="px-1.5 py-[3px] text-right font-medium bg-[#FFFF00] tabular-nums">{fmt0(calc.cmtTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-[3px] text-slate-900">TRIMS</td>
                    <td />
                    <td className="px-1.5 py-[3px] text-right font-medium bg-[#FFFF00] tabular-nums">{fmtSmart(calc.trimsTotal)}</td>
                    <td className="bg-[#FFFF00]" />
                  </tr>

                  {/* fob */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-[2px]">fob</td>
                    <td className="px-0.5 py-[2px] text-right text-[10.5px] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.01"
                          className={numInput}
                          value={data.fobPct}
                          onChange={(e) => {
                            const p = parseNum(e.target.value);
                            update({ fobPct: p, fobAmount: Math.round(calc.fabTotal * p) });
                          }}
                        />
                      ) : (
                        fmt2(data.fobPct)
                      )}
                    </td>
                    <td className="px-0.5 py-[2px] text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.fobAmount}
                          onChange={(e) => update({ fobAmount: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.fobAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* TESTING */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-1.5 py-[2px]">TESTING</td>
                    <td className="px-0.5 py-[2px] text-right text-[10.5px] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.01"
                          className={numInput}
                          value={data.testingPct}
                          onChange={(e) => update({ testingPct: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmt2(data.testingPct)
                      )}
                    </td>
                    <td className="px-0.5 py-[2px] text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.testingAmount}
                          onChange={(e) => update({ testingAmount: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.testingAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* PRINT x2 */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-0.5 py-[2px]" colSpan={2}>
                      {editable ? (
                        <input
                          className={lblInput}
                          value={data.printLabel}
                          onChange={(e) => update({ printLabel: e.target.value })}
                        />
                      ) : (
                        <span className="px-1">{data.printLabel}</span>
                      )}
                    </td>
                    <td className="px-0.5 py-[2px] text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.printAmount}
                          onChange={(e) => update({ printAmount: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.printAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* emb */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-0.5 py-[2px]" colSpan={2}>
                      {editable ? (
                        <input
                          className={lblInput}
                          value={data.embLabel}
                          onChange={(e) => update({ embLabel: e.target.value })}
                        />
                      ) : (
                        <span className="px-1">{data.embLabel}</span>
                      )}
                    </td>
                    <td className="px-0.5 py-[2px] text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.embAmount}
                          onChange={(e) => update({ embAmount: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.embAmount)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* x extra 1 */}
                  <tr className="bg-[#CCFFFF]">
                    <td className="px-0.5 py-[2px]" colSpan={2}>
                      {editable ? (
                        <input
                          className={lblInput}
                          value={data.extra1Label}
                          onChange={(e) => update({ extra1Label: e.target.value })}
                        />
                      ) : (
                        <span className="px-1">{data.extra1Label}</span>
                      )}
                    </td>
                    <td className="px-0.5 py-[2px] text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.extra1Amount || ''}
                          onChange={(e) => update({ extra1Amount: parseNum(e.target.value) })}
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
                    <td className="px-0.5 py-[2px]" colSpan={2}>
                      {editable ? (
                        <input
                          className={lblInput}
                          value={data.extra2Label}
                          onChange={(e) => update({ extra2Label: e.target.value })}
                        />
                      ) : (
                        <span className="px-1">{data.extra2Label}</span>
                      )}
                    </td>
                    <td className="px-0.5 py-[2px] text-right font-medium tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.extra2Amount || ''}
                          onChange={(e) => update({ extra2Amount: parseNum(e.target.value) })}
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
                    <td className="px-2 py-0.5 text-right w-1/2">diff</td>
                    <td
                      className={`px-2 py-0.5 text-right font-semibold tabular-nums ${
                        calc.diffUsd < 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {fmt2(calc.diffUsd)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-0.5 text-right">target</td>
                    <td className="px-1 py-0.5 text-right font-semibold tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          step="0.01"
                          className={`${numInput} border border-slate-200 bg-white`}
                          value={data.targetUsd}
                          onChange={(e) => update({ targetUsd: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmt2(data.targetUsd)
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* ========== BLOCK 2: FABRIC PROCESS (Top / bottom) + YARN BLEND ========== */}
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
                    <th className="px-1.5 py-[2px] text-right font-bold text-[#0000CC] bg-[#FFFF00] tabular-nums">
                      {fmt0(calc.fabTotal)}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-[2px] font-semibold text-[#0000CC]">cost/pc</td>
                    <td className="px-1.5 py-[2px] text-right font-semibold text-[#0000CC] tabular-nums">
                      {fmt0(calc.topCostPerPc)}
                    </td>
                    <td className="px-1.5 py-[2px] text-right font-semibold text-[#0000CC] tabular-nums">
                      {fmt0(calc.bottomCostPerPc)}
                    </td>
                  </tr>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-[2px] text-[10px] font-medium text-[#FF00AA]">consumption</td>
                    <td className="px-1.5 py-[2px] text-right font-semibold text-[#FF00AA] tabular-nums">
                      {fmt0(calc.topConsumption)}
                    </td>
                    <td className="px-1.5 py-[2px] text-right font-semibold text-[#FF00AA] tabular-nums">
                      {fmt0(calc.bottomConsumption)}
                    </td>
                  </tr>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-[2px] font-semibold text-[#0000CC]">fab cost</td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.topFabCost)}
                    </td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.bottomFabCost)}
                    </td>
                  </tr>
                  <tr>
                    <td className={`px-1.5 py-[2px] ${editable ? gridBorder : ''}`}>loss</td>
                    <td className={`px-0.5 py-[1px] text-right tabular-nums ${editable ? gridBorder : ''}`}>
                      {editable ? (
                        <div className="flex items-center justify-end pr-0.5">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums focus:bg-white focus:ring-1 focus:ring-[#0F766E]"
                            value={data.topLossPct}
                            onChange={(e) => update({ topLossPct: parseNum(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.topLossPct)}%`
                      )}
                    </td>
                    <td className={`px-0.5 py-[1px] text-right tabular-nums ${editable ? gridBorder : ''}`}>
                      {editable ? (
                        <div className="flex items-center justify-end pr-0.5">
                          <input
                            type="number"
                            step="0.5"
                            className="w-10 bg-transparent outline-none text-right tabular-nums focus:bg-white focus:ring-1 focus:ring-[#0F766E]"
                            value={data.bottomLossPct}
                            onChange={(e) => update({ bottomLossPct: parseNum(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.bottomLossPct)}%`
                      )}
                    </td>
                  </tr>
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-[2px] font-bold">tot</td>
                    <td className="px-1.5 py-[2px] text-right font-bold tabular-nums">{fmt0(calc.topTot)}</td>
                    <td className="px-1.5 py-[2px] text-right font-bold tabular-nums">{fmt0(calc.bottomTot)}</td>
                  </tr>

                  {/* Yarn line */}
                  <tr>
                    <td className={editable ? gridBorder : 'px-1 py-[2px]'}>
                      {editable ? (
                        <input
                          className={lblInput}
                          value={data.yarnLabel}
                          onChange={(e) => update({ yarnLabel: e.target.value })}
                        />
                      ) : (
                        data.yarnLabel
                      )}
                    </td>
                    <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.yarnTop}
                          onChange={(e) => update({ yarnTop: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.yarnTop)
                      )}
                    </td>
                    <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                      {editable ? (
                        <input
                          type="number"
                          step="0.5"
                          className={numInput}
                          value={data.yarnBottom}
                          onChange={(e) => update({ yarnBottom: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.yarnBottom)
                      )}
                    </td>
                  </tr>

                  {/* Process rows (Knitt, H Set, Dyeing, Comp, Aop, Stend, Wash, O/Comp, CPL) */}
                  {data.processRows.map((row, idx) => (
                    <tr key={idx} className="group">
                      <td className={editable ? `${gridBorder} relative` : 'px-1 py-[2px]'}>
                        {editable ? (
                          <div className="flex items-center">
                            <input
                              className={lblInput}
                              value={row.label}
                              placeholder="Process"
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
                                className="opacity-0 group-hover:opacity-100 pr-0.5 text-slate-300 hover:text-rose-600 cursor-pointer shrink-0"
                                title="Remove row"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          row.label
                        )}
                      </td>
                      <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                        {editable ? (
                          <input
                            type="number"
                            step="0.01"
                            className={numInput}
                            value={row.top}
                            onChange={(e) =>
                              update({
                                processRows: data.processRows.map((r, i) =>
                                  i === idx ? { ...r, top: parseNum(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          fmtSmart(row.top)
                        )}
                      </td>
                      <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                        {editable ? (
                          <input
                            type="number"
                            step="0.01"
                            className={numInput}
                            value={row.bottom}
                            onChange={(e) =>
                              update({
                                processRows: data.processRows.map((r, i) =>
                                  i === idx ? { ...r, bottom: parseNum(e.target.value) } : r,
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
                  onClick={() => update({ processRows: [...data.processRows, { label: '', top: 0, bottom: 0 }] })}
                  className="text-[10px] font-medium text-[#0F766E] hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" /> Add fabric process
                </button>
              )}

              {/* Yarn Blend Mini-Table */}
              <div className="pt-2">
                <table className="w-full border-collapse text-[11px]">
                  <tbody>
                    {data.yarnBlend.map((row, idx) => (
                      <tr key={idx}>
                        <td className={`w-[24%] ${editable ? gridBorder : 'px-1 py-[2px]'}`}>
                          {editable ? (
                            <input
                              className={lblInput}
                              value={row.count}
                              placeholder="34s"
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
                        <td className={`w-[24%] text-right tabular-nums ${editable ? gridBorder : 'px-1 py-[2px]'}`}>
                          {editable ? (
                            <div className="flex items-center justify-end pr-0.5">
                              <input
                                type="number"
                                className="w-9 bg-transparent outline-none text-right tabular-nums focus:bg-white"
                                value={row.pct}
                                onChange={(e) =>
                                  update({
                                    yarnBlend: data.yarnBlend.map((r, i) =>
                                      i === idx ? { ...r, pct: parseNum(e.target.value) } : r,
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
                        <td className={`w-[24%] text-right tabular-nums ${editable ? gridBorder : 'px-1 py-[2px]'}`}>
                          {editable ? (
                            <input
                              type="number"
                              step="0.5"
                              className={numInput}
                              value={row.rate}
                              onChange={(e) =>
                                update({
                                  yarnBlend: data.yarnBlend.map((r, i) =>
                                    i === idx ? { ...r, rate: parseNum(e.target.value) } : r,
                                  ),
                                })
                              }
                            />
                          ) : (
                            fmtSmart(row.rate)
                          )}
                        </td>
                        <td className="px-1 py-[2px] text-right font-medium w-[28%] tabular-nums">
                          {calc.blendLines[idx]?.contribution.toFixed(1) ?? '0.0'}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={3} className="px-1 py-[2px]">
                        {editable && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={applyBlendToYarnTop}
                              className="text-[10px] text-[#0F766E] hover:underline font-medium cursor-pointer"
                            >
                              Apply to Top yarn
                            </button>
                            <button
                              type="button"
                              onClick={() => update({ yarnBlend: [...data.yarnBlend, { count: '', pct: 0, rate: 0 }] })}
                              className="text-[10px] text-slate-500 hover:underline cursor-pointer"
                            >
                              + Count
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-1 py-[2px] text-right font-bold tabular-nums border-t border-slate-300">
                        {calc.blendTotalRate.toFixed(1)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* ========== BLOCK 3: MEASUREMENTS, CONSUMPTION & WT. KGS ========== */}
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
                  {/* W, L, AH, SL (editable labels + numbers) */}
                  {data.measureRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className={editable ? gridBorder : 'px-1.5 py-[2px]'}>
                        {editable ? (
                          <input
                            className={lblInput}
                            value={row.label}
                            onChange={(e) =>
                              update({
                                measureRows: data.measureRows.map((r, i) =>
                                  i === idx ? { ...r, label: e.target.value } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          row.label
                        )}
                      </td>
                      <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                        {editable ? (
                          <input
                            type="number"
                            step="0.5"
                            className={numInput}
                            value={row.top}
                            onChange={(e) =>
                              update({
                                measureRows: data.measureRows.map((r, i) =>
                                  i === idx ? { ...r, top: parseNum(e.target.value) } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          fmtSmart(row.top)
                        )}
                      </td>
                      <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                        {editable ? (
                          <input
                            type="number"
                            step="0.5"
                            className={numInput}
                            value={row.bottom}
                            onChange={(e) =>
                              update({
                                measureRows: data.measureRows.map((r, i) =>
                                  i === idx ? { ...r, bottom: parseNum(e.target.value) } : r,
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
                    <td className="px-1.5 py-[2px] font-semibold text-[#FF00AA]">GSM</td>
                    <td className="px-0.5 py-[1px] text-right font-semibold text-[#FF00AA] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          className={numInput}
                          value={data.topGsm}
                          onChange={(e) => update({ topGsm: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.topGsm)
                      )}
                    </td>
                    <td className="px-0.5 py-[1px] text-right font-semibold text-[#FF00AA] tabular-nums">
                      {editable ? (
                        <input
                          type="number"
                          className={numInput}
                          value={data.bottomGsm}
                          onChange={(e) => update({ bottomGsm: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmtSmart(data.bottomGsm)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* consumption heading */}
                  <tr>
                    <td colSpan={4} className="px-1.5 pt-1.5 pb-0.5 font-semibold text-[#0000CC] underline">
                      consumption
                    </td>
                  </tr>

                  {/* consumption total */}
                  <tr className="bg-[#FFFF00]">
                    <td className="px-1.5 py-[2px] text-[10px] font-bold text-[#0000CC]">consumption</td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.topConsumption)}
                    </td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.bottomConsumption)}
                    </td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#0000CC] tabular-nums">
                      {fmt0(calc.totalConsumption)}
                    </td>
                  </tr>

                  {/* Body / Slv / N Rib / Seri / Pocket (editable labels + numbers) */}
                  {data.consumptionRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className={editable ? gridBorder : 'px-1.5 py-[2px]'}>
                        {editable ? (
                          <input
                            className={lblInput}
                            value={row.label}
                            onChange={(e) =>
                              update({
                                consumptionRows: data.consumptionRows.map((r, i) =>
                                  i === idx ? { ...r, label: e.target.value } : r,
                                ),
                              })
                            }
                          />
                        ) : (
                          row.label
                        )}
                      </td>
                      <td
                        className={`${row.highlightYellow ? 'bg-[#FFFF00]' : ''} ${editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}`}
                      >
                        {editable ? (
                          <input
                            type="number"
                            step="1"
                            className={numInput}
                            value={row.top || ''}
                            placeholder="0"
                            onChange={(e) =>
                              update({
                                consumptionRows: data.consumptionRows.map((r, i) =>
                                  i === idx ? { ...r, top: parseNum(e.target.value) } : r,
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
                        className={`${row.highlightYellow ? 'bg-[#FFFF00]' : ''} ${editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}`}
                      >
                        {editable ? (
                          <input
                            type="number"
                            step="1"
                            className={numInput}
                            value={row.bottom || ''}
                            placeholder="0"
                            onChange={(e) =>
                              update({
                                consumptionRows: data.consumptionRows.map((r, i) =>
                                  i === idx ? { ...r, bottom: parseNum(e.target.value) } : r,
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
                    <td className={`px-1.5 py-[2px] ${editable ? gridBorder : ''}`}>Qty-pcs</td>
                    <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                      {editable ? (
                        <input
                          type="number"
                          className={numInput}
                          value={data.qtyTop}
                          onChange={(e) => update({ qtyTop: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.qtyTop)
                      )}
                    </td>
                    <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                      {editable ? (
                        <input
                          type="number"
                          className={numInput}
                          value={data.qtyBottom}
                          onChange={(e) => update({ qtyBottom: parseNum(e.target.value) })}
                        />
                      ) : (
                        fmt0(data.qtyBottom)
                      )}
                    </td>
                    <td />
                  </tr>

                  {/* excess */}
                  <tr>
                    <td className={`px-1.5 py-[2px] ${editable ? gridBorder : ''}`}>excess</td>
                    <td className={editable ? `${gridBorder} text-right tabular-nums` : 'px-1 py-[2px] text-right tabular-nums'}>
                      {editable ? (
                        <div className="flex items-center justify-end pr-0.5">
                          <input
                            type="number"
                            step="0.5"
                            className="w-8 bg-transparent outline-none text-right tabular-nums focus:bg-white"
                            value={data.excessTopPct}
                            onChange={(e) => update({ excessTopPct: parseNum(e.target.value) })}
                          />
                          <span>%</span>
                        </div>
                      ) : (
                        `${fmtSmart(data.excessTopPct)}%`
                      )}
                    </td>
                    <td className={editable ? `${gridBorder} text-right tabular-nums` : 'px-1 py-[2px] text-right tabular-nums'}>
                      {editable ? (
                        <div className="flex items-center justify-end pr-0.5">
                          <input
                            type="number"
                            step="0.5"
                            className="w-8 bg-transparent outline-none text-right tabular-nums focus:bg-white"
                            value={data.excessBottomPct}
                            onChange={(e) => update({ excessBottomPct: parseNum(e.target.value) })}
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
                    <td className="px-1.5 py-[2px]">kgs</td>
                    <td className="px-1.5 py-[2px] text-right tabular-nums">{fmt0(calc.qtyKgsTop)}</td>
                    <td className="px-1.5 py-[2px] text-right tabular-nums">{fmt0(calc.qtyKgsBottom)}</td>
                    <td className="px-1.5 py-[2px] text-right font-semibold tabular-nums">{fmt0(calc.qtyKgsTotal)}</td>
                  </tr>

                  {/* loss % */}
                  <tr>
                    <td className="px-1.5 py-[2px]">loss</td>
                    <td className="px-1.5 py-[2px] text-right tabular-nums">{fmtSmart(data.topLossPct)}%</td>
                    <td className="px-1.5 py-[2px] text-right tabular-nums">{fmtSmart(data.bottomLossPct)}%</td>
                    <td />
                  </tr>

                  {/* loss kgs */}
                  <tr>
                    <td className="px-1.5 py-[2px]">loss</td>
                    <td className="px-1.5 py-[2px] text-right tabular-nums">{fmt0(calc.lossKgsTop)}</td>
                    <td className="px-1.5 py-[2px] text-right tabular-nums">{fmt0(calc.lossKgsBottom)}</td>
                    <td />
                  </tr>

                  {/* Wt. kgs */}
                  <tr>
                    <td className="px-1.5 py-[2px] font-bold">Wt. kgs</td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#FF00AA] tabular-nums">{fmt0(calc.wtKgsTop)}</td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#FF00AA] tabular-nums">{fmt0(calc.wtKgsBottom)}</td>
                    <td className="px-1.5 py-[2px] text-right font-bold text-[#FF00AA] tabular-nums">{fmt0(calc.wtKgsTotal)}</td>
                  </tr>
                </tbody>
              </table>
              {editable && (
                <button
                  type="button"
                  onClick={() => update({ consumptionRows: [...data.consumptionRows, { label: '', top: 0, bottom: 0 }] })}
                  className="text-[10px] font-medium text-[#0F766E] hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" /> Add part
                </button>
              )}
            </div>

            {/* ========== BLOCK 4: TRIMS & CMT ========== */}
            <div className="col-span-3 space-y-3">
              {/* 4A. TRIMS */}
              <div>
                <table className="w-full border-collapse text-[11.5px]">
                  <thead>
                    <tr className="bg-[#FFFF00]">
                      <th className="px-1.5 py-[2px] text-left font-bold text-[#0000CC]">trims</th>
                      <th className="px-1.5 py-[2px] text-right font-bold text-[#0000CC] tabular-nums">
                        {fmtSmart(calc.trimsTotal)}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.trimsRows.map((row, idx) => (
                      <tr key={idx} className="group">
                        <td className={editable ? gridBorder : 'px-1 py-[2px]'}>
                          {editable ? (
                            <div className="flex items-center">
                              <input
                                className={lblInput}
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
                                  className="opacity-0 group-hover:opacity-100 pr-0.5 text-slate-300 hover:text-rose-600 cursor-pointer shrink-0"
                                  title="Remove trim"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                          ) : (
                            row.label
                          )}
                        </td>
                        <td className={`w-[36%] ${editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}`}>
                          {editable ? (
                            <input
                              type="number"
                              step="0.1"
                              className={numInput}
                              value={row.rate}
                              onChange={(e) =>
                                update({
                                  trimsRows: data.trimsRows.map((r, i) =>
                                    i === idx ? { ...r, rate: parseNum(e.target.value) } : r,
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
                    onClick={() => update({ trimsRows: [...data.trimsRows, { label: '', rate: 0 }] })}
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
                      <tr key={idx} className="group">
                        <td className={editable ? gridBorder : 'px-1 py-[2px]'}>
                          {editable ? (
                            <div className="flex items-center">
                              <input
                                className={lblInput}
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
                                  className="opacity-0 group-hover:opacity-100 pr-0.5 text-slate-300 hover:text-rose-600 cursor-pointer shrink-0"
                                  title="Remove CMT stage"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                          ) : (
                            row.label
                          )}
                        </td>
                        <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                          {editable ? (
                            <input
                              type="number"
                              step="0.1"
                              className={numInput}
                              value={row.top}
                              onChange={(e) =>
                                update({
                                  cmtRows: data.cmtRows.map((r, i) =>
                                    i === idx ? { ...r, top: parseNum(e.target.value) } : r,
                                  ),
                                })
                              }
                            />
                          ) : (
                            fmtSmart(row.top)
                          )}
                        </td>
                        <td className={editable ? gridBorder : 'px-1 py-[2px] text-right tabular-nums'}>
                          {editable ? (
                            <input
                              type="number"
                              step="0.1"
                              className={numInput}
                              value={row.bottom}
                              onChange={(e) =>
                                update({
                                  cmtRows: data.cmtRows.map((r, i) =>
                                    i === idx ? { ...r, bottom: parseNum(e.target.value) } : r,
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
                    <tr className="bg-[#FFFF00] border-t-[1.5px] border-slate-900">
                      <td className="border-l-[1.5px] border-slate-900" />
                      <td className="px-1.5 py-[2px] text-right font-semibold tabular-nums">{fmtSmart(calc.cmtTopTotal)}</td>
                      <td className="px-1.5 py-[2px] text-right font-semibold tabular-nums border-r-[1.5px] border-slate-900">
                        {fmtSmart(calc.cmtBottomTotal)}
                      </td>
                    </tr>
                    <tr className="bg-[#FFFF00] border-t-[1.5px] border-b-[1.5px] border-slate-900">
                      <td colSpan={3} className="px-1.5 py-[2px] text-center font-bold tabular-nums border-x-[1.5px] border-slate-900">
                        {fmtSmart(calc.cmtTotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                {editable && (
                  <button
                    type="button"
                    onClick={() => update({ cmtRows: [...data.cmtRows, { label: '', top: 0, bottom: 0 }] })}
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
