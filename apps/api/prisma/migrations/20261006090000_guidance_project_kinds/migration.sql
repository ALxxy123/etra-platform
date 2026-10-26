-- «إرشاد إترا» — نوعا تسليم المشروع النهائي (التصميم والتنفيذ).
-- إضافية: قيمتان جديدتان في نوع قائم. في هجرة مستقلة لأن PostgreSQL لا يسمح باستعمال قيمة
-- enum في المعاملة التي أضافتها (تستعملها 20261006090100_guidance_projects).
-- التراجع: docs/guidance/migrations/20261006090100_guidance_projects.rollback.sql

ALTER TYPE "GuidanceSubmissionKind" ADD VALUE IF NOT EXISTS 'PROJECT_DESIGN';
ALTER TYPE "GuidanceSubmissionKind" ADD VALUE IF NOT EXISTS 'PROJECT';
