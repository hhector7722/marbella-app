import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyLaborReportingSummary, getLaborReportingPeriod, reportingLaborRatio } from './get-labor-reporting-period.ts';
import { GetDailyLaborCostUseCase } from './get-daily-labor-cost.ts';
import { laborSupabaseFixture, payrollFixture } from '../read-models/labor-cost-test-fixture.ts';

test('mes en curso: incluye descansos y extra fijo hasta último cierre, no el mes futuro', async () => {
  const seed = { ...payrollFixture, profiles: [...payrollFixture.profiles,
    { id: 'owner', email: 'hhector7722@gmail.com', first_name: 'Héctor', visible_in_plantilla: true, staffing_mode: 'regular' }],
    weekly_snapshot_days: [{ user_id: 'usr_active', day: '2026-07-15', week_start: '2026-07-13', overtime_hours: 2, overtime_cost: 30 }],
  };
  const report = await getLaborReportingPeriod(laborSupabaseFixture(seed), {
    startDate: '2026-07-01', endDate: '2026-07-31', todayYmd: '2026-07-20',
  });
  assert.ok(report);
  assert.equal(report.accountingThroughDate, '2026-07-15');
  assert.equal(report.netSales, 1500);
  assert.equal(report.summary.totalFixed, 1983.75);
  assert.equal(report.summary.hectorMonthlyExtra, 483.75);
  assert.equal(report.summary.totalCost, 2497.5);
  assert.equal(reportingLaborRatio(report, 'accounting')?.laborCost, report.summary.totalCost);
  assert.ok(report.summary.byDate['2026-07-20']);
});

test('mes histórico completo: conserva coste oficial íntegro y último cierre por día', async () => {
  const report = await getLaborReportingPeriod(laborSupabaseFixture(payrollFixture), {
    startDate: '2026-07-01', endDate: '2026-07-31', todayYmd: '2026-08-01',
  });
  assert.ok(report);
  assert.equal(report.summary.totalCost, 4100);
  assert.equal(report.netSales, 1500);
  assert.equal(reportingLaborRatio(report, 'accounting')?.laborCost, 4100);
});

test('día cerrado: Ventas conserva coste operativo, no prorrateo contable', async () => {
  const report = await getLaborReportingPeriod(laborSupabaseFixture(payrollFixture), {
    startDate: '2026-07-15', endDate: '2026-07-15', todayYmd: '2026-07-20',
  });
  assert.ok(report);
  assert.equal(reportingLaborRatio(report, 'operational')?.laborCost, report.summary.byDate['2026-07-15']?.totalCost);
  assert.equal(reportingLaborRatio(report, 'operational')?.percent, report.summary.byDate['2026-07-15']?.laborPctOfSales);
  const detail = await new GetDailyLaborCostUseCase(laborSupabaseFixture(payrollFixture)).execute('2026-07-15');
  const labor = dailyLaborReportingSummary(report, detail);
  assert.equal(labor.totalCost, reportingLaborRatio(report, 'operational')?.laborCost);
  assert.equal(labor.periodRatio, reportingLaborRatio(report, 'operational')?.percent);
  assert.equal(labor.payrollBreakdown.reduce((sum, w) => sum + w.amount, 0), labor.totalFixed);
  assert.equal(labor.hectorMonthlyExtra, 0);
});

test('mes sin cierres: no anticipa nóminas ni muestra porcentaje', async () => {
  const report = await getLaborReportingPeriod(laborSupabaseFixture({ ...payrollFixture, cash_closings: [] }), {
    startDate: '2026-07-01', endDate: '2026-07-31', todayYmd: '2026-07-10',
  });
  assert.ok(report);
  assert.equal(report.accountingThroughDate, null);
  assert.equal(report.summary.totalCost, 0);
  assert.equal(reportingLaborRatio(report, 'accounting'), null);
});

test('mes en curso con nómina provisional: prorratea el mes anterior y no anticipa días', async () => {
  const seed = {
    ...payrollFixture,
    cash_closings: [{ closing_date: '2026-08-10', net_sales: 3000 }],
  };
  const report = await getLaborReportingPeriod(laborSupabaseFixture(seed), {
    startDate: '2026-08-01', endDate: '2026-08-31', todayYmd: '2026-08-11',
  });
  assert.ok(report);
  assert.deepEqual(report.summary.estimatedPayrollMonths, ['2026-08']);
  assert.equal(report.summary.totalFixed, 1322.5);
  assert.equal(report.accountingKnown, true);
  assert.equal(reportingLaborRatio(report, 'accounting')?.laborCost, 1322.5);
});

test('sin nómina oficial o de referencia: no muestra un porcentaje contable incompleto', async () => {
  const report = await getLaborReportingPeriod(laborSupabaseFixture({
    ...payrollFixture, payroll_monthly_totals: [],
  }), { startDate: '2026-07-01', endDate: '2026-07-31', todayYmd: '2026-08-01' });
  assert.ok(report);
  assert.equal(report.accountingKnown, false);
  assert.equal(reportingLaborRatio(report, 'accounting'), null);
});
