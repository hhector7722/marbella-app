import type { ReportingLaborCost } from '../use-cases/get-labor-reporting-period.ts';

type ExpenseLine = { key: string; label: string; amount: number };
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Sustituye solo las líneas laborales heredadas del PyG, sin recalcular compras ni alquiler. */
export function applyReportingLaborToExpenses(lines: readonly ExpenseLine[], labor: ReportingLaborCost) {
  const expenses = lines.filter(l => !['payroll_total','overtime','owner_labor_extra'].includes(l.key));
  expenses.push(
    { key: 'payroll_total', label: 'Nóminas (coste empresa)', amount: labor.fixed },
    { key: 'overtime', label: 'Horas extras', amount: labor.overtime },
    { key: 'owner_labor_extra', label: 'Bonus', amount: labor.ownerExtra },
  );
  return { lines: expenses, total: cents(expenses.reduce((sum, line) => sum + line.amount, 0)) };
}

/** Conserva el reparto por peso de ventas, con cierre exacto al céntimo. */
export function allocateReportingLaborByRevenue(total: number, revenue: readonly number[]) {
  const sum = revenue.reduce((a,b) => a+b, 0);
  if (!(sum > 0)) return null;
  const target = Math.round(total * 100);
  const allocated = revenue.map(r => Math.round(target * r / sum));
  const index = revenue.reduce((best, r, i) => r > revenue[best]! ? i : best, 0);
  allocated[index]! += target - allocated.reduce((a,b) => a+b, 0);
  return allocated.map(n => n / 100);
}
