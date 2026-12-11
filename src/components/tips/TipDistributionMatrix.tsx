'use client';
import { useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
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

const TIP_TABLE_TH = '!text-[9px] md:!text-[10px] whitespace-normal break-normal px-1 py-1 align-middle text-[9px] leading-tight md:text-[10px]';
const TIP_TABLE_TH_TEXT = '!text-[9px] md:!text-[10px] !leading-tight';
const TIP_TABLE_TH_BTN =
  'inline-flex w-full items-center gap-0.5 py-0 leading-tight active:scale-95';
const TIP_TABLE_BODY_TEXT = '!text-[9px] font-semibold leading-tight md:!text-[10px]';
const TIP_TABLE_DATA_CELL = cn(
  'whitespace-nowrap px-1 py-1.5 text-center align-middle tabular-nums',
  TIP_TABLE_BODY_TEXT
);
const TIP_TABLE_COMPACT_TH = 'px-0.5 py-0.5';
const TIP_TABLE_COMPACT_TH_TEXT = '';
const TIP_TABLE_COMPACT_DATA_CELL = 'px-0.5 py-1 !text-[8px] md:!text-[9px]';
const TIP_TABLE_COMPACT_NAME = 'px-1 py-1 !text-[8px] md:!text-[9px]';
const TIP_TABLE_NAME_TH =
  'sticky left-0 z-[1] max-w-none whitespace-nowrap px-1.5 text-left align-middle';
const TIP_TABLE_NAME_TD = cn(
  'sticky left-0 z-[1] max-w-none whitespace-normal break-normal bg-white px-1.5 py-1.5 cursor-pointer align-middle',
  TIP_TABLE_BODY_TEXT,
  'text-left text-zinc-900'
);

function staffTableDisplayName(name: string): string {
  const n = (name || '').trim();
  if (!n) return ' ';
  return n;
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

  const tableCompact = showPropDetail;

  const tipThClass = cn(TIP_TABLE_TH, tableCompact && TIP_TABLE_COMPACT_TH);
  const tipThTextClass = cn(TIP_TABLE_TH_TEXT, tableCompact && TIP_TABLE_COMPACT_TH_TEXT);
  const tipThBtnClass = cn(TIP_TABLE_TH_BTN, tableCompact && 'gap-0');
  const tipDataCellClass = cn(TIP_TABLE_DATA_CELL, tableCompact && TIP_TABLE_COMPACT_DATA_CELL);
  const tipNameThClass = cn(TIP_TABLE_NAME_TH, tipThClass, tipThTextClass);
  const tipNameTdClass = cn(TIP_TABLE_NAME_TD, tableCompact && TIP_TABLE_COMPACT_NAME);
  const tipBodyTextClass = cn(TIP_TABLE_BODY_TEXT, tableCompact && '!text-[8px] md:!text-[9px]');


  return (
    <Surface variant="block" instance={instance} className="overflow-hidden">
              {loading && (
                <div className="px-4 py-2 flex items-center gap-2 text-zinc-400 text-[10px] font-black uppercase tracking-widest">
                  <RefreshCw className="animate-spin shrink-0" size={12} strokeWidth={3} />
                  Calculando…
                </div>
              )}
              <div className="isolate overflow-x-auto overscroll-x-contain touch-auto">
                <table data-component={TABLE_COMPONENT_ID} data-instance={instance === "tips-matrix" ? "propinas-reparto" : instance} className="w-full border-collapse table-auto">
                  <thead>
                    <tr className="align-middle">
                      <th
                        
                        className={tipNameThClass}
                      >Empleado</th>
                      <th  className={cn('text-center', tipThClass)}>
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
                          <span>Horas</span>
                          <TipExpandBadge size={8} />
                        </button>
                      </th>
                      {showHoursDetail && (
                        <>
                          <th
                            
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
                              
                              <span>Lunes a viernes</span>
                            </span>
                          </th>
                          <th
                            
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
                              
                              <span>Sábado y domingo</span>
                            </span>
                          </th>
                        </>
                      )}
                      <th  className={cn('text-center', tipThClass)}>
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
                          <span>Penalización</span>
                          <TipSinRegHeaderBadge size={8} />
                        </button>
                      </th>
                      {showSinRegCol && (
                        <th
                          
                          className={cn(
                            'text-center',
                            tipThClass,
                            tipThTextClass,
                            TIP_EXPAND_TH
                          )}
                        >
                          Sin registrar
                        </th>
                      )}
                      <th  className={cn('text-right', tipThClass)}>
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
                          <span>Propina final</span>
                          <TipExpandBadge size={8} />
                        </button>
                      </th>
                      {showPropDetail && (
                        <>
                          <th
                            
                            className={cn(
                              'text-right',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            Propina
                          </th>
                          <th
                            
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            Sin penalización
                          </th>
                          <th
                            
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            € Lunes a viernes
                          </th>
                          <th
                            
                            className={cn(
                              'text-center',
                              tipThClass,
                              tipThTextClass,
                              TIP_EXPAND_TH
                            )}
                          >
                            € Sábado y domingo
                          </th>
                        </>
                      )}
                      {renderPaid && <th className={tipThClass} style={{ minWidth: "32px" }} aria-label="Pagado" />}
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
                              
                              className={cn(tipNameTdClass, strikeClass)}
                              onClick={openRow}
                            >
                              {staffTableDisplayName(s.name)}
                            </td>
                            <td
                              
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
