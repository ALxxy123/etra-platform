-- Owner-requested editable taxonomy only. No track, launch state, grant or payment
-- is created. Preserve existing names, descriptions and archive decisions.
INSERT INTO "guidance_domains" ("id", "slug", "name", "description", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'software-engineering', 'هندسة البرمجيات',
       'تحليل المتطلبات وتصميم البرمجيات وبناؤها واختبارها وصيانتها.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "guidance_domains"
  WHERE "slug" = 'software-engineering' OR trim("name") = 'هندسة البرمجيات'
)
ON CONFLICT ("slug") DO NOTHING;
