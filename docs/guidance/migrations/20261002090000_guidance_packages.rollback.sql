-- تراجع هجرة 20261002090000_guidance_packages («إرشاد إترا» — الباقات والاشتراك ودفتر الاستحقاقات).
--
-- الأثر: يحذف الباقات وإصداراتها والاشتراكات وأرصدتها ودفترها وقائمة الانتظار،
-- وعمود سعة المسار. **الدفعات نفسها تبقى** في "payments" (لا عمود لها هنا)، لكن
-- ربطها بالاشتراك يضيع — خذ نسخة قبل التنفيذ:
--   pg_dump --data-only --table='guidance_package*' --table='guidance_enrollment*' \
--     --table='guidance_entitlement_balances' --table='guidance_credit_ledger' \
--     --table='guidance_waitlist_entries' ... > guidance-packages-backup.sql
--
-- ⚠️ لا تُنفَّذ بعد أي بيع حقيقي: دفتر الاستحقاقات سجلّ مالي للإضافة فقط.
-- الترتيب: تُتراجع **قبل** 20260930150000_guidance_intro_sessions وما قبلها.
-- الأقفال: إسقاط المفاتيح الأجنبية نحو "users" و"payments" يأخذ قفلاً قصيراً عليهما.
--
-- بعد التنفيذ:
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261002090000_guidance_packages';

BEGIN;

DROP TABLE IF EXISTS "guidance_credit_ledger";
DROP TABLE IF EXISTS "guidance_entitlement_balances";
DROP TABLE IF EXISTS "guidance_enrollment_payments";
DROP TABLE IF EXISTS "guidance_waitlist_entries";
DROP TABLE IF EXISTS "guidance_enrollments";
DROP TABLE IF EXISTS "guidance_package_versions";
DROP TABLE IF EXISTS "guidance_packages";

ALTER TABLE "guidance_tracks" DROP CONSTRAINT IF EXISTS "guidance_tracks_capacity_nonnegative";
ALTER TABLE "guidance_tracks" DROP COLUMN IF EXISTS "enrollmentCapacity";

DROP TYPE IF EXISTS "GuidanceWaitlistStatus";
DROP TYPE IF EXISTS "GuidanceLedgerEntryType";
DROP TYPE IF EXISTS "GuidanceEnrollmentPaymentStatus";
DROP TYPE IF EXISTS "GuidancePaymentPurpose";
DROP TYPE IF EXISTS "GuidanceEnrollmentStatus";
DROP TYPE IF EXISTS "GuidancePackageVersionStatus";
DROP TYPE IF EXISTS "GuidancePackageTier";

COMMIT;
