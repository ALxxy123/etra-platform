-- Candidate optimisations, EXPERIMENT ONLY on an isolated etra_scale_after* copy. Never run on CranL.
-- Each block is independent and reversible (see the DROP in the trailing comment of each block).
\set ON_ERROR_STOP on
do $$ begin if current_database() not like 'etra\_scale\_after%' then raise exception 'isolated etra_scale_after* only'; end if; end $$;

-- E1: abandoned-checkout + Tabby scans read every PENDING row on each run (Rows Removed by Filter ~ #pending).
--     Partial index shaped like the abandoned-checkout predicate; Tabby scan keeps using status/createdAt.
--     Rollback: DROP INDEX payments_open_checkout_idx;
create index payments_open_checkout_idx on payments ("createdAt")
  where status = 'PENDING' and "checkoutKey" is not null and "checkoutSupersededAt" is null
    and "linkDeactivatedAt" is null and "linkDeactivationError" is null and "checkoutClosedAt" is null;

-- E2: admin payments list sorts after joining; (status, createdAt desc, id desc) serves the filtered, ordered page
--     and makes payments_status_idx redundant (keep it until E2 proves itself in production statistics).
--     Rollback: DROP INDEX payments_status_created_idx;
create index payments_status_created_idx on payments (status, "createdAt" desc, id desc);

-- E3: admin users list (role filter + newest first).
--     Rollback: DROP INDEX users_role_created_idx;
create index users_role_created_idx on users (role, "createdAt" desc) where "deletedAt" is null;

-- E4: notification unread badge: (userId, isRead) already exists; unread LIST wants createdAt too.
--     Rollback: DROP INDEX notifications_user_unread_idx;
create index notifications_user_unread_idx on notifications ("userId", "createdAt" desc) where "isRead" = false;

analyze payments; analyze users; analyze notifications;
