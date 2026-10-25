\set n random_zipfian(1, 50000, 1.05)
SELECT id AS uid FROM bench_users WHERE n = :n \gset
SELECT e.*, c.title FROM enrollments e JOIN courses c ON c.id = e."courseId" WHERE e."studentId" = ':uid' AND e."deletedAt" IS NULL ORDER BY e."enrolledAt" DESC;
