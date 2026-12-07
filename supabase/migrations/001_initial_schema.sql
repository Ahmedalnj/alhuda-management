-- Alhuda Management: workspace-owned data with row-level security.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Alhuda Workspace' check (length(name) between 1 and 120),
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.business_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  opening_cash numeric(14,2) not null default 0 check (opening_cash >= 0),
  opening_bank numeric(14,2) not null default 0 check (opening_bank >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_name text not null check (length(client_name) between 1 and 160),
  phone text,
  event_date date not null,
  booking_items text,
  booking_value numeric(14,2) not null default 0 check (booking_value >= 0),
  deposit_amount numeric(14,2) not null default 0 check (deposit_amount >= 0 and deposit_amount <= booking_value),
  deposit_date date,
  transport_cost numeric(14,2) not null default 0 check (transport_cost >= 0),
  printing_cost numeric(14,2) not null default 0 check (printing_cost >= 0),
  additional_cost numeric(14,2) not null default 0 check (additional_cost >= 0),
  cost_payment_method text check (cost_payment_method in ('Cash', 'Bank')),
  status text not null default 'Pending' check (status in ('Pending', 'Confirmed', 'Completed', 'Cancelled')),
  deposit_payment_method text check (deposit_payment_method in ('Cash', 'Bank')),
  balance_payment_method text check (balance_payment_method in ('Cash', 'Bank')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  expense_date date not null,
  expense_type text not null,
  description text not null check (length(description) between 1 and 240),
  amount numeric(14,2) not null check (amount >= 0),
  payment_method text not null check (payment_method in ('Cash', 'Bank')),
  linked_booking_id uuid references public.bookings(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(name) between 1 and 180),
  category text not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_cost numeric(14,2) not null default 0 check (unit_cost >= 0),
  purchase_date date not null,
  payment_method text not null check (payment_method in ('Cash', 'Bank')),
  status text not null default 'Available' check (status in ('Available', 'Rented', 'Maintenance', 'Damaged', 'Retired')),
  rental_count integer not null default 0 check (rental_count >= 0),
  total_revenue numeric(14,2) not null default 0 check (total_revenue >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  transfer_date date not null,
  transfer_type text not null check (transfer_type in ('Cash to Bank', 'Bank to Cash', 'Owner Withdrawal (Cash)', 'Capital Injection (Cash)', 'Owner Withdrawal (Bank)', 'Capital Injection (Bank)')),
  amount numeric(14,2) not null check (amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bookings_workspace_event_date_idx on public.bookings(workspace_id, event_date desc);
create index if not exists bookings_workspace_status_idx on public.bookings(workspace_id, status);
create index if not exists expenses_workspace_date_idx on public.expenses(workspace_id, expense_date desc);
create index if not exists assets_workspace_purchase_date_idx on public.assets(workspace_id, purchase_date desc);
create index if not exists transfers_workspace_date_idx on public.transfers(workspace_id, transfer_date desc);

create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members as member
    where member.workspace_id = target_workspace
      and member.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_workspace_member(uuid) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated;

create or replace function public.create_default_workspace_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_workspace_id uuid;
  requested_name text;
begin
  requested_name := nullif(trim(new.raw_user_meta_data ->> 'business_name'), '');
  insert into public.workspaces(name)
  values (coalesce(requested_name, 'Alhuda Workspace'))
  returning id into new_workspace_id;

  insert into public.workspace_members(workspace_id, user_id, role)
  values (new_workspace_id, new.id, 'owner');

  insert into public.business_settings(workspace_id, opening_cash, opening_bank)
  values (new_workspace_id, 0, 0);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_alhuda on auth.users;
create trigger on_auth_user_created_alhuda
  after insert on auth.users
  for each row execute procedure public.create_default_workspace_for_new_user();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger business_settings_set_updated_at before update on public.business_settings for each row execute procedure public.set_updated_at();
create trigger bookings_set_updated_at before update on public.bookings for each row execute procedure public.set_updated_at();
create trigger expenses_set_updated_at before update on public.expenses for each row execute procedure public.set_updated_at();
create trigger assets_set_updated_at before update on public.assets for each row execute procedure public.set_updated_at();
create trigger transfers_set_updated_at before update on public.transfers for each row execute procedure public.set_updated_at();

-- Exposed tables are locked down first. Signed-in users receive only the operations
-- needed by the app, with every row further restricted by the policies below.
revoke all on public.workspaces, public.workspace_members, public.business_settings,
  public.bookings, public.expenses, public.assets, public.transfers from public, anon, authenticated;

grant select on public.workspaces, public.workspace_members to authenticated;
grant select, insert, update on public.business_settings to authenticated;
grant select, insert, update, delete on public.bookings, public.expenses, public.assets, public.transfers to authenticated;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.business_settings enable row level security;
alter table public.bookings enable row level security;
alter table public.expenses enable row level security;
alter table public.assets enable row level security;
alter table public.transfers enable row level security;

create policy "Members can view their workspaces" on public.workspaces for select to authenticated
  using ((select public.is_workspace_member(id)));
create policy "Users can view their own memberships" on public.workspace_members for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Members can view workspace settings" on public.business_settings for select to authenticated
  using ((select public.is_workspace_member(workspace_id)));
create policy "Members can create workspace settings" on public.business_settings for insert to authenticated
  with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can update workspace settings" on public.business_settings for update to authenticated
  using ((select public.is_workspace_member(workspace_id))) with check ((select public.is_workspace_member(workspace_id)));

create policy "Members can read bookings" on public.bookings for select to authenticated using ((select public.is_workspace_member(workspace_id)));
create policy "Members can add bookings" on public.bookings for insert to authenticated with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can edit bookings" on public.bookings for update to authenticated using ((select public.is_workspace_member(workspace_id))) with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can delete bookings" on public.bookings for delete to authenticated using ((select public.is_workspace_member(workspace_id)));

create policy "Members can read expenses" on public.expenses for select to authenticated using ((select public.is_workspace_member(workspace_id)));
create policy "Members can add expenses" on public.expenses for insert to authenticated with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can edit expenses" on public.expenses for update to authenticated using ((select public.is_workspace_member(workspace_id))) with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can delete expenses" on public.expenses for delete to authenticated using ((select public.is_workspace_member(workspace_id)));

create policy "Members can read assets" on public.assets for select to authenticated using ((select public.is_workspace_member(workspace_id)));
create policy "Members can add assets" on public.assets for insert to authenticated with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can edit assets" on public.assets for update to authenticated using ((select public.is_workspace_member(workspace_id))) with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can delete assets" on public.assets for delete to authenticated using ((select public.is_workspace_member(workspace_id)));

create policy "Members can read transfers" on public.transfers for select to authenticated using ((select public.is_workspace_member(workspace_id)));
create policy "Members can add transfers" on public.transfers for insert to authenticated with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can edit transfers" on public.transfers for update to authenticated using ((select public.is_workspace_member(workspace_id))) with check ((select public.is_workspace_member(workspace_id)));
create policy "Members can delete transfers" on public.transfers for delete to authenticated using ((select public.is_workspace_member(workspace_id)));

-- Foreign keys alone do not enforce tenant boundaries. This trigger prevents
-- attaching an expense to a booking from a different workspace.
create or replace function public.check_expense_booking_workspace()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.linked_booking_id is not null and not exists (
    select 1 from public.bookings as booking
    where booking.id = new.linked_booking_id and booking.workspace_id = new.workspace_id
  ) then
    raise exception 'Linked booking must belong to the same workspace';
  end if;
  return new;
end;
$$;
create trigger expenses_check_booking_workspace before insert or update on public.expenses
  for each row execute procedure public.check_expense_booking_workspace();
