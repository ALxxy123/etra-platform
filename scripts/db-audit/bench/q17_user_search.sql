\set k random(1, 50000)
SELECT id, email, "fullName" FROM users WHERE "deletedAt" IS NULL AND ("fullName" ILIKE '%Scale User ' || :k || '%' OR email ILIKE '%scale' || :k || '@%') LIMIT 20;
