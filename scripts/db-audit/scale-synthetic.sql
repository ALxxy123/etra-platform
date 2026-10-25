-- Synthetic scale-up for an ISOLATED copy only (never run against CranL).
-- Purpose: give EXPLAIN / load tests realistic row counts (~50x the 2026-10-25 production size).
-- All rows are fabricated: no production values are copied except existing ids used as foreign-key targets.
--
-- Guard: refuses to run unless the database name starts with 'etra_scale'.
\set ON_ERROR_STOP on
do $$ begin
  if current_database() not like 'etra\_scale%' then
    raise exception 'refusing to scale % (only etra_scale* databases)', current_database();
  end if;
end $$;

set synchronous_commit = off;
set statement_timeout = 0;

-- users: 1,014 -> ~51,000
insert into users (id, email, "fullName", role, status, "createdAt", "updatedAt", "emailVerifiedAt", "sessionVersion")
select gen_random_uuid(), 'scale' || g || '@scale.invalid', 'Scale User ' || g, 'STUDENT', 'ACTIVE',
       now() - random() * interval '400 days', now(), now() - random() * interval '399 days', 0
from generate_series(1, 50000) g;

-- enrollments: 833 -> ~100,000 (two per synthetic student, distinct courses)
with c as (select array_agg(id order by id) as ids from courses where "deletedAt" is null),
     u as (select id, row_number() over (order by id) as rn from users where email like 'scale%@scale.invalid')
insert into enrollments (id, "studentId", "courseId", status, "progressPercent", "enrolledAt", "createdAt", "updatedAt", "expiresAt")
select gen_random_uuid(), u.id, c.ids[1 + ((u.rn + k) % array_length(c.ids, 1))::int],
       (array['ACTIVE','ACTIVE','ACTIVE','COMPLETED','EXPIRED','CANCELLED'])[1 + (random() * 5)::int]::"EnrollmentStatus",
       (random() * 100)::int, now() - random() * interval '300 days', now() - random() * interval '300 days', now(),
       case when random() < 0.5 then now() + random() * interval '300 days' else null end
from u cross join c cross join generate_series(0, 1) k;

-- notifications: 7,656 -> ~1,000,000 (skewed: a few heavy users)
create temp table _u as select id, row_number() over (order by id) as rn from users;
create unique index on _u (rn);
insert into notifications (id, "userId", type, title, message, "isRead", "createdAt")
select gen_random_uuid(), (select id from _u where rn = s.r),
       (array['SYSTEM','ENROLLMENT','PAYMENT','ASSIGNMENT','COURSE_UPDATE','BADGE'])[1 + (random() * 5)::int]::"NotificationType",
       'title ' || s.g, 'message ' || s.g, random() < 0.7, now() - random() * interval '200 days'
from (select g, 1 + floor(power(random(), 2) * 51000)::int as r from generate_series(1, 1000000) g) s;  -- power(): skew => heavy users

-- payments: 94 -> ~20,000 (mostly PAID, some PENDING/REFUNDED, a few settlementPending)
with c as (select array_agg(id order by id) as ids from courses where "deletedAt" is null)
insert into payments (id, "userId", type, status, provider, amount, currency, "courseId", "createdAt", "updatedAt", "paidAt",
                      "settlementPending", "settlementRetryAt", "checkoutKey", "checkoutExpiresAt", "moyasarPaymentId")
select gen_random_uuid(), _u.id, 'ONE_TIME',
       st.s::"PaymentStatus", (array['STREAMPAY','TABBY','STREAMPAY','OFFLINE'])[1 + (random() * 3)::int]::"PaymentProvider",
       (50 + random() * 450)::numeric(10,2), 'SAR', c.ids[1 + (random() * (array_length(c.ids,1) - 1))::int],
       now() - random() * interval '300 days', now(), case when st.s = 'PAID' then now() - random() * interval '300 days' end,
       (st.s in ('PAID','REFUNDED') and random() < 0.002), case when random() < 0.001 then now() - interval '1 minute' end,
       'ck-' || st.g, now() + interval '1 hour', case when random() < 0.7 then 'pay_' || st.g end
from (select g, 1 + (random() * 50999)::int as r, (array['PAID','PAID','PAID','PAID','PENDING','PENDING','FAILED','REFUNDED'])[1 + (random() * 7)::int] as s from generate_series(1, 20000) g) st
cross join c
join _u on _u.rn = st.r;

-- refresh_tokens: ~ 150,000
insert into refresh_tokens (id, "userId", "tokenHash", "expiresAt", "createdAt", "sessionVersion", "revokedAt")
select gen_random_uuid(), _u.id, md5(s.g::text || random()::text), now() + (random() * 60 - 20) * interval '1 day',
       now() - random() * interval '60 days', 0, case when random() < 0.3 then now() - random() * interval '30 days' end
from (select g, 1 + (random() * 50999)::int as r from generate_series(1, 150000) g) s join _u on _u.rn = s.r;

-- lesson_progress: 38 -> ~300,000
with l as (select array_agg(id order by id) as ids from lessons), e as (select id, "studentId", row_number() over (order by id) as rn from enrollments)
insert into lesson_progress (id, "enrollmentId", "lessonId", "studentId", status, "watchedSeconds", "createdAt", "updatedAt")
select gen_random_uuid(), e.id, l.ids[1 + ((e.rn + k) % array_length(l.ids, 1))::int], e."studentId",
       (array['NOT_STARTED','IN_PROGRESS','COMPLETED'])[1 + (random() * 2)::int]::"ProgressStatus", (random() * 3600)::int, now(), now()
from e cross join l cross join generate_series(0, 2) k
on conflict do nothing;

analyze;
select 'users=' || (select count(*) from users) || ' enrollments=' || (select count(*) from enrollments) ||
       ' notifications=' || (select count(*) from notifications) || ' payments=' || (select count(*) from payments) ||
       ' refresh_tokens=' || (select count(*) from refresh_tokens) || ' lesson_progress=' || (select count(*) from lesson_progress) as scaled;
