'use client';

import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ui/Surface';
import { TipPaidStamp } from '@/components/tips/TipPaidStamp';
import { formatLocalIsoDateLabel, formatTipDistributionNumber } from '@/lib/tip-distribution-display';

type Props = {
  distributionNumber: number;
  periodStart: string;
  periodEnd: string;
  amountLabel: string;
  fullyPaid: boolean;
  onClick: () => void;
  expanded?: boolean;
};

/** Shared collapsed history row: personal amount for staff, distribution total for managers. */
export function TipHistoryRow({ distributionNumber, periodStart, periodEnd, amountLabel, fullyPaid, onClick, expanded }: Props) {
  return (
    <Surface variant="block" instance="staff-propinas-history-entry">
      <button
        type="button"
        onClick={onClick}
        aria-expanded={expanded}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-4 text-left transition-opacity active:scale-[0.99]"
      >
        <div className="min-w-0">
          <p className="text-sm font-bold">
            <span className="mr-2 text-[10px] font-normal tabular-nums opacity-60">{formatTipDistributionNumber(distributionNumber)}</span>
            {formatLocalIsoDateLabel(periodStart, 'd MMM')} –{' '}
            {formatLocalIsoDateLabel(periodEnd, 'd MMM yyyy')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="whitespace-nowrap text-right text-base font-black tabular-nums text-white">{amountLabel}</span>
          <span className="flex w-[32px] shrink-0 items-center justify-center md:w-[40px]">
            {fullyPaid && <TipPaidStamp />}
          </span>
          <ChevronRight size={18} className={cn('shrink-0 opacity-50', expanded && 'rotate-90')} strokeWidth={2.5} />
        </div>
      </button>
    </Surface>
  );
}
