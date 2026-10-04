import { describe, expect, it } from 'vitest';
import {
  ambassadorApplicationSchema,
  ambassadorFit,
  publicAmbassadorApplicationSchema,
} from '../ambassador-application.schema';

const valid = {
  fullName: 'سارة المطيري',
  email: 'Sara@Example.com',
  phone: '0551234567',
  city: 'الرياض',
  isAdult: true,
  occupation: 'UNI_STUDENT',
  topics: ['WEB', 'CAREER'],
  platforms: ['X', 'LINKEDIN'],
  primaryLink: 'https://x.com/sara',
  followersRange: 'R2K_10K',
  audienceTypes: ['UNIVERSITY'],
  etraRelation: 'FOLLOWER',
  hasPriorExperience: false,
  promotionPlan: 'سأنشر سلسلة أسبوعية على X عن تعلّم البرمجة وأضع رابط المعسكر المناسب لكل موضوع.',
  monthlyGoal: 'G5_9',
  weeklyHours: 'H3_5',
  motivation: 'أحب مساعدة زملائي في الجامعة على اختيار طريق تعلّم واضح وعملي.',
  agreedTerms: true,
  agreedHonesty: true,
};

describe('طلب الانضمام لبرنامج السفراء', () => {
  it('يقبل طلباً مكتملاً ويوحّد البريد', () => {
    const parsed = publicAmbassadorApplicationSchema.parse(valid);
    expect(parsed.email).toBe('sara@example.com');
    expect(parsed.otherLinks).toBeUndefined();
  });

  it('يرفض من لم يتمّ ١٨ عاماً أو لم يوافق على الشروط', () => {
    expect(ambassadorApplicationSchema.safeParse({ ...valid, isAdult: false }).success).toBe(false);
    expect(ambassadorApplicationSchema.safeParse({ ...valid, agreedTerms: false }).success).toBe(false);
    expect(ambassadorApplicationSchema.safeParse({ ...valid, agreedHonesty: false }).success).toBe(false);
  });

  it('يطلب وصف التجربة السابقة حين يذكرها', () => {
    const missing = ambassadorApplicationSchema.safeParse({ ...valid, hasPriorExperience: true });
    expect(missing.success).toBe(false);
    expect(
      ambassadorApplicationSchema.safeParse({
        ...valid,
        hasPriorExperience: true,
        priorExperience: 'سفير لمنصة تعليمية لسنة كاملة',
      }).success,
    ).toBe(true);
  });

  it('يرفض روابط ليست http وقيماً خارج القوائم وخطة قصيرة', () => {
    expect(ambassadorApplicationSchema.safeParse({ ...valid, primaryLink: 'javascript:alert(1)' }).success).toBe(false);
    expect(ambassadorApplicationSchema.safeParse({ ...valid, platforms: ['MYSPACE'] }).success).toBe(false);
    expect(ambassadorApplicationSchema.safeParse({ ...valid, promotionPlan: 'سأنشر' }).success).toBe(false);
    expect(ambassadorApplicationSchema.safeParse({ ...valid, phone: '12345' }).success).toBe(false);
  });
});

describe('مؤشر الملاءمة', () => {
  it('يتراوح بين ٠ و١٠٠ ويشرح نقاطه', () => {
    const empty = ambassadorFit({});
    expect(empty.score).toBe(0);
    expect(empty.level).toBe('LOW');
    expect(empty.signals.reduce((s, x) => s + x.max, 0)).toBe(100);
  });

  it('يرفع من يصل لجمهور يحتاج التعلّم التقني بخطة واضحة', () => {
    const strong = ambassadorFit({
      followersRange: 'R10K_50K',
      audienceTypes: ['UNIVERSITY', 'GRADUATES', 'CAREER_SHIFT'],
      topics: ['WEB', 'DATA', 'CAREER'],
      platforms: ['X', 'LINKEDIN', 'YOUTUBE', 'DISCORD'],
      hasPriorExperience: true,
      etraRelation: 'STUDIED',
      weeklyHours: 'H6_10',
      monthlyGoal: 'G10_19',
      promotionPlan: 'خطة '.repeat(60),
    });
    expect(strong.level).toBe('HIGH');
    expect(strong.score).toBeGreaterThanOrEqual(85);
    const weak = ambassadorFit({ ...valid, followersRange: 'UNDER_500', audienceTypes: ['GENERAL'], topics: ['NON_TECH'], platforms: ['X'], etraRelation: 'NEW', weeklyHours: 'H1_2', monthlyGoal: 'G1_4' });
    expect(weak.level).toBe('LOW');
  });
});
