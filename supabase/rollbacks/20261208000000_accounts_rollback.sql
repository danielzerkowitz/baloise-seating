-- Takes back 20261208000000_accounts.sql: no sign-in any more, anyone who has the app can
-- read and change the plan again (not delete it), as before.
--
-- Every plan stays. The accounts table goes, with who was an editor or the administrator;
-- the users themselves stay in Supabase (Authentication > Users). Use it with an app from
-- before the sign-in: the app with sign-in keeps asking for one.

drop policy if exists "Accounts read plans" on public.plans;
drop policy if exists "Editors add plans" on public.plans;
drop policy if exists "Editors change plans" on public.plans;

drop policy if exists "Anyone can read plans" on public.plans;
create policy "Anyone can read plans" on public.plans
  for select to anon, authenticated using (true);

drop policy if exists "Anyone can add plans" on public.plans;
create policy "Anyone can add plans" on public.plans
  for insert to anon, authenticated with check (true);

drop policy if exists "Anyone can change plans" on public.plans;
create policy "Anyone can change plans" on public.plans
  for update to anon, authenticated using (true) with check (true);

grant select, insert, update on public.plans to anon, authenticated;
revoke delete on public.plans from anon, authenticated;

drop trigger if exists accounts_add on auth.users;
drop trigger if exists accounts_check_email on auth.users;
drop table if exists public.accounts;
drop function if exists public.account_remove(uuid);
drop function if exists public.account_role();
drop function if exists public.accounts_add();
drop function if exists public.accounts_check_email();
