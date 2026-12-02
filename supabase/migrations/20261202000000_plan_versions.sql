-- Versions of the plan: every row of `plans` is one named version (the name is the plan's
-- own name, inside `data`). Run this once in the Supabase SQL editor, after
-- 20261127000000_plans.sql.
--
-- It only adds two columns. Rows and columns that are already there are left as they are,
-- and an app that does not know versions yet keeps working. To take it back, run
-- supabase/rollbacks/20261202000000_plan_versions_rollback.sql.

-- Set when a version is deleted in the app. The row stays, so a deleted version can be
-- brought back: there is no sign-in, and the app may still never really delete a plan.
alter table public.plans add column if not exists deleted_at timestamptz;

-- The version that opens for everyone who uses the link without naming a version. The app
-- keeps this to one row; when no row has it, the plan called "main" opens.
alter table public.plans add column if not exists is_current boolean not null default false;
