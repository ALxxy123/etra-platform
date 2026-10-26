#!/usr/bin/env node
/**
 * بذرة تجريبية لكتالوج «إرشاد إترا»: مساران منشوران لتجربة المنتج.
 *
 *   DATABASE_URL='postgresql://…' node apps/api/scripts/seed-guidance-demo.mjs [--actor=<admin email>]
 *   DATABASE_URL='…' node apps/api/scripts/seed-guidance-demo.mjs --remove
 *
 * ⚠️ بيانات **تجربة** يستبدلها مالك المسار — لا محتوى معتمد. كل ما يُنشأ يحمل
 * البادئة `demo-` في الـslug، والحذف يستهدفها وحدها ويرفض وجود اشتراكات طلاب.
 *
 * المساران هما نطاق الـPilot المقترح في الوثيقة (§14): تطوير Backend للويب،
 * وتحليل البيانات بـPython وSQL. المحتوى يمرّ بمخطط `@etra/validators` نفسه
 * الذي يتحقق به الخادم، ويُنشر محلياً لأنه تجريبي — ويُسجَّل ذلك في التدقيق
 * باسم الأدمن المنفّذ. Basic/Pro منشورتان محلياً، وUltimate مسودة لا تُعرض للبيع.
 *
 * يرفض قواعد الإنتاج والقواعد البعيدة دائماً، حتى عند تمرير --allow-remote.
 */

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  guidancePackageVersionContentSchema,
  guidanceQuestionSchema,
  guidanceVersionContentSchema,
} from '@etra/validators';
import { DEMO_QUESTIONS } from './guidance-demo-questions.mjs';
import { SKILLS, tracks, PACKAGES, assertLocalDemoDatabase, DEMO_PROJECT_TEMPLATES, createDemoPackageData } from './guidance-demo-content.mjs';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('✖ DATABASE_URL مطلوب.');
  process.exit(1);
}
assertLocalDemoDatabase(connectionString, process.env.NODE_ENV);

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const P = 'demo-';

async function seedPackages(actorId) {
  for (const pkg of PACKAGES) {
    const slug = `${P}${pkg.slug}`;
    if (await prisma.guidancePackage.findFirst({ where: { slug, archivedAt: null } })) {
      console.log(`• ${slug} موجودة — تُركت كما هي.`);
      continue;
    }
    const content = guidancePackageVersionContentSchema.parse(pkg.content);
    const now = new Date();
    await prisma.guidancePackage.create({
      data: createDemoPackageData(pkg, actorId, now),
    });
    console.log(`✔ ${slug} — ${pkg.status === 'PUBLISHED' ? 'منشورة للتجربة المحلية' : 'مسودة مؤجلة عن العرض العام'} (${content.price} ﷼، ${content.durationWeeks} أسابيع).`);
  }
}

async function removeEnrollments() {
  const where = { OR: [{ track: { slug: { startsWith: P } } }, { package: { slug: { startsWith: P } } }] };
  if (await prisma.guidanceEnrollment.count({ where })) {
    throw new Error('توجد اشتراكات أو أعمال طلاب على بيانات التجربة؛ أُوقف الحذف لحفظ الاستحقاقات والنسخ المسلّمة. استخدم قاعدة اختبار جديدة.');
  }
  const pkgIds = (await prisma.guidancePackage.findMany({ where: { slug: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  await prisma.$transaction([
    prisma.guidancePackageVersion.deleteMany({ where: { packageId: { in: pkgIds } } }),
    prisma.guidancePackage.deleteMany({ where: { id: { in: pkgIds } } }),
  ]);
  return { enrollments: 0, packages: pkgIds.length };
}

async function remove() {
  const removedSales = await removeEnrollments();
  const demoTracks = await prisma.guidanceTrack.findMany({
    where: { slug: { startsWith: P } },
    select: { id: true, versions: { select: { id: true } } },
  });
  const versionIds = demoTracks.flatMap((t) => t.versions.map((v) => v.id));
  const trackIds = demoTracks.map((t) => t.id);
  const skillIds = (
    await prisma.guidanceSkill.findMany({ where: { slug: { startsWith: P } }, select: { id: true } })
  ).map((s) => s.id);
  const questionIds = (
    await prisma.guidanceQuestion.findMany({ where: { variantGroup: { startsWith: P } }, select: { id: true } })
  ).map((q) => q.id);
  // محاولات التقييم على المسارات التجريبية بيانات تجربة هي الأخرى (قاعدة محلية) — تُحذف
  // قبل الإصدارات والأسئلة التي تشير إليها (المفاتيح الأجنبية Restrict).
  const attempts = await prisma.guidanceAssessmentAttempt.deleteMany({
    where: { OR: [{ trackVersionId: { in: versionIds } }, { answers: { some: { questionId: { in: questionIds } } } }] },
  });
  await prisma.$transaction([
    prisma.guidanceQuestion.deleteMany({ where: { id: { in: questionIds } } }),
    prisma.guidanceTrackVersion.deleteMany({ where: { id: { in: versionIds } } }),
    prisma.guidanceTrack.deleteMany({ where: { id: { in: trackIds } } }),
    prisma.guidanceSkill.deleteMany({ where: { id: { in: skillIds } } }),
    prisma.guidanceAudit.deleteMany({
      where: { entityId: { in: [...versionIds, ...trackIds, ...skillIds, ...questionIds] } },
    }),
  ]);
  console.log(`✔ حُذفت ${removedSales.packages} باقة و${removedSales.enrollments} اشتراك تجريبي.`);
  console.log(`✔ حُذف ${trackIds.length} مسار و${skillIds.length} مهارة و${questionIds.length} سؤال و${attempts.count} محاولة تجريبية.`);
}

/** بنك الأسئلة التجريبي — يُتحقَّق من كل سؤال بمخطط الخادم، ويُتخطّى الموجود. */
async function seedQuestions(skill, actorId) {
  let created = 0;
  for (const raw of DEMO_QUESTIONS) {
    const exists = await prisma.guidanceQuestion.findFirst({
      where: { variantGroup: raw.variantGroup, prompt: raw.prompt },
      select: { id: true },
    });
    if (exists) continue;
    const { skill: skillSlug, ...rest } = raw;
    const input = guidanceQuestionSchema.parse(skillSlug ? { ...rest, skillId: skill(skillSlug) } : rest);
    const question = await prisma.guidanceQuestion.create({
      data: {
        kind: input.kind,
        skillId: input.kind === 'EXPLORATION' ? null : input.skillId,
        difficulty: input.kind === 'EXPLORATION' ? null : input.difficulty,
        variantGroup: input.variantGroup,
        prompt: input.prompt,
        options: input.options,
      },
    });
    await prisma.guidanceAudit.create({
      data: { actorId, action: 'assessment.seed.demo', entityType: 'question', entityId: question.id },
    });
    created += 1;
  }
  console.log(`✔ بنك الأسئلة: ${created} سؤال جديد (${DEMO_QUESTIONS.length} في البذرة).`);
}

async function seed() {
  const actorArg = process.argv.find((a) => a.startsWith('--actor='))?.slice('--actor='.length);
  const actor = await prisma.user.findFirst({
    where: actorArg ? { email: actorArg, role: 'ADMIN' } : { role: 'ADMIN', deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true },
  });
  if (!actor) {
    console.error('✖ لا أدمن في القاعدة — سجلّ التدقيق يحتاج فاعلاً. أنشئ أدمن أو مرّر --actor=<email>.');
    process.exit(1);
  }

  const skillId = new Map();
  for (const [slug, name, description] of SKILLS) {
    const full = `${P}${slug}`;
    const existing = await prisma.guidanceSkill.findFirst({ where: { slug: full, deletedAt: null } });
    const row = existing ?? (await prisma.guidanceSkill.create({ data: { slug: full, name, description } }));
    skillId.set(slug, row.id);
  }
  const skill = (slug) => {
    const id = skillId.get(slug);
    if (!id) throw new Error(`مهارة غير معرّفة: ${slug}`);
    return id;
  };

  for (const track of tracks(skill)) {
    if (await prisma.guidanceTrack.findFirst({ where: { slug: track.slug, deletedAt: null } })) {
      console.log(`• ${track.slug} موجود — تُرك كما هو (استعمل --remove ثم أعد البذر).`);
      continue;
    }
    const content = guidanceVersionContentSchema.parse(track.content);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const created = await tx.guidanceTrack.create({
        data: { slug: track.slug, title: track.title, family: track.family, summary: track.summary },
      });
      const version = await tx.guidanceTrackVersion.create({
        data: {
          trackId: created.id,
          version: 1,
          status: 'PUBLISHED',
          changeNote: content.changeNote,
          requirements: content.requirements,
          createdById: actor.id,
          submittedAt: now,
          approvedById: actor.id,
          approvedAt: now,
          publishedAt: now,
        },
      });
      const levelIds = new Map();
      for (const [position, level] of content.levels.entries()) {
        const row = await tx.guidanceTrackLevel.create({
          data: { versionId: version.id, key: level.key, title: level.title, description: level.description, position },
        });
        levelIds.set(level.key, row.id);
      }
      await tx.guidanceTrackSkill.createMany({
        data: content.skills.map((s, position) => ({
          versionId: version.id,
          skillId: s.skillId,
          levelId: s.levelKey ? levelIds.get(s.levelKey) : null,
          targetLevel: s.targetLevel,
          position,
        })),
      });
      await tx.guidanceSkillPrerequisite.createMany({
        data: content.prerequisites.map((p) => ({ versionId: version.id, ...p })),
      });
      const rubricIds = new Map();
      for (const rubric of content.rubrics) {
        const row = await tx.guidanceRubric.create({
          data: {
            versionId: version.id,
            key: rubric.key,
            title: rubric.title,
            passingScore: rubric.passingScore,
            criteria: { create: rubric.criteria.map((c, position) => ({ ...c, position })) },
          },
        });
        rubricIds.set(rubric.key, row.id);
      }
      for (const [position, m] of content.milestones.entries()) {
        await tx.guidanceMilestone.create({
          data: {
            versionId: version.id,
            key: m.key,
            position,
            levelId: m.levelKey ? levelIds.get(m.levelKey) : null,
            title: m.title,
            problem: m.problem,
            expectedOutput: m.expectedOutput,
            concept: m.concept,
            demo: m.demo,
            practice: m.practice,
            acceptanceCriteria: m.acceptanceCriteria,
            mentorInsight: m.mentorInsight,
            estimatedHours: m.estimatedHours,
            evidenceTypes: m.evidenceTypes,
            rubricId: m.rubricKey ? rubricIds.get(m.rubricKey) : null,
            isRequired: m.isRequired,
            resources: m.resources,
            skills: { create: m.skillIds.map((id) => ({ skillId: id })) },
            challenges: {
              create: m.challenges.map((c, i) => ({
                key: c.key,
                position: i,
                title: c.title,
                prompt: c.prompt,
                evidenceTypes: c.evidenceTypes,
                rubricId: c.rubricKey ? rubricIds.get(c.rubricKey) : null,
                isBaseline: c.isBaseline,
              })),
            },
          },
        });
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: actor.id,
          action: 'catalog.seed.demo',
          entityType: 'track_version',
          entityId: version.id,
          reason: 'بذرة تجريبية (seed-guidance-demo.mjs)',
          metadata: { slug: track.slug, localFixtureOnly: true, projectTemplates: DEMO_PROJECT_TEMPLATES[track.slug] },
        },
      });
    });
    console.log(`✔ ${track.slug} — منشور (الإصدار ١، ${content.milestones.length} مراحل).`);
  }
  await seedQuestions(skill, actor.id);
  await seedPackages(actor.id);
  console.log(`الفاعل في التدقيق: ${actor.email}`);
}

(process.argv.includes('--remove') ? remove() : seed())
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
