'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { UsageFilters } from '@/components/usage/UsageFilters';
import { UsageSessionExplorer } from '@/components/usage/UsageSessionExplorer';
import { UsageUserSummary } from '@/components/usage/UsageUserSummary';
import type { UsageDashboardFilters, UsageFilterUser, UsageUserSummary as Summary } from '@/lib/usage/queries';

export function UsageDashboard({ filters, filterUsers }: { filters: UsageDashboardFilters; filterUsers: UsageFilterUser[] }) {
  const [summaries, setSummaries] = useState<Summary[] | 'error' | null>(null);
  return (
    <div className="space-y-3">
      <Suspense fallback={<div className="h-12 rounded-xl bg-zinc-100" aria-hidden />}>
        <UsageFilters filters={filters} users={filterUsers} />
      </Suspense>
      <UsageSessionExplorer filters={filters} onSummaries={setSummaries} />
      <UsageUserSummary summaries={Array.isArray(summaries) ? summaries : []} loading={summaries === null} error={summaries === 'error'} />
      <Link href="/master/dashboard" className="inline-block text-xs font-medium text-[#36606F]">
        Volver al hub master
      </Link>
    </div>
  );
}
