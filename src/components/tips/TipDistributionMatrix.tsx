'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ui/Surface';
import { TABLE_COMPONENT_ID } from '@/lib/design-system';
import { SanctionedTipMoney } from '@/components/tips/SanctionedTipMoney';
import { TipExpandBadge, TipSinRegHeaderBadge } from '@/components/tips/TipColumnToggleBadge';
import { formatTipInt, penalizacionColorClass, roundTipToHalfEuro, tjiColorClass, tipTheoreticalPoolAmounts } from '@/lib/tip-distribution-display';
import type { TipPoolType } from '@/components/tips/TipPoolCashModal';

export type TipPreviewStaffRow = {
  id: string;
  name: string;
  role: string;
  weekdayHours: number;
  weekendHours: number;
  weekdayHoursRaw: number;
  weekendHoursRaw: number;
  weekdayHoursEffective?: number;
  weekendHoursEffective?: number;
  jornadasTotales?: number;
  jornadasConOlvido?: number;
  tjiPct?: number;
  penalizacionPct?: number;
  penaltyAmount?: number;
  weekdayAmount: number;
  weekendAmount: number;
  totalAmount: number;
  shadowAmount?: number | null;
  shadowWeekdayAmount?: number | null;
  shadowWeekendAmount?: number | null;
  isSanctioned?: boolean;
  hasOverrides: boolean;
  theoreticalAmounts?: { weekday: number; weekend: number; total: number };
  unroundedTotalAmount?: number;
};


const fmtZeroBlank = (val: number, digits = 2) => (Math.abs(val) < 0.005 ? ' ' : val.toFixed(digits));
const fmtMoney = (val: number) => (Math.abs(val) < 0.005 ? ' ' : `${val.toFixed(2)}€`);
const fmtHours = (val: number) => (Math.abs(val) < 0.005 ? ' ' : (val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)));

/** Columnas desplegables (desglose H/€, Sin reg) vs fijas (nombre, H, PEN, PROP). */
const TIP_EXPAND_TH = 'bg-white/10';
const TIP_EXPAND_TD = 'bg-ds-marca/[0.07] hover:bg-ds-marca/[0.11]';

const TIP_TABLE_TH = 'whitespace-nowrap px-1 py-1 align-middle leading-none';
const TIP_TABLE_TH_TEXT = '';
const TIP_TABLE_TH_BTN =
  'inline-flex w-full max-w-full items-center gap-0.5 py-0 leading-none active:scale-95';
const TIP_TABLE_BODY_TEXT = 'text-[10px] font-black leading-none md:text-[11px]';
const TIP_TABLE_DATA_CELL = cn(
  'whitespace-nowrap px-1 py-1.5 text-center align-middle tabular-nums',
  TIP_TABLE_BODY_TEXT
);
const TIP_TABLE_COMPACT_TH = 'px-0.5 py-0.5';
const TIP_TABLE_COMPACT_TH_TEXT = '';
const TIP_TABLE_COMPACT_DATA_CELL = 'px-0.5 py-1 text-[8px] md:text-[9px]';
const TIP_TABLE_COMPACT_NAME = 'px-1 py-1 text-[8px] md:text-[9px]';
const TIP_TABLE_NAME_TH =
  'sticky left-0 z-[1] max-w-none whitespace-nowrap px-1.5 text-left align-middle';
const TIP_TABLE_NAME_TD = cn(
  'sticky left-0 z-[1] max-w-none whitespace-nowrap bg-white px-1.5 py-1.5 cursor-pointer align-middle',
  TIP_TABLE_BODY_TEXT,
  'text-left text-zinc-900'
);

function staffTableDisplayName(name: string): string {
  const n = (name || '').trim();
  if (!n) return ' ';
  return n.split(/\s+/)[0] ?? ' ';
}

type TipTableColKey =
  | 'name'
  | 'h'
  | 'hLv'
  | 'hSd'
  | 'pen'
  | 'sinReg'
  | 'propF'
  | 'prop'
  | 'eLv'
  | 'eSd'
  | 'sinPen';

/** Reparte el 100% del ancho según columnas visibles (más columnas → más estrechas). */
function buildTipTableColWidths(flags: {
  showHoursDetail: boolean;
  showSinRegCol: boolean;
  showPropDetail: boolean;
}): Record<TipTableColKey, string> {
  const compact = flags.showPropDetail;
  const nameWeight = compact ? 1.15 : 2.5;
  const cols: { key: TipTableColKey; weight: number }[] = [
    { key: 'name', weight: nameWeight },
    { key: 'h', weight: compact ? 0.65 : 1 },
  ];
  if (flags.showHoursDetail) {
    cols.push({ key: 'hLv', weight: compact ? 0.65 : 0.85 }, { key: 'hSd', weight: compact ? 0.65 : 0.85 });
  }
  cols.push({ key: 'pen', weight: compact ? 0.65 : flags.showPropDetail ? 0.85 : 1 });
  if (flags.showSinRegCol) cols.push({ key: 'sinReg', weight: compact ? 0.65 : 0.85 });
  cols.push({ key: 'propF', weight: compact ? 0.85 : flags.showPropDetail ? 1 : 1.2 });
  if (flags.showPropDetail) {
    cols.push(
      { key: 'prop', weight: 0.8 },
      { key: 'sinPen', weight: 0.75 },
      { key: 'eLv', weight: 0.75 },
      { key: 'eSd', weight: 0.85 }
    );
  }
  const total = cols.reduce((sum, c) => sum + c.weight, 0);
  return Object.fromEntries(cols.map((c) => [c.key, `${(c.weight / total) * 100}%`])) as Record<
    TipTableColKey,
    string
  >;
}


export function TipDistributionMatrix({ staffWithWorkedHours, loading = false, openOverride, renderPaid, historical = false, instance = 'tips-matrix' }: {
  staffWithWorkedHours: TipPreviewStaffRow[];
  loading?: boolean;
  openOverride: (poolType: TipPoolType, staffId: string, staffName: string) => void;
  renderPaid?: (row: TipPreviewStaffRow) => ReactNode;
  historical?: boolean;
  instance?: string;
}) {
  const [showHoursDetail, setShowHoursDetail] = useState(false);
  const [showSinRegCol, setShowSinRegCol] = useState(false);
  const [showPropDetail, setShowPropDetail] = useState(false);

  const tableColCount =
    4 + (renderPaid ? 1 : 0) + (showHoursDetail ? 2 : 0) + (showSinRegCol ? 1 : 0) + (showPropDetail ? 4 : 0);

  const colWidths = useMemo(
    () =>
      buildTipTableColWidths({
        showHoursDetail,
        showSinRegCol,
        showPropDetail,
      }),
    [showHoursDetail, showSinRegCol, showPropDetail]
  );

  const tableCompact = showPropDetail;

  const tipThClass = cn(TIP_TABLE_TH, tableCompact && TIP_TABLE_COMPACT_TH);
  const tipThTextClass = cn(TIP_TABLE_TH_TEXT, tableCompact && TIP_TABLE_COMPACT_TH_TEXT);
  const tipThBtnClass = cn(TIP_TABLE_TH_BTN, tableCompact && 'gap-0');
  const tipDataCellClass = cn(TIP_TABLE_DATA_CELL, tableCompact && TIP_TABLE_COMPACT_DATA_CELL);
  const tipNameThClass = cn(TIP_TABLE_NAME_TH, tipThClass, tipThTextClass);
  const tipNameTdClass = cn(TIP_TABLE_NAME_TD, tableCompact && TIP_TABLE_COMPACT_NAME);
  const tipBodyTextClass = cn(TIP_TABLE_BODY_TEXT, tableCompact && 'text-[8px] md:text-[9px]');


  return (
    <Surface variant="block" instance={instance} className="overflow-hidden">
              {loading && (
                <div className="px-4 py-2 flex items-center gap-2 text-zinc-400 text-[10px] font-black uppercase tracking-widest">
                  <RefreshCw className="animate-spin shrink-0" size={12} strokeWidth={3} />
                  Calculando…
                </div>
              )}
              <div className="isolate overflow-x-hidden touch-pan-y overscroll-y-auto md:overflow-x-visible">
                <table data-component={TABLE_COMPONENT_ID} data-instance={instance === "tips-matrix" ? "propinas-reparto" : instance} className="w-full border-collapse table-fixed">
                  <thead>
                    <tr className="align-middle">
                      <th
                        style={{ width: colWidths.name }}
                        className={tipNameThClass}
                      />
                      <th style={{ width: colWidths.h }} className={cn('text-center', tipThClass)}>
                        <button
                          type="button"
                          onClick={() => setShowHoursDetail((v) => !v)}
                          className={cn(
                            tipThBtnClass,
                            'justify-center',
                            tipThTextClass
                          )}
                          title={showHoursDetail ? 'Ocultar desglose de horas' : 'Mostrar H Lun–Vie y H Sáb–Dom'}
                        >
                          <span>H</span>
                          <TipExpandBadge size={8} />
                        </button>
                      </th>
                      {showHoursDetail && (
                        <>
                          <th
                            style={{ width: colWidths.hLv }}
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            <span
                              className={cn(
                                'inline-flex items-center justify-center gap-0.5',
                                tipThTextClass
                              )}
                            >
                              <Clock size={8} strokeWidth={2.5} className="shrink-0" aria-hidden />
                              <span>L - V</span>
                            </span>
                          </th>
                          <th
                            style={{ width: colWidths.hSd }}
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            <span
                              className={cn(
                                'inline-flex items-center justify-center gap-0.5',
                                tipThTextClass
                              )}
                            >
                              <Clock size={8} strokeWidth={2.5} className="shrink-0" aria-hidden />
                              <span>S - D</span>
                            </span>
                          </th>
                        </>
                      )}
                      <th style={{ width: colWidths.pen }} className={cn('text-center', tipThClass)}>
                        <button
                          type="button"
                          onClick={() => setShowSinRegCol((v) => !v)}
                          className={cn(
                            tipThBtnClass,
                            'justify-center',
                            tipThTextClass
                          )}
                          title={showSinRegCol ? 'Ocultar Sin reg' : 'Mostrar jornadas sin registro'}
                        >
                          <span>PEN</span>
                          <TipSinRegHeaderBadge size={8} />
                        </button>
                      </th>
                      {showSinRegCol && (
                        <th
                          style={{ width: colWidths.sinReg }}
                          className={cn(
                            'text-center',
                            tipThClass,
                            tipThTextClass,
                            TIP_EXPAND_TH
                          )}
                        >
                          Sin reg
                        </th>
                      )}
                      <th style={{ width: colWidths.propF }} className={cn('text-right', tipThClass)}>
                        <button
                          type="button"
                          onClick={() => setShowPropDetail((v) => !v)}
                          className={cn(
                            tipThBtnClass,
                            'justify-end',
                            tipThTextClass
                          )}
                          title={
                            showPropDetail
                              ? 'Ocultar PROP, Sin pen, € Lun–Vie y € Sáb–Dom'
                              : 'Mostrar desglose de propinas'
                          }
                        >
                          <span>PROP F</span>
                          <TipExpandBadge size={8} />
                        </button>
                      </th>
                      {showPropDetail && (
                        <>
                          <th
                            style={{ width: colWidths.prop }}
                            className={cn(
                              'text-right',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            PROP
                          </th>
                          <th
                            style={{ width: colWidths.sinPen }}
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            Sin pen
                          </th>
                          <th
                            style={{ width: colWidths.eLv }}
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            € L-V
                          </th>
                          <th
                            style={{ width: colWidths.eSd }}
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            € S-D
                          </th>
                        </>
                      )}
                      {renderPaid && <th className={tipThClass} style={{ width: "32px" }} aria-label="Pagado" />}
                    </tr>
                  </thead>
                  <tbody>
                    {staffWithWorkedHours.length === 0 ? (
                      <tr>
                        <td
                          colSpan={tableColCount}
                          className="h-10"
                        >
                          {'\u00a0'}
                        </td>
                      </tr>
                    ) : (
                      staffWithWorkedHours.map((s) => {
                        const isSanc = s.isSanctioned;
                        const strikeClass = isSanc ? 'opacity-40' : '';
                        const tji = s.tjiPct ?? 0;
                        const pen = s.penalizacionPct ?? 0;
                        const teor = s.theoreticalAmounts ?? tipTheoreticalPoolAmounts(s);
                        const wdAmtTeor = teor.weekday;
                        const weAmtTeor = teor.weekend;
                        const totSinPen = teor.total;
                        const hTotal = (s.weekdayHoursRaw ?? 0) + (s.weekendHoursRaw ?? 0);
                        const penLabel = pen > 0 ? `${pen}%` : ' ';
                        const openRow = () => openOverride('weekday', s.id, s.name);

                        return (
                          <tr
                            key={s.id}
                            className="align-middle hover:bg-zinc-50/60 transition-colors border-y border-zinc-200/70"
                          >
                            <td
                              style={{ width: colWidths.name }}
                              className={cn(tipNameTdClass, strikeClass)}
                              onClick={openRow}
                            >
                              {staffTableDisplayName(s.name)}
                            </td>
                            <td
                              style={{ width: colWidths.h }}
                              className={cn(
                                tipDataCellClass,
                                'text-zinc-700 cursor-pointer',
                                strikeClass
                              )}
                              onClick={openRow}
                            >
                              {fmtHours(hTotal)}
                            </td>
                            {showHoursDetail && (
                              <>
                                <td
                                  style={{ width: colWidths.hLv }}
                                  className={cn(
                                    tipDataCellClass,
                                    'text-zinc-600 cursor-pointer',
                                    TIP_EXPAND_TD,
                                    strikeClass
                                  )}
                                  onClick={openRow}
                                >
                                  {fmtHours(s.weekdayHoursRaw)}
                                </td>
                                <td
                                  style={{ width: colWidths.hSd }}
                                  className={cn(
                                    tipDataCellClass,
                                    'text-zinc-600 cursor-pointer',
                                    TIP_EXPAND_TD,
                                    strikeClass
                                  )}
                                  onClick={() => openOverride('weekend', s.id, s.name)}
                                >
                                  {fmtHours(s.weekendHoursRaw)}
                                </td>
                              </>
                            )}
                            <td
                              style={{ width: colWidths.pen }}
                              className={cn(
                                tipDataCellClass,
                                'cursor-pointer',
                                penalizacionColorClass(pen),
                                strikeClass
                              )}
                              onClick={openRow}
                            >
                              {penLabel}
                            </td>
                            {showSinRegCol && (
                              <td
                                style={{ width: colWidths.sinReg }}
                                className={cn(
                                  tipDataCellClass,
                                  'cursor-pointer',
                                  TIP_EXPAND_TD,
                                  tjiColorClass(tji),
                                  strikeClass
                                )}
                                onClick={openRow}
                              >
                                {formatTipInt(s.jornadasConOlvido ?? 0)}
                              </td>
                            )}
                            <td
                              style={{ width: colWidths.propF }}
                              className={cn(
                                tipDataCellClass,
                                'text-right text-emerald-600',
                                strikeClass
                              )}
                            >
                              <SanctionedTipMoney
                                amount={historical ? s.totalAmount : roundTipToHalfEuro(s.totalAmount)}
                                shadowAmount={
                                  isSanc && s.shadowAmount != null
                                    ? roundTipToHalfEuro(s.shadowAmount)
                                    : null
                                }
                                isSanctioned={isSanc}
                                className={cn(tipBodyTextClass, 'text-emerald-600')}
                                formatFn={fmtMoney}
                              />
                            </td>
                            {showPropDetail && (
                              <>
                                <td
                                  style={{ width: colWidths.prop }}
                                  className={cn(
                                    tipDataCellClass,
                                    'text-right text-emerald-600',
                                    TIP_EXPAND_TD,
                                    strikeClass
                                  )}
                                >
                                  <SanctionedTipMoney
                                    amount={s.unroundedTotalAmount ?? s.totalAmount}
                                    shadowAmount={s.shadowAmount ?? null}
                                    isSanctioned={isSanc}
                                    className={cn(tipBodyTextClass, 'text-emerald-600')}
                                    formatFn={fmtMoney}
                                  />
                                </td>
                                <td
                                  style={{ width: colWidths.sinPen }}
                                  className={cn(
                                    tipDataCellClass,
                                    'text-zinc-500 cursor-pointer',
                                    TIP_EXPAND_TD,
                                    strikeClass
                                  )}
                                  onClick={openRow}
                                >
                                  {fmtZeroBlank(totSinPen)}
                                </td>
                                <td
                                  style={{ width: colWidths.eLv }}
                                  className={cn(
                                    tipDataCellClass,
                                    'text-ds-marca cursor-pointer',
                                    TIP_EXPAND_TD,
                                    strikeClass
                                  )}
                                  onClick={openRow}
                                >
                                  {fmtZeroBlank(wdAmtTeor)}
                                </td>
                                <td
                                  style={{ width: colWidths.eSd }}
                                  className={cn(
                                    tipDataCellClass,
                                    'text-ds-marca cursor-pointer',
                                    TIP_EXPAND_TD,
                                    strikeClass
                                  )}
                                  onClick={() => openOverride('weekend', s.id, s.name)}
                                >
                                  {fmtZeroBlank(weAmtTeor)}
                                </td>
                              </>
                            )}
                            {renderPaid && <td className="text-center align-middle">{renderPaid(s)}</td>}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </Surface>
  );
}
