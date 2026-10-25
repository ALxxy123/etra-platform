\set n random(1, 99999)
SELECT id AS eid FROM bench_enroll WHERE n = :n \gset
SELECT * FROM lesson_progress WHERE "enrollmentId" = ':eid';
