-- Takes back 20261202000000_plan_versions.sql: the table is as it was before.
--
-- Every plan stays, the versions that were deleted in the app included (they become
-- ordinary rows again). The app then opens the plan called "main", as it did before.

alter table public.plans drop column if exists is_current;
alter table public.plans drop column if exists deleted_at;
