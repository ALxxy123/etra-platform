-- EXPLAIN (ANALYZE, BUFFERS) for the audit's candidate queries. Isolated etra_scale* only; ids are synthetic.
\set ON_ERROR_STOP on
do $$ begin if current_database() not like 'etra\_scale%' then raise exception 'isolated etra_scale* only'; end if; end $$;
select id as uid_heavy from bench_users where n = 1 \gset
select id as uid from bench_users where n = 25000 \gset
select id as cur from bench_enroll where n = 50000 \gset
select id as eid from bench_enroll where n = 60000 \gset
select h as th from bench_tokens where n = 70000 \gset
\echo '### Q01 unread count (heavy user)'
explain (analyze, buffers, costs off, timing on, summary on) select count(*) from notifications where "userId" = :'uid_heavy' and "isRead" = false;
\echo '### Q02 notification list (heavy user)'
explain (analyze, buffers, costs off, timing on, summary on) select * from notifications where "userId" = :'uid_heavy' order by "createdAt" desc limit 20;
\echo '### Q03 refresh token lookup'
explain (analyze, buffers, costs off, summary on) select * from refresh_tokens where "tokenHash" = :'th' and "revokedAt" is null;
\echo '### Q05 settlement scan'
explain (analyze, buffers, costs off, summary on) select * from payments where "settlementPending" and ("settlementRetryAt" is null or "settlementRetryAt" <= now()) and status in ('PAID','REFUNDED') order by "settlementRetryAt" asc, id asc limit 50;
\echo '### Q06 tabby scan'
explain (analyze, buffers, costs off, summary on) select * from payments where provider = 'TABBY' and status = 'PENDING' and "moyasarPaymentId" is not null and "createdAt" between now() - interval '7 days' and now() - interval '10 minutes' order by "createdAt" asc limit 50;
\echo '### Q07 abandoned checkout scan'
explain (analyze, buffers, costs off, summary on) select * from payments where status = 'PENDING' and "createdAt" <= now() - interval '30 minutes' and "checkoutKey" is not null and "checkoutUrl" is not null and "checkoutExpiresAt" >= now() + interval '15 minutes' and "checkoutSupersededAt" is null and "linkDeactivatedAt" is null and "linkDeactivationError" is null and "checkoutClosedAt" is null order by "createdAt" asc limit 20;
\echo '### Q08 student enrollments'
explain (analyze, buffers, costs off, summary on) select e.*, c.title from enrollments e join courses c on c.id = e."courseId" where e."studentId" = :'uid' and e."deletedAt" is null order by e."enrolledAt" desc;
\echo '### Q09 lifecycle discovery page (200)'
explain (analyze, buffers, costs off, summary on) select e.id, e."studentId", e."courseId", e.status, e."expiresAt", c.title from enrollments e join courses c on c.id = e."courseId" where e."deletedAt" is null and e.status in ('ACTIVE','COMPLETED') and (e."expiresAt" is null or e."expiresAt" > now() - interval '3 days') and c."deletedAt" is null and c.status = 'PUBLISHED' and e.id > :'cur' order by e.id asc limit 200;
\echo '### Q10 user payments'
explain (analyze, buffers, costs off, summary on) select * from payments where "userId" = :'uid' order by "createdAt" desc limit 20;
\echo '### Q11 revenue report 30d'
explain (analyze, buffers, costs off, summary on) select date_trunc('day', "paidAt") d, sum(amount), count(*) from payments where status = 'PAID' and "paidAt" >= now() - interval '30 days' group by 1 order by 1;
\echo '### Q12 admin payments list (PAID)'
explain (analyze, buffers, costs off, summary on) select p.*, u.email from payments p join users u on u.id = p."userId" where p.status = 'PAID' order by p."createdAt" desc limit 20 offset 0;
\echo '### Q14 lesson progress by enrollment'
explain (analyze, buffers, costs off, summary on) select * from lesson_progress where "enrollmentId" = :'eid';
\echo '### Q16 admin users list'
explain (analyze, buffers, costs off, summary on) select * from users where role = 'STUDENT' and "deletedAt" is null order by "createdAt" desc limit 20 offset 0;
\echo '### Q17 user search ILIKE'
explain (analyze, buffers, costs off, summary on) select id, email, "fullName" from users where "deletedAt" is null and ("fullName" ilike '%Scale User 123%' or email ilike '%scale123@%') limit 20;
\echo '### Q13 purge expired refresh tokens (rolled back)'
begin;
explain (analyze, buffers, costs off, summary on) delete from refresh_tokens where "expiresAt" < now() - interval '7 days' or "revokedAt" < now() - interval '7 days';
rollback;
