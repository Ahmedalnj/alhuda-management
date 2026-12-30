-- Workspace-managed choices for expenses, assets, and advertising platforms.
create table if not exists public.custom_categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  group_key text not null check (group_key in ('expense_type','asset_category','ad_platform')),
  name text not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (workspace_id,group_key,name)
);
create index if not exists custom_categories_workspace_group_idx
  on public.custom_categories(workspace_id,group_key,name);
grant select,insert,update,delete on public.custom_categories to authenticated;
alter table public.custom_categories enable row level security;
drop policy if exists "Members manage custom categories" on public.custom_categories;
create policy "Members manage custom categories" on public.custom_categories for all to authenticated
  using((select public.is_workspace_member(workspace_id)))
  with check((select public.is_workspace_member(workspace_id)));
