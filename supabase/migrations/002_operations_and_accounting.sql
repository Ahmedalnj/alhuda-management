-- Extend Alhuda with booking, ads, payroll, and double-entry accounting records.
-- Apply after 001_initial_schema.sql.

alter table public.bookings add column if not exists venue text;
alter table public.bookings add column if not exists hold_expires_at timestamptz;
alter table public.bookings add column if not exists ad_campaign_id uuid;

create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(name) between 1 and 180),
  platform text not null default 'Other',
  status text not null default 'active' check (status in ('draft','active','paused','completed','archived')),
  budget numeric(14,2) not null default 0 check (budget >= 0),
  starts_on date not null,
  ends_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  unique (workspace_id,id)
);
alter table public.bookings add constraint bookings_ad_campaign_fk foreign key (ad_campaign_id) references public.ad_campaigns(id) on delete set null;
alter table public.expenses add column if not exists ad_campaign_id uuid;
alter table public.expenses add constraint expenses_ad_campaign_fk foreign key (ad_campaign_id) references public.ad_campaigns(id) on delete set null;

alter table public.expenses add column if not exists cash_paid numeric(14,2) not null default 0 check (cash_paid >= 0);
alter table public.expenses add column if not exists card_paid numeric(14,2) not null default 0 check (card_paid >= 0);
alter table public.expenses add column if not exists bank_paid numeric(14,2) not null default 0 check (bank_paid >= 0);
update public.expenses set cash_paid=amount where payment_method='Cash' and cash_paid=0 and card_paid=0 and bank_paid=0;
update public.expenses set bank_paid=amount where payment_method='Bank' and cash_paid=0 and card_paid=0 and bank_paid=0;
alter table public.expenses add constraint expenses_paid_not_over_amount check (cash_paid+card_paid+bank_paid <= amount);

alter table public.assets add column if not exists cash_paid numeric(14,2) not null default 0 check (cash_paid >= 0);
alter table public.assets add column if not exists card_paid numeric(14,2) not null default 0 check (card_paid >= 0);
alter table public.assets add column if not exists bank_paid numeric(14,2) not null default 0 check (bank_paid >= 0);
update public.assets set cash_paid=quantity*unit_cost where payment_method='Cash' and cash_paid=0 and card_paid=0 and bank_paid=0;
update public.assets set bank_paid=quantity*unit_cost where payment_method='Bank' and cash_paid=0 and card_paid=0 and bank_paid=0;
alter table public.assets add constraint assets_paid_not_over_cost check (cash_paid+card_paid+bank_paid <= quantity*unit_cost);

create table if not exists public.booking_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  payment_date date not null default current_date,
  direction text not null default 'received' check (direction in ('received','refund')),
  cash_amount numeric(14,2) not null default 0 check (cash_amount >= 0),
  card_amount numeric(14,2) not null default 0 check (card_amount >= 0),
  bank_amount numeric(14,2) not null default 0 check (bank_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  check (cash_amount+card_amount+bank_amount > 0),
  unique (workspace_id,id)
);
create table if not exists public.booking_cost_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  cost_type text not null check (cost_type in ('transport','printing','additional')),
  payment_date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  cash_amount numeric(14,2) not null default 0 check (cash_amount >= 0),
  card_amount numeric(14,2) not null default 0 check (card_amount >= 0),
  bank_amount numeric(14,2) not null default 0 check (bank_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  check (cash_amount+card_amount+bank_amount=amount),
  unique (workspace_id,id)
);
insert into public.booking_payments(workspace_id,booking_id,payment_date,direction,cash_amount,bank_amount,notes)
select workspace_id,id,coalesce(deposit_date,created_at::date),'received',
       case when deposit_payment_method='Cash' then deposit_amount else 0 end,
       case when deposit_payment_method='Bank' then deposit_amount else 0 end,
       'ترحيل العربون السابق إلى سجل الدفعات'
from public.bookings where deposit_amount > 0 on conflict do nothing;
insert into public.booking_cost_payments(workspace_id,booking_id,cost_type,payment_date,amount,cash_amount,card_amount,bank_amount,notes)
select workspace_id,id,'transport',event_date,transport_cost,
       case when cost_payment_method='Cash' then transport_cost else 0 end,
       case when cost_payment_method='Card' then transport_cost else 0 end,
       case when cost_payment_method='Bank' then transport_cost else 0 end,'ترحيل تكلفة النقل المسددة سابقاً'
from public.bookings where transport_cost>0 and cost_payment_method is not null
union all
select workspace_id,id,'printing',event_date,printing_cost,
       case when cost_payment_method='Cash' then printing_cost else 0 end,
       case when cost_payment_method='Card' then printing_cost else 0 end,
       case when cost_payment_method='Bank' then printing_cost else 0 end,'ترحيل تكلفة الطباعة المسددة سابقاً'
from public.bookings where printing_cost>0 and cost_payment_method is not null
union all
select workspace_id,id,'additional',event_date,additional_cost,
       case when cost_payment_method='Cash' then additional_cost else 0 end,
       case when cost_payment_method='Card' then additional_cost else 0 end,
       case when cost_payment_method='Bank' then additional_cost else 0 end,'ترحيل التكاليف الإضافية المسددة سابقاً'
from public.bookings where additional_cost>0 and cost_payment_method is not null;

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  full_name text not null check (length(full_name) between 1 and 160),
  phone text,
  job_title text,
  hire_date date not null default current_date,
  monthly_salary numeric(14,2) not null default 0 check (monthly_salary >= 0),
  status text not null default 'active' check (status in ('active','inactive')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id,id)
);
create table if not exists public.employee_advances (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  advance_date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  cash_amount numeric(14,2) not null default 0 check (cash_amount >= 0),
  card_amount numeric(14,2) not null default 0 check (card_amount >= 0),
  bank_amount numeric(14,2) not null default 0 check (bank_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  check (cash_amount+card_amount+bank_amount=amount),
  unique (workspace_id,id)
);
create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  period_month date not null check (extract(day from period_month)=1),
  gross_salary numeric(14,2) not null check (gross_salary >= 0),
  advance_deduction numeric(14,2) not null default 0 check (advance_deduction >= 0),
  other_deductions numeric(14,2) not null default 0 check (other_deductions >= 0),
  bonus numeric(14,2) not null default 0 check (bonus >= 0),
  notes text,
  created_at timestamptz not null default now(),
  unique (workspace_id,employee_id,period_month),
  unique (workspace_id,id)
);
create table if not exists public.payroll_payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  payment_date date not null default current_date,
  cash_amount numeric(14,2) not null default 0 check (cash_amount >= 0),
  card_amount numeric(14,2) not null default 0 check (card_amount >= 0),
  bank_amount numeric(14,2) not null default 0 check (bank_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  check (cash_amount+card_amount+bank_amount > 0),
  unique (workspace_id,id)
);
create table if not exists public.advance_deductions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  advance_id uuid not null references public.employee_advances(id) on delete cascade,
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (advance_id,payroll_run_id)
);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code text not null,
  name_ar text not null,
  account_type text not null check (account_type in ('asset','liability','equity','revenue','expense')),
  parent_id uuid references public.accounts(id) on delete restrict,
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id,code),
  unique (workspace_id,id)
);
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  entry_number bigint generated by default as identity,
  entry_date date not null,
  description text not null check (length(description) between 1 and 300),
  source_type text not null default 'manual',
  source_id uuid,
  status text not null default 'draft' check (status in ('draft','posted','reversed')),
  reversal_of uuid references public.journal_entries(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id,id)
);
create table if not exists public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  journal_entry_id uuid not null references public.journal_entries(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete restrict,
  description text,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  check ((debit>0 and credit=0) or (credit>0 and debit=0))
);
create table if not exists public.accounting_periods (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  is_closed boolean not null default false,
  closed_at timestamptz,
  notes text,
  check (period_end>=period_start),
  unique (workspace_id,period_start,period_end)
);

create index if not exists bookings_workspace_venue_date_idx on public.bookings(workspace_id,event_date,venue);
create index if not exists ad_campaigns_workspace_status_idx on public.ad_campaigns(workspace_id,status,starts_on,ends_on);
create index if not exists booking_payments_workspace_booking_idx on public.booking_payments(workspace_id,booking_id,payment_date);
create index if not exists booking_cost_payments_workspace_booking_idx on public.booking_cost_payments(workspace_id,booking_id,payment_date);
create index if not exists employees_workspace_status_idx on public.employees(workspace_id,status,full_name);
create index if not exists payroll_runs_workspace_period_idx on public.payroll_runs(workspace_id,period_month desc);
create index if not exists journal_entries_workspace_date_idx on public.journal_entries(workspace_id,entry_date desc);
create index if not exists journal_lines_workspace_account_idx on public.journal_lines(workspace_id,account_id);

create or replace function public.seed_workspace_accounts(target_workspace uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.accounts(workspace_id,code,name_ar,account_type,is_system) values
    (target_workspace,'1000','الصندوق النقدي','asset',true),(target_workspace,'1010','المصرف','asset',true),
    (target_workspace,'1020','مبالغ لدى مزودي البطاقة','asset',true),(target_workspace,'1100','ذمم الزبائن','asset',true),
    (target_workspace,'1200','الأصول والمعدات','asset',true),(target_workspace,'1300','سلف الموظفين','asset',true),
    (target_workspace,'2000','ذمم الموردين','liability',true),(target_workspace,'2100','دفعات مقدمة من الزبائن','liability',true),
    (target_workspace,'2200','رواتب مستحقة','liability',true),(target_workspace,'2300','استقطاعات مستحقة','liability',true),(target_workspace,'3000','رأس مال المالك','equity',true),
    (target_workspace,'3100','مسحوبات المالك','equity',true),(target_workspace,'4000','إيرادات الحجوزات','revenue',true),
    (target_workspace,'4100','إيرادات تأجير الأصول','revenue',true),(target_workspace,'4200','إيرادات أخرى','revenue',true),
    (target_workspace,'5000','تكلفة تنفيذ الحجوزات','expense',true),(target_workspace,'5100','مصاريف الإعلانات والتسويق','expense',true),
    (target_workspace,'5200','الرواتب والأجور','expense',true),(target_workspace,'5300','مصاريف تشغيلية','expense',true),
    (target_workspace,'5400','إهلاك الأصول','expense',true),(target_workspace,'5500','مصروفات أخرى','expense',true)
  on conflict (workspace_id,code) do nothing;
end;
$$;
revoke all on function public.seed_workspace_accounts(uuid) from public,anon,authenticated;
do $$ declare w record; begin for w in select id from public.workspaces loop perform public.seed_workspace_accounts(w.id); end loop; end; $$;

create or replace function public.create_default_workspace_for_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare new_workspace_id uuid; requested_name text;
begin
  requested_name:=nullif(trim(new.raw_user_meta_data->>'business_name'),'');
  insert into public.workspaces(name) values(coalesce(requested_name,'Alhuda Workspace')) returning id into new_workspace_id;
  insert into public.workspace_members(workspace_id,user_id,role) values(new_workspace_id,new.id,'owner');
  insert into public.business_settings(workspace_id,opening_cash,opening_bank) values(new_workspace_id,0,0);
  perform public.seed_workspace_accounts(new_workspace_id);
  return new;
end;
$$;

create or replace function public.assert_workspace_relation()
returns trigger language plpgsql set search_path = '' as $$
declare target_workspace uuid;
begin
  if tg_table_name='bookings' then
    if new.ad_campaign_id is null then return new; end if;
    select workspace_id into target_workspace from public.ad_campaigns where id=new.ad_campaign_id;
  elsif tg_table_name='expenses' then
    if new.ad_campaign_id is null then return new; end if;
    select workspace_id into target_workspace from public.ad_campaigns where id=new.ad_campaign_id;
  elsif tg_table_name in ('booking_payments','booking_cost_payments') then select workspace_id into target_workspace from public.bookings where id=new.booking_id;
  elsif tg_table_name in ('employee_advances','payroll_runs') then select workspace_id into target_workspace from public.employees where id=new.employee_id;
  elsif tg_table_name='payroll_payments' then select workspace_id into target_workspace from public.payroll_runs where id=new.payroll_run_id;
  elsif tg_table_name='advance_deductions' then select workspace_id into target_workspace from public.employee_advances where id=new.advance_id;
  elsif tg_table_name='journal_lines' then select workspace_id into target_workspace from public.journal_entries where id=new.journal_entry_id;
  end if;
  if target_workspace is distinct from new.workspace_id then raise exception 'Related records must belong to the same workspace'; end if;
  if tg_table_name='journal_lines' then
    select workspace_id into target_workspace from public.accounts where id=new.account_id;
    if target_workspace is distinct from new.workspace_id then raise exception 'Account and line must belong to the same workspace'; end if;
  elsif tg_table_name='advance_deductions' then
    select workspace_id into target_workspace from public.payroll_runs where id=new.payroll_run_id;
    if target_workspace is distinct from new.workspace_id then raise exception 'Payroll and deduction must belong to the same workspace'; end if;
  end if;
  return new;
end;
$$;
create trigger booking_payments_workspace_check before insert or update on public.booking_payments for each row execute procedure public.assert_workspace_relation();
create trigger booking_cost_payments_workspace_check before insert or update on public.booking_cost_payments for each row execute procedure public.assert_workspace_relation();
create trigger bookings_campaign_workspace_check before insert or update on public.bookings for each row execute procedure public.assert_workspace_relation();
create trigger expenses_campaign_workspace_check before insert or update on public.expenses for each row execute procedure public.assert_workspace_relation();
create trigger employee_advances_workspace_check before insert or update on public.employee_advances for each row execute procedure public.assert_workspace_relation();
create trigger payroll_runs_workspace_check before insert or update on public.payroll_runs for each row execute procedure public.assert_workspace_relation();
create trigger payroll_payments_workspace_check before insert or update on public.payroll_payments for each row execute procedure public.assert_workspace_relation();
create trigger advance_deductions_workspace_check before insert or update on public.advance_deductions for each row execute procedure public.assert_workspace_relation();
create trigger journal_lines_workspace_check before insert or update on public.journal_lines for each row execute procedure public.assert_workspace_relation();

create or replace function public.validate_journal_entry(target_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare total_debit numeric(14,2); total_credit numeric(14,2); line_count integer;
begin
  select coalesce(sum(debit),0),coalesce(sum(credit),0),count(*) into total_debit,total_credit,line_count from public.journal_lines where journal_entry_id=target_entry;
  if line_count<2 or total_debit<=0 or total_debit<>total_credit then raise exception 'Journal entry requires at least two lines with equal positive debit and credit totals'; end if;
end;
$$;
create or replace function public.post_journal_entry(target_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare target_workspace uuid; target_status text; target_date date;
begin
  select workspace_id,status,entry_date into target_workspace,target_status,target_date from public.journal_entries where id=target_entry for update;
  if target_workspace is null or not public.is_workspace_member(target_workspace) then raise exception 'Journal entry not found'; end if;
  if target_status<>'draft' then raise exception 'Only draft entries can be posted'; end if;
  if exists(select 1 from public.accounting_periods p where p.workspace_id=target_workspace and p.is_closed and target_date between p.period_start and p.period_end) then raise exception 'Accounting period is closed'; end if;
  perform public.validate_journal_entry(target_entry);
  update public.journal_entries set status='posted',posted_at=now() where id=target_entry;
end;
$$;
create or replace function public.protect_posted_accounting()
returns trigger language plpgsql set search_path = '' as $$
declare target_id uuid; target_status text;
begin
  if tg_table_name='journal_entries' then
    if tg_op='DELETE' then if old.status<>'draft' then raise exception 'Posted or reversed journal entries cannot be deleted'; end if; return old; end if;
    if old.status<>'draft' and new.status='reversed' and exists(select 1 from public.journal_entries r where r.reversal_of=old.id and r.status='posted') then return new; end if;
    if old.status<>'draft' and (new.entry_date is distinct from old.entry_date or new.description is distinct from old.description or new.status is distinct from old.status) then raise exception 'Posted or reversed journal entries are immutable'; end if;
    return new;
  end if;
  if tg_op='DELETE' then target_id:=old.journal_entry_id; else target_id:=new.journal_entry_id; end if;
  select status into target_status from public.journal_entries where id=target_id;
  if target_status<>'draft' then raise exception 'Posted journal lines are immutable'; end if;
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
create trigger journal_entries_immutable before update or delete on public.journal_entries for each row execute procedure public.protect_posted_accounting();
create trigger journal_lines_immutable before insert or update or delete on public.journal_lines for each row execute procedure public.protect_posted_accounting();
create unique index if not exists journal_entries_active_source_idx on public.journal_entries(workspace_id,source_type,source_id) where source_id is not null and status <> 'reversed';

create or replace function public.reverse_journal_entry(target_entry uuid, reversal_date date, reversal_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare target_workspace uuid; target_status text; reversal_id uuid;
begin
  select workspace_id,status into target_workspace,target_status from public.journal_entries where id=target_entry for update;
  if target_workspace is null or not public.is_workspace_member(target_workspace) then raise exception 'Journal entry not found'; end if;
  if target_status <> 'posted' then raise exception 'Only posted entries can be reversed'; end if;
  if exists(select 1 from public.accounting_periods p join public.journal_entries e on e.workspace_id=p.workspace_id where e.id=target_entry and p.is_closed and reversal_date between p.period_start and p.period_end) then raise exception 'Accounting period is closed'; end if;
  insert into public.journal_entries(workspace_id,entry_date,description,source_type,reversal_of,status)
  values(target_workspace,reversal_date,reversal_description,'reversal',target_entry,'draft') returning id into reversal_id;
  insert into public.journal_lines(workspace_id,journal_entry_id,account_id,description,debit,credit)
  select workspace_id,reversal_id,account_id,'قيد عكسي · '||coalesce(description,''),credit,debit
  from public.journal_lines where journal_entry_id=target_entry;
  perform public.validate_journal_entry(reversal_id);
  update public.journal_entries set status='posted',posted_at=now() where id=reversal_id;
  update public.journal_entries set status='reversed' where id=target_entry;
  return reversal_id;
end;
$$;
create or replace function public.close_accounting_period(target_period uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare target_workspace uuid;
begin
  select workspace_id into target_workspace from public.accounting_periods where id=target_period for update;
  if target_workspace is null or not public.is_workspace_member(target_workspace) then raise exception 'Period not found'; end if;
  if exists(select 1 from public.journal_entries e join public.accounting_periods p on p.id=target_period where e.workspace_id=target_workspace and e.status='draft' and e.entry_date between p.period_start and p.period_end) then raise exception 'Post or remove draft entries before closing the period'; end if;
  update public.accounting_periods set is_closed=true,closed_at=now() where id=target_period;
end;
$$;
revoke all on function public.post_journal_entry(uuid),public.close_accounting_period(uuid),public.reverse_journal_entry(uuid,date,text) from public,anon;
grant execute on function public.post_journal_entry(uuid),public.close_accounting_period(uuid),public.reverse_journal_entry(uuid,date,text) to authenticated;

grant select,insert,update,delete on public.ad_campaigns,public.booking_payments,public.booking_cost_payments,public.employees,public.employee_advances,public.payroll_runs,public.payroll_payments,public.advance_deductions,public.accounts,public.journal_entries,public.journal_lines,public.accounting_periods to authenticated;
alter table public.ad_campaigns enable row level security;
alter table public.booking_payments enable row level security;
alter table public.booking_cost_payments enable row level security;
alter table public.employees enable row level security;
alter table public.employee_advances enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_payments enable row level security;
alter table public.advance_deductions enable row level security;
alter table public.accounts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_lines enable row level security;
alter table public.accounting_periods enable row level security;

create policy "Members manage ad campaigns" on public.ad_campaigns for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage booking payments" on public.booking_payments for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage booking cost payments" on public.booking_cost_payments for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage employees" on public.employees for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage advances" on public.employee_advances for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage payroll runs" on public.payroll_runs for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage payroll payments" on public.payroll_payments for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage advance deductions" on public.advance_deductions for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members read accounts" on public.accounts for select to authenticated using((select public.is_workspace_member(workspace_id)));
create policy "Members add accounts" on public.accounts for insert to authenticated with check((select public.is_workspace_member(workspace_id)));
create policy "Members update accounts" on public.accounts for update to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members read journals" on public.journal_entries for select to authenticated using((select public.is_workspace_member(workspace_id)));
create policy "Members manage journals" on public.journal_entries for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members read journal lines" on public.journal_lines for select to authenticated using((select public.is_workspace_member(workspace_id)));
create policy "Members manage journal lines" on public.journal_lines for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
create policy "Members manage accounting periods" on public.accounting_periods for all to authenticated using((select public.is_workspace_member(workspace_id))) with check((select public.is_workspace_member(workspace_id)));
