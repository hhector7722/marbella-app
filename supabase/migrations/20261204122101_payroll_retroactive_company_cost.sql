alter table public.employee_payroll_facts
  add column prior_period_company_cost numeric(12, 2),
  add constraint employee_payroll_facts_prior_period_company_cost_check
    check (prior_period_company_cost between 0 and total_company_cost);

comment on column public.employee_payroll_facts.prior_period_company_cost is
  'Verified employer cost attributable to earlier periods. Included in total_company_cost and excluded only from operational ordinary labor cost.';
