// تنظيف ما تنشئه سكربتات الفحص البصري للإرشاد — على القاعدة **المحلية** وحدها.
//
// جداول الرحلة والمراحل تحميها مُشغّلات (بنود الخطة المعتمدة مجمّدة، وسجلّ انتقالات
// المراحل للإضافة فقط)، فحذف اشتراك الفحص يحتاج ترتيباً وتعطيلاً مؤقتاً للمُشغّل داخل
// معاملة واحدة: يفشل شيء فيعود كل شيء كما كان.
import assert from 'node:assert/strict';

/** يحذف كل ما يتبع اشتراك فحص واحد، ثم الاشتراك نفسه. */
export async function removeGuidanceEnrollment(prisma, enrollmentId, { userIds = [], dbUrl }) {
  assert.ok(dbUrl && ['localhost', '127.0.0.1'].includes(new URL(dbUrl).hostname), `local only: ${dbUrl}`);
  const id = enrollmentId;
  const submissions = await prisma.guidanceSubmission.findMany({ where: { enrollmentId: id }, select: { id: true } });
  const submissionIds = submissions.map((s) => s.id);

  // رسائل أسئلة المرشد للإضافة فقط: المُشغّل يُعطَّل لحذف رسائل هذا الاشتراك وحدها ثم يعود.
  await prisma.$transaction([
    prisma.$executeRawUnsafe('ALTER TABLE guidance_inquiry_messages DISABLE TRIGGER guidance_inquiry_messages_append_only'),
    prisma.$executeRaw`DELETE FROM guidance_inquiry_messages WHERE "inquiryId" IN (SELECT id FROM guidance_inquiries WHERE "enrollmentId" = ${id}::uuid)`,
    prisma.$executeRawUnsafe('ALTER TABLE guidance_inquiry_messages ENABLE TRIGGER guidance_inquiry_messages_append_only'),
  ]);
  await prisma.guidanceInquiry.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceRiskFlag.deleteMany({ where: { enrollmentId: id } });
  await prisma.$transaction([
    prisma.$executeRawUnsafe('ALTER TABLE guidance_evidence_files DISABLE TRIGGER guidance_evidence_files_frozen'),
    prisma.$executeRaw`DELETE FROM guidance_evidence_files WHERE "enrollmentId" = ${id}::uuid`,
    prisma.$executeRawUnsafe('ALTER TABLE guidance_evidence_files ENABLE TRIGGER guidance_evidence_files_frozen'),
  ]);
  await prisma.guidanceReviewAppeal.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceSkillEvidence.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceReview.deleteMany({ where: { submissionId: { in: submissionIds } } });
  await prisma.guidanceSubmission.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceFinalAssessment.deleteMany({ where: { enrollmentId: id } });
  // الشهادة لا تُحذف (معرّف تاريخي): المُشغّل يُعطَّل لحذف شهادة اشتراك الفحص وحدها ثم يعود.
  await prisma.$transaction([
    prisma.$executeRawUnsafe('ALTER TABLE guidance_certificates DISABLE TRIGGER guidance_certificates_identity'),
    prisma.$executeRaw`DELETE FROM guidance_certificates WHERE "enrollmentId" = ${id}::uuid`,
    prisma.$executeRawUnsafe('ALTER TABLE guidance_certificates ENABLE TRIGGER guidance_certificates_identity'),
  ]);
  // المشروع النهائي بعد تسليماته (تشير إليه) وقبل الجلسات (يشير إلى جلسة الدفاع).
  await prisma.guidanceProject.deleteMany({ where: { enrollmentId: id } });

  // سجلّ الانتقالات للإضافة فقط: المُشغّل يُعطَّل لحذف صفوف هذا الاشتراك وحدها ثم يعود.
  await prisma.$transaction([
    prisma.$executeRawUnsafe('ALTER TABLE guidance_progress_events DISABLE TRIGGER guidance_progress_events_append_only'),
    prisma.$executeRaw`DELETE FROM guidance_progress_events WHERE "progressId" IN (SELECT id FROM guidance_milestone_progress WHERE "enrollmentId" = ${id}::uuid)`,
    prisma.$executeRawUnsafe('ALTER TABLE guidance_progress_events ENABLE TRIGGER guidance_progress_events_append_only'),
  ]);
  await prisma.guidanceMilestoneProgress.deleteMany({ where: { enrollmentId: id } });

  // الخطة المعتمدة مجمّدة بالمُشغّل: تُعاد مسودة قبل حذفها، واحدة واحدة.
  for (const plan of await prisma.guidancePlan.findMany({ where: { enrollmentId: id } })) {
    await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'DRAFT' } });
    await prisma.guidancePlanItem.deleteMany({ where: { planId: plan.id } });
    await prisma.guidancePlan.delete({ where: { id: plan.id } });
  }
  await prisma.guidanceSession.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: id, reservationId: { not: null } } });
  await prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceEntitlementBalance.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceMentorAssignment.deleteMany({ where: { enrollmentId: id } });
  await prisma.guidanceAudit.deleteMany({ where: { OR: [{ entityId: id }, { actorId: { in: userIds } }] } });
  await prisma.guidanceEnrollment.deleteMany({ where: { id } });
}
