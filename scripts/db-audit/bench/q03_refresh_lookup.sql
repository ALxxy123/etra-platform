\set n random(1, 150000)
SELECT h AS th FROM bench_tokens WHERE n = :n \gset
SELECT * FROM refresh_tokens WHERE "tokenHash" = ':th' AND "revokedAt" IS NULL;
