import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getLaborReportingPeriod, reportingLaborCost, reportingLaborRatio } from '../use-cases/get-labor-reporting-period.ts';
import { laborSupabaseFixture, payrollFixture } from './labor-cost-test-fixture.ts';
import { applyReportingLaborToExpenses, allocateReportingLaborByRevenue } from './labor-cost-consumers.ts';
import { ordinaryHourlyCosts } from './labor-operational-cost.ts';

test('rentabilidad utiliza el mismo coste, corte y bonus que ventas', async () => {
  const seed = { ...payrollFixture, profiles: [...payrollFixture.profiles,
    {id:'owner',email:'hhector7722@gmail.com',first_name:'Héctor'}] };
  const report = await getLaborReportingPeriod(laborSupabaseFixture(seed), {
    startDate:'2026-07-01',endDate:'2026-07-31',todayYmd:'2026-07-20',
  });
  assert.ok(report);
  const cost = reportingLaborCost(report,'accounting');
  assert.ok(cost);
  assert.equal(cost.throughDate,'2026-07-15');
  assert.equal(cost.total,reportingLaborRatio(report,'accounting')?.laborCost);
  assert.equal(cost.ownerExtra,483.75);
  const expenses = applyReportingLaborToExpenses([
    {key:'payroll_total',label:'old',amount:0},{key:'overtime',label:'old',amount:5},
    {key:'rent_monthly',label:'Alquiler',amount:300},
  ], cost);
  assert.equal(expenses.total, cost.total+300);
  assert.equal(expenses.lines.find(l=>l.key==='owner_labor_extra')?.amount, cost.ownerExtra);
  const hourly = allocateReportingLaborByRevenue(cost.total,[1,1,1,2,7]);
  assert.ok(hourly);
  assert.equal(hourly.reduce((a,b)=>a+Math.round(b*100),0),Math.round(cost.total*100));
  assert.equal(allocateReportingLaborByRevenue(cost.total,[0,0]),null);
});

test('tarifa común descuenta atrasos y usa las horas contractuales', () => {
  const rates=ordinaryHourlyCosts([{user_id:'w',total_company_cost:240,prior_period_company_cost:40}],
    ['2026-12-01','2026-12-02'],[{user_id:'w',effective_from:'2026-12-01',effective_to:null,weekly_hours:28}]);
  assert.equal(rates.get('w'),25);
});
