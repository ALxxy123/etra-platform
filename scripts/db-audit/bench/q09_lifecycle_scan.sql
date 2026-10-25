\set n random(1, 99999)
SELECT id AS cur FROM bench_enroll WHERE n = :n \gset
SELECT e.id, e."studentId", e."courseId", e.status, e."expiresAt", c.title FROM enrollments e JOIN courses c ON c.id = e."courseId" WHERE e."deletedAt" IS NULL AND e.status IN ('ACTIVE','COMPLETED') AND (e."expiresAt" IS NULL OR e."expiresAt" > now() - interval '3 days') AND c."deletedAt" IS NULL AND c.status = 'PUBLISHED' AND e.id > ':cur' ORDER BY e.id ASC LIMIT 200;
