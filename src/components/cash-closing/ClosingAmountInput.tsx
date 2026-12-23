'use client';

import { useState } from 'react';
import { parseClosingAmountDraft } from '@/lib/closing-amount-draft';

/** Numeric amount with a stable text draft while the user is entering cents. */
export function ClosingAmountInput({
  value,
  onChange,
  className,
  ariaLabel,
}: {
  value: number;
  onChange: (value: number) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      className={className}
      value={draft ?? String(Number.isFinite(value) ? value : 0)}
      onChange={(event) => {
        const raw = event.target.value;
        const parsed = parseClosingAmountDraft(raw);
        if (!parsed) return;
        setDraft(raw);
        if (parsed.amount !== undefined && parsed.amount !== value) onChange(parsed.amount);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
