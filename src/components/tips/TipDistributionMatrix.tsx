'use client';
import { useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ui/Surface';
import { Button } from '@/components/ui/button';
import { TABLE_COMPONENT_ID } from '@/lib/design-system';
import { StaffTipModalShell } from '@/components/tips/StaffTipModalShell';
import { roundTipToHalfEuro, tipTheoreticalPoolAmounts } from '@/lib/tip-distribution-display';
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
  redistributionBonus?: number;
  bonusAmount?: number;
};



const number = (n: number | null | undefined) => n == null || !Number.isFinite(n) || Math.abs(n) < 0.005 ? ' ' : new Intl.NumberFormat('es-ES', {minimumFractionDigits:0,maximumFractionDigits:2}).format(n);
const money = (n: number | null | undefined) => number(n).trim() ? number(n) + ' €' : ' ';
const hours = number;
const pct = (n: number | null | undefined) => number(n).trim() ? number(n) + '%' : ' ';
const firstName = (name: string) => name.trim().split(/\s+/)[0] || ' ';
const th = '!text-[10px] md:!text-xs px-1.5 py-2 whitespace-normal leading-tight';
const td = '!text-[11px] md:!text-xs px-1.5 py-2 tabular-nums align-middle leading-tight';
function adjustment(row: TipPreviewStaffRow) {
  const penalty = row.penalizacionPct ?? 0;
  const bonus = row.redistributionBonus ?? row.bonusAmount ?? 0;
  if (row.isSanctioned) return { label: '−100%', color: 'text-rose-600' };
  if (penalty > 0) return { label: '−' + pct(penalty), color: 'text-rose-600' };
  // Use the pre-rounding amount, not the cash rounding difference, as the basis.
  const unrounded = row.unroundedTotalAmount ?? row.totalAmount;
  const base = unrounded - bonus;
  if (bonus > 0.005 && base > 0.005) return { label: '+' + pct(100 * bonus / base), color: 'text-emerald-600' };
  return { label: ' ', color: 'text-zinc-400' };
}
export function TipDistributionMatrix({ staffWithWorkedHours, loading = false, openOverride, renderPaid, historical = false, instance = 'tips-matrix' }: {
  staffWithWorkedHours: TipPreviewStaffRow[];
  loading?: boolean;
  openOverride?: (poolType: TipPoolType, staffId: string, staffName: string) => void;
  renderPaid?: (row: TipPreviewStaffRow) => ReactNode;
  historical?: boolean;
  instance?: string;
}) {
  const [selectedId,setSelectedId] = useState<string|null>(null);
  const selected = staffWithWorkedHours.find(row=>row.id===selectedId);
  const total = (row:TipPreviewStaffRow) => historical ? row.totalAmount : roundTipToHalfEuro(row.totalAmount);
  const details = (row:TipPreviewStaffRow): Array<[string,string]> => {
    const theoretical = row.theoreticalAmounts ?? tipTheoreticalPoolAmounts(row);
    const bonus = row.redistributionBonus ?? row.bonusAmount;
    const unrounded = row.unroundedTotalAmount ?? row.totalAmount;
    return [
      ['Horas totales',hours(row.weekdayHoursRaw+row.weekendHoursRaw)],
      ['Horas de lunes a viernes',hours(row.weekdayHoursRaw)],
      ['Horas de sábado y domingo',hours(row.weekendHoursRaw)],
      ['Horas efectivas de lunes a viernes',hours(row.weekdayHoursEffective ?? row.weekdayHours)],
      ['Horas efectivas de sábado y domingo',hours(row.weekendHoursEffective ?? row.weekendHours)],
      ['Jornadas totales',number(row.jornadasTotales)],
      ['Jornadas sin registrar',number(row.jornadasConOlvido)],
      ['Tasa de errores de fichaje',pct(row.tjiPct ?? 0)],
      ['Penalización',pct(row.penalizacionPct ?? 0)],
      ['Excluido del reparto',row.isSanctioned?'Sí':'No'],
      ['Propina teórica sin penalización',money(theoretical.total)],
      ['Propina de lunes a viernes',money(row.weekdayAmount)],
      ['Propina de sábado y domingo',money(row.weekendAmount)],
      ['Bonificación por redistribución',money(bonus)],
      ['Importe antes del redondeo',money(unrounded)],
      ['Propina final',money(total(row))]
    ];
  };
  return <>
    <Surface variant="block" instance={instance} className="overflow-hidden">
      {loading && <div className="flex items-center gap-2 px-4 py-2 text-[10px] text-zinc-400"><RefreshCw size={12} className="animate-spin"/>Calculando…</div>}
      <div className="overflow-x-auto">
        <table data-component={TABLE_COMPONENT_ID} data-instance={instance === 'tips-matrix' ? 'propinas-reparto' : instance} className="w-full table-auto border-collapse">
          <thead><tr>
            <th className={cn(th,'text-left')}>Nombre</th>
            <th className={cn(th,'text-center')}>Horas</th>
            <th className={cn(th,'text-center')}>Tasa</th>
            <th className={cn(th,'text-right')}>Importe</th>
            {renderPaid && <th className={th} aria-label="Pagado"/>}
          </tr></thead>
          <tbody>
            {!staffWithWorkedHours.length && <tr><td colSpan={renderPaid?5:4} className="h-10">{'\u00a0'}</td></tr>}
            {staffWithWorkedHours.map(row=>{
              const adj=adjustment(row);
              return <tr key={row.id} className="border-y border-zinc-200/70 cursor-pointer hover:bg-zinc-50" onClick={()=>setSelectedId(row.id)}>
                <td className={cn(td,'text-left text-zinc-900 font-semibold break-words')}><button type="button" className="w-full text-left" onClick={e=>{e.stopPropagation();setSelectedId(row.id)}}>{firstName(row.name)}</button></td>
                <td className={cn(td,'text-center whitespace-nowrap text-zinc-700')}>{hours(row.weekdayHoursRaw+row.weekendHoursRaw)}</td>
                <td className={cn(td,'text-center font-semibold whitespace-nowrap',adj.color)}>{adj.label}</td>
                <td className={cn(td,'text-right whitespace-nowrap font-semibold',row.isSanctioned?'text-zinc-400':'text-emerald-600')}>{money(total(row))}</td>
                {renderPaid && <td className="align-middle text-center" onClick={e=>e.stopPropagation()}>{renderPaid(row)}</td>}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </Surface>
    {selected && <StaffTipModalShell title={firstName(selected.name)} onClose={()=>setSelectedId(null)} instance="tip-matrix-row-detail" usageId="tip-matrix-row-detail" usageLabel="Detalle de propinas">
      <Surface variant="block" instance="tip-matrix-row-detail-table" className="overflow-hidden">
        <table data-component={TABLE_COMPONENT_ID} data-instance="tip-matrix-row-detail" className="w-full border-collapse">
          <thead><tr><th className={cn(th,'text-left')}>Concepto</th><th className={cn(th,'text-right')}>Valor</th></tr></thead>
          <tbody>{details(selected).map(([label,value],i)=><tr key={label} className="border-b border-zinc-200/70"><td className={cn(td,'text-left text-zinc-700')}>{label}</td><td className={cn(td,'text-right whitespace-nowrap font-semibold',i===15?'text-emerald-600':'text-zinc-900')}>{value}</td></tr>)}</tbody>
        </table>
      </Surface>
      {openOverride && <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" instance="tip-matrix-edit-weekday" onClick={()=>{setSelectedId(null);openOverride('weekday',selected.id,selected.name)}}>{historical?'Editar reparto':'Editar lunes a viernes'}</Button>
        {!historical && <Button type="button" variant="secondary" instance="tip-matrix-edit-weekend" onClick={()=>{setSelectedId(null);openOverride('weekend',selected.id,selected.name)}}>Editar sábado y domingo</Button>}
      </div>}
    </StaffTipModalShell>}
  </>;
}
