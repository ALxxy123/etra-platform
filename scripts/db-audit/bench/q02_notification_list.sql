\set n random_zipfian(1, 50000, 1.05)
SELECT id AS uid FROM bench_users WHERE n = :n \gset
SELECT * FROM notifications WHERE "userId" = ':uid' ORDER BY "createdAt" DESC LIMIT 20 OFFSET 0;
