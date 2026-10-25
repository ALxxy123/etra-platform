\set n random_zipfian(1, 50000, 1.05)
SELECT id AS uid FROM bench_users WHERE n = :n \gset
SELECT count(*) FROM notifications WHERE "userId" = ':uid' AND "isRead" = false;
