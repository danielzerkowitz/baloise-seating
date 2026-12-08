-- Sign-in: the plan is only for people with an account. Run this once in the Supabase SQL
-- editor, after 20261202000000_plan_versions.sql. To take it back, run
-- supabase/rollbacks/20261208000000_accounts_rollback.sql.
--
-- Anyone can make an account with an address at baloise.be and a password of their own.
-- Nothing proves the address is theirs (no mail is sent), so a new account opens nothing:
-- it waits until the administrator lets it in. The administrator also decides who may
-- change the plan, can block an account, and can remove one (a forgotten password: remove
-- the account, and its owner makes it again).
--
--   pending  opens nothing (what every new account is)
--   viewer   reads the plan
--   editor   reads and changes the plan and its versions
--   admin    an editor who also sees all accounts, sets their role, blocks and removes them
--
-- From here on the publishable (anon) key alone reads and changes nothing: an app from
-- before the sign-in stops working until the new one is deployed.
--
-- After making your own account in the app, make yourself the administrator (the one
-- statement at the bottom of this file).

create table if not exists public.accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  role       text not null default 'pending' check (role in ('pending', 'viewer', 'editor', 'admin')),
  blocked    boolean not null default false,
  created_at timestamptz not null default now()
);

-- Only addresses at baloise.be get an account. Supabase reports a refusal here as
-- "Database error saving new user"; the app checks the address first and says it plainly.
create or replace function public.accounts_check_email() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if split_part(lower(coalesce(new.email, '')), '@', 2) <> 'baloise.be' then
    raise exception 'Only addresses at baloise.be can have an account.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists accounts_check_email on auth.users;
create trigger accounts_check_email before insert or update of email on auth.users
  for each row execute function public.accounts_check_email();

-- Every user has an account row, made with the user.
create or replace function public.accounts_add() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.accounts (user_id, email)
  values (new.id, lower(new.email))
  on conflict (user_id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists accounts_add on auth.users;
create trigger accounts_add after insert or update of email on auth.users
  for each row execute function public.accounts_add();

-- Users from before this file.
insert into public.accounts (user_id, email)
select id, lower(email) from auth.users where email is not null
on conflict (user_id) do nothing;

-- The role of whoever asks, or null: not signed in, no account, or blocked.
create or replace function public.account_role() returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.accounts where user_id = (select auth.uid()) and not blocked
$$;

revoke execute on function public.accounts_check_email() from public, anon, authenticated;
revoke execute on function public.accounts_add() from public, anon, authenticated;
revoke execute on function public.account_role() from public, anon;
grant execute on function public.account_role() to authenticated;

-- Removes an account, user and all: for the administrator, and never their own. The
-- address is free again afterwards.
create or replace function public.account_remove(target uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  if (select public.account_role()) is distinct from 'admin' then
    raise exception 'Only the administrator can remove accounts.' using errcode = 'insufficient_privilege';
  end if;
  if target = (select auth.uid()) then
    raise exception 'The administrator cannot remove their own account.' using errcode = 'insufficient_privilege';
  end if;
  delete from auth.users where id = target;
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke execute on function public.account_remove(uuid) from public, anon;
grant execute on function public.account_remove(uuid) to authenticated;

-- Accounts: everyone reads their own, the administrator reads all and changes the role and
-- the block of everyone but themselves (so there is always an administrator left).
alter table public.accounts enable row level security;

drop policy if exists "Own account, or all for the administrator" on public.accounts;
create policy "Own account, or all for the administrator" on public.accounts
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.account_role()) = 'admin');

drop policy if exists "The administrator changes other accounts" on public.accounts;
create policy "The administrator changes other accounts" on public.accounts
  for update to authenticated
  using ((select public.account_role()) = 'admin' and user_id <> (select auth.uid()))
  with check ((select public.account_role()) = 'admin' and user_id <> (select auth.uid()));

revoke all on public.accounts from anon, authenticated;
grant select on public.accounts to authenticated;
grant update (role, blocked) on public.accounts to authenticated;

-- Plans: accounts that were let in read, editors and the administrator add and change.
-- Still nobody deletes.
drop policy if exists "Anyone can read plans" on public.plans;
drop policy if exists "Anyone can add plans" on public.plans;
drop policy if exists "Anyone can change plans" on public.plans;

drop policy if exists "Accounts read plans" on public.plans;
create policy "Accounts read plans" on public.plans
  for select to authenticated
  using ((select public.account_role()) in ('viewer', 'editor', 'admin'));

drop policy if exists "Editors add plans" on public.plans;
create policy "Editors add plans" on public.plans
  for insert to authenticated
  with check ((select public.account_role()) in ('editor', 'admin'));

drop policy if exists "Editors change plans" on public.plans;
create policy "Editors change plans" on public.plans
  for update to authenticated
  using ((select public.account_role()) in ('editor', 'admin'))
  with check ((select public.account_role()) in ('editor', 'admin'));

revoke all on public.plans from anon, authenticated;
grant select, insert, update on public.plans to authenticated;

-- After making your own account in the app, run this once with your address:
--
--   update public.accounts set role = 'admin' where email = 'you@baloise.be';
