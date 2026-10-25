-- helper tables so pgbench scripts can pick real ids without reading data into logs. Isolated copies only.
\set ON_ERROR_STOP on
do $$ begin if current_database() not like 'etra\_scale%' then raise exception 'isolated etra_scale* only'; end if; end $$;
drop table if exists bench_users, bench_enroll, bench_tokens;
create table bench_users as select row_number() over (order by id)::int as n, id from users where email like 'scale%@scale.invalid';
create unique index on bench_users (n);
create table bench_enroll as select row_number() over (order by e.id)::int as n, e.id, e."studentId" from enrollments e join users u on u.id = e."studentId" where u.email like 'scale%@scale.invalid';
create unique index on bench_enroll (n);
create table bench_tokens as select row_number() over (order by id)::int as n, "tokenHash" as h from refresh_tokens;
create unique index on bench_tokens (n);
analyze;
