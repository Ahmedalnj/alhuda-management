-- Split payments for booking delivery, printing, and additional costs.
-- Existing booking cost totals remain on public.bookings; this ledger records settlement allocations.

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
create index if not exists booking_cost_payments_workspace_booking_idx
  on public.booking_cost_payments(workspace_id,booking_id,payment_date);

insert into public.booking_cost_payments(workspace_id,booking_id,cost_type,payment_date,amount,cash_amount,card_amount,bank_amount,notes)
select b.workspace_id,b.id,'transport',b.event_date,b.transport_cost,
       case when b.cost_payment_method='Cash' then b.transport_cost else 0 end,
       case when b.cost_payment_method='Card' then b.transport_cost else 0 end,
       case when b.cost_payment_method='Bank' then b.transport_cost else 0 end,'ترحيل تكلفة النقل المسددة سابقاً'
from public.bookings b where b.transport_cost>0 and b.cost_payment_method is not null
  and not exists(select 1 from public.booking_cost_payments p where p.booking_id=b.id and p.cost_type='transport')
union all
select b.workspace_id,b.id,'printing',b.event_date,b.printing_cost,
       case when b.cost_payment_method='Cash' then b.printing_cost else 0 end,
       case when b.cost_payment_method='Card' then b.printing_cost else 0 end,
       case when b.cost_payment_method='Bank' then b.printing_cost else 0 end,'ترحيل تكلفة الطباعة المسددة سابقاً'
from public.bookings b where b.printing_cost>0 and b.cost_payment_method is not null
  and not exists(select 1 from public.booking_cost_payments p where p.booking_id=b.id and p.cost_type='printing')
union all
select b.workspace_id,b.id,'additional',b.event_date,b.additional_cost,
       case when b.cost_payment_method='Cash' then b.additional_cost else 0 end,
       case when b.cost_payment_method='Card' then b.additional_cost else 0 end,
       case when b.cost_payment_method='Bank' then b.additional_cost else 0 end,'ترحيل التكاليف الإضافية المسددة سابقاً'
from public.bookings b where b.additional_cost>0 and b.cost_payment_method is not null
  and not exists(select 1 from public.booking_cost_payments p where p.booking_id=b.id and p.cost_type='additional');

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
  elsif tg_table_name in ('booking_payments','booking_cost_payments') then
    select workspace_id into target_workspace from public.bookings where id=new.booking_id;
  elsif tg_table_name in ('employee_advances','payroll_runs') then
    select workspace_id into target_workspace from public.employees where id=new.employee_id;
  elsif tg_table_name='payroll_payments' then
    select workspace_id into target_workspace from public.payroll_runs where id=new.payroll_run_id;
  elsif tg_table_name='advance_deductions' then
    select workspace_id into target_workspace from public.employee_advances where id=new.advance_id;
  elsif tg_table_name='journal_lines' then
    select workspace_id into target_workspace from public.journal_entries where id=new.journal_entry_id;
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

drop trigger if exists booking_cost_payments_workspace_check on public.booking_cost_payments;
create trigger booking_cost_payments_workspace_check before insert or update on public.booking_cost_payments
  for each row execute procedure public.assert_workspace_relation();
grant select,insert,update,delete on public.booking_cost_payments to authenticated;
alter table public.booking_cost_payments enable row level security;
drop policy if exists "Members manage booking cost payments" on public.booking_cost_payments;
create policy "Members manage booking cost payments" on public.booking_cost_payments for all to authenticated
  using((select public.is_workspace_member(workspace_id)))
  with check((select public.is_workspace_member(workspace_id)));

