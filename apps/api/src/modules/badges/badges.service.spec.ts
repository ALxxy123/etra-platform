import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadgesService } from './badges.service';
import type { EvaluableRule } from './badge-eligibility';

/**
 * اختبارات محرّك الأوسمة.
 *
 * أهمّها اختبار عدد الاستعلامات: التقييم يجري **داخل** إكمال الدورة وتسوية
 * الدفعة حين لا يوجد Redis (وهو الافتراضي محلياً وفي الاختبارات)، فأي انفجار
 * في عدد الاستعلامات يبطّئ مساراً ينتظره المستخدم.
 */

function rule(overrides: Partial<EvaluableRule> = {}): EvaluableRule {
  return {
    badgeId: 'badge-1',
    conditionType: 'COMPLETED_BOOTCAMPS_COUNT',
    operator: 'GTE',
    conditionValue: '5',
    ...overrides,
  };
}

function build(options: {
  rules?: EvaluableRule[];
  alreadyAwarded?: string[];
  completedCourses?: number;
  awardReturns?: unknown;
}) {
  const enrollmentCount = vi
    .fn()
    .mockResolvedValue(options.completedCourses ?? 5);
  const certificateCount = vi.fn().mockResolvedValue(3);

  const prisma = {
    enrollment: { count: enrollmentCount },
    certificate: { count: certificateCount },
    assignmentSubmission: { count: vi.fn().mockResolvedValue(0) },
    payment: {
      count: vi.fn().mockResolvedValue(0),
      aggregate: vi.fn().mockResolvedValue({ _sum: { amount: 0 } }),
    },
    user: {
      findUnique: vi.fn().mockResolvedValue({ createdAt: new Date() }),
      findFirst: vi.fn().mockResolvedValue({ id: 'user-1' }),
      count: vi.fn().mockResolvedValue(10),
    },
  };

  const repo = {
    activeRulesForEvent: vi.fn().mockResolvedValue(options.rules ?? [rule()]),
    awardedBadgeIds: vi.fn().mockResolvedValue(options.alreadyAwarded ?? []),
    award: vi
      .fn()
      .mockResolvedValue(
        options.awardReturns === undefined
          ? { id: 'ub-1' }
          : options.awardReturns,
      ),
    logEvent: vi.fn().mockResolvedValue(undefined),
    findById: vi
      .fn()
      .mockResolvedValue({ id: 'badge-1', name: 'وسام', slug: 'w', icon: null }),
  };

  const notifications = { create: vi.fn().mockResolvedValue({}) };

  const service = new BadgesService(
    repo as never,
    prisma as never,
    notifications as never,
  );

  return { service, repo, notifications, prisma, enrollmentCount, certificateCount };
}

describe('BadgesService.evaluate', () => {
  beforeEach(() => vi.clearAllMocks());

  it('يمنح الوسام حين تتحقّق شروطه ويشعر صاحبه', async () => {
    const { service, repo, notifications } = build({ completedCourses: 5 });

    await service.evaluate({
      userId: 'user-1',
      eventType: 'COURSE_COMPLETED',
      sourceEventId: 'enrollment:1',
    });

    expect(repo.award).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        badgeId: 'badge-1',
        sourceEventId: 'enrollment:1',
      }),
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', type: 'BADGE' }),
    );
    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'AWARDED', badgeId: 'badge-1' }),
    );
  });

  it('لا يمنح ولا يشعر حين لا تتحقّق الشروط', async () => {
    const { service, repo, notifications } = build({ completedCourses: 2 });

    await service.evaluate({ userId: 'user-1', eventType: 'COURSE_COMPLETED' });

    expect(repo.award).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'NOT_ELIGIBLE' }),
    );
  });

  it('بلا قواعد لهذا الحدث: لا يحسب أي مقياس', async () => {
    // حدث لا وسام له يجب أن يكلّف استعلام القواعد وحده — وأغلب الأحداث كذلك.
    const { service, enrollmentCount, repo } = build({ rules: [] });

    await service.evaluate({ userId: 'user-1', eventType: 'ACCOUNT_CREATED' });

    expect(enrollmentCount).not.toHaveBeenCalled();
    expect(repo.awardedBadgeIds).not.toHaveBeenCalled();
    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'NO_RULES' }),
    );
  });

  it('استعلام واحد لكل مقياس متمايز مهما بلغ عدد الأوسمة', async () => {
    // ⛔ اختبار انحدار: خمسون وساماً تشترط نفس المقياس. حساب المقياس داخل
    // حلقة الأوسمة كان سيُنتج خمسين استعلاماً بدل واحد — والتقييم يجري في
    // مسار المستخدم حين لا يوجد Redis.
    const rules = Array.from({ length: 50 }, (_, i) =>
      rule({ badgeId: `badge-${i}`, conditionValue: '1' }),
    );
    const { service, enrollmentCount, repo } = build({
      rules,
      completedCourses: 99,
    });

    await service.evaluate({ userId: 'user-1', eventType: 'COURSE_COMPLETED' });

    expect(enrollmentCount).toHaveBeenCalledTimes(1);
    // واستعلام استبعاد واحد لكل الأوسمة لا واحد لكل وسام
    expect(repo.awardedBadgeIds).toHaveBeenCalledTimes(1);
    expect(repo.award).toHaveBeenCalledTimes(50);
  });

  it('مقياسان مختلفان يُحسبان مرّة واحدة لكلٍّ منهما', async () => {
    const { service, enrollmentCount, certificateCount } = build({
      rules: [
        rule({ badgeId: 'a', conditionType: 'COMPLETED_BOOTCAMPS_COUNT' }),
        rule({ badgeId: 'b', conditionType: 'CERTIFICATES_COUNT' }),
        rule({ badgeId: 'c', conditionType: 'COMPLETED_BOOTCAMPS_COUNT' }),
      ],
    });

    await service.evaluate({ userId: 'user-1', eventType: 'COURSE_COMPLETED' });

    expect(enrollmentCount).toHaveBeenCalledTimes(1);
    expect(certificateCount).toHaveBeenCalledTimes(1);
  });

  it('الوسام الممنوح سابقاً لا يُقيَّم ولا يُعاد الإشعار به', async () => {
    // إعادة إرسال حدث قديم يجب ألّا تُعيد تهنئة المستخدم بوسام يملكه منذ شهر.
    const { service, repo, notifications, enrollmentCount } = build({
      alreadyAwarded: ['badge-1'],
    });

    await service.evaluate({ userId: 'user-1', eventType: 'COURSE_COMPLETED' });

    expect(repo.award).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
    // ولا يُحسب مقياسه أصلاً — الاستبعاد يسبق الحساب
    expect(enrollmentCount).not.toHaveBeenCalled();
    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'ALREADY_AWARDED' }),
    );
  });

  it('سباق المنح المتوازي: award تُرجع null فلا يُرسل إشعار ثانٍ', async () => {
    // حدثان متوازيان يمرّان من الاستبعاد معاً، ثم يصطدم أحدهما بقيد التفرّد.
    const { service, repo, notifications } = build({ awardReturns: null });

    await service.evaluate({ userId: 'user-1', eventType: 'COURSE_COMPLETED' });

    expect(repo.award).toHaveBeenCalledTimes(1);
    expect(notifications.create).not.toHaveBeenCalled();
    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'ALREADY_AWARDED' }),
    );
  });

  it('فشل جلب القواعد يُسجَّل ERROR ولا يُرمى', async () => {
    // المُنتِج ينادي هذا من داخل تسوية دفعة — والرمي هناك يعني دفعة تفشل
    // بعد أن دُفع المال.
    const { service, repo } = build({});
    repo.activeRulesForEvent.mockRejectedValue(new Error('القاعدة مقطوعة'));

    await expect(
      service.evaluate({ userId: 'user-1', eventType: 'FIRST_PURCHASE' }),
    ).resolves.toBeUndefined();

    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'ERROR' }),
    );
  });

  it('فشل الإشعار لا يُبطل الوسام الممنوح', async () => {
    const { service, repo, notifications } = build({});
    notifications.create.mockRejectedValue(new Error('لا اتصال'));

    await service.evaluate({ userId: 'user-1', eventType: 'COURSE_COMPLETED' });

    expect(repo.award).toHaveBeenCalled();
    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'AWARDED' }),
    );
  });

  it('الشرط الذي يمرّ دائماً يُمنح بلا أي استعلام', async () => {
    /*
     * حلّ محلّ اختبار `EVENT_COURSE_KIND` بعد حذف الدورات. ما كان يحرسه ذاك
     * الاختبار ليس نوع الدورة بل خاصيةُ المحرّك: شرطٌ لا يحتاج قاعدة بيانات
     * لا يلمسها. و`ALWAYS` هو المقياس الوحيد الباقي بهذه الصفة، فالحراسة
     * انتقلت إليه بدل أن تسقط.
     */
    const { service, repo, enrollmentCount } = build({
      rules: [
        rule({
          conditionType: 'ALWAYS',
          operator: 'GTE',
          conditionValue: '1',
        }),
      ],
    });

    await service.evaluate({
      userId: 'user-1',
      eventType: 'BOOTCAMP_COMPLETED',
      data: {},
    });

    expect(enrollmentCount).not.toHaveBeenCalled();
    expect(repo.award).toHaveBeenCalled();
  });
});

describe('BadgesService.awardManually', () => {
  beforeEach(() => vi.clearAllMocks());

  it('يمنح ويسجّل ويُشعر', async () => {
    const { service, repo, notifications } = build({});

    await service.awardManually({
      userId: 'user-1',
      badgeId: 'badge-1',
      reason: 'فوز في مسابقة',
    });

    expect(repo.award).toHaveBeenCalledWith(
      expect.objectContaining({ awardReason: 'فوز في مسابقة' }),
    );
    expect(notifications.create).toHaveBeenCalled();
    expect(repo.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'ADMIN_CUSTOM', result: 'AWARDED' }),
    );
  });

  it('يرفض المنح المكرّر برسالة واضحة للأدمن', async () => {
    // هنا الرمي مقصود خلافاً للمحرّك: الأدمن ينتظر ردّاً على فعل قصده.
    const { service } = build({ awardReturns: null });

    await expect(
      service.awardManually({ userId: 'user-1', badgeId: 'badge-1' }),
    ).rejects.toThrow('ممنوح لهذا المستخدم بالفعل');
  });
});
