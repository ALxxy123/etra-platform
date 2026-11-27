BEGIN;

ALTER TABLE "network_live_attempts" ADD COLUMN "firstPassedAt" TIMESTAMP(3);

-- Preserve existing successful attempts. Older rows have no grading timestamp
-- separate from their last update.
UPDATE "network_live_attempts"
SET "firstPassedAt" = "updatedAt"
WHERE "passed" = true AND NOT "preview";

-- Replace the outdated introduction while preserving the rest of the syllabus.
UPDATE "courses"
SET
  "title" = replace("title", 'لأسياسات شبكات المؤسسات', 'لأساسيات شبكات المؤسسات'),
  "shortDescription" = replace(
    "shortDescription",
    'ينتهي المتدرب بتصميم شبكة مؤسسة صغيرة وفق نموذج Three Tier في Cisco Packet Tracer وشرح قراراته الفنية في عرض قصير.',
    'يطبّق المتدرّب داخل مختبرات إترا المستضافة على خوادمها باستخدام Cisco IOL، ويختتم المعسكر بتصميم شبكة مؤسسة وفق نموذج Three-Tier وتوثيق قراراته الفنية.'
  ),
  "description" = replace(
    "description",
    'ينتهي المتدرب بتصميم شبكة مؤسسة صغيرة وفق نموذج Three Tier في Cisco Packet Tracer وشرح قراراته الفنية في عرض قصير.',
    'يطبّق المتدرّب داخل مختبرات إترا المستضافة على خوادمها باستخدام Cisco IOL، ويختتم المعسكر بتصميم شبكة مؤسسة وفق نموذج Three-Tier وتوثيق قراراته الفنية.'
  ),
  "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
WHERE "slug" = 'enterprise-networking-fundamentals-bootcamp'
  AND "kind" = 'BOOTCAMP'
  AND "deletedAt" IS NULL
  AND (
    "title" LIKE '%لأسياسات شبكات المؤسسات%'
    OR "shortDescription" LIKE '%وفق نموذج Three Tier في Cisco Packet Tracer وشرح قراراته الفنية في عرض قصير.%'
    OR "description" LIKE '%وفق نموذج Three Tier في Cisco Packet Tracer وشرح قراراته الفنية في عرض قصير.%'
  );

COMMIT;
