import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { describe, expect, it } from 'vitest';
import { stripCommerceFields } from './courses.service';

const admin = { id: 'a1', role: ROLES.ADMIN } as AuthUser;
const mentor = { id: 'm1', role: ROLES.MENTOR } as AuthUser;

const edit = {
  title: 'معسكر الذكاء الاصطناعي',
  description: 'وصف محدَّث',
  price: 1,
  compareAtPrice: 2,
  isFree: true,
  status: 'PUBLISHED',
  seats: 9999,
  mentorId: 'm1',
  discordUrl: 'https://discord.gg/hijack',
  enrollmentClosesAt: new Date(),
};

describe('حقول الأدمن وحده', () => {
  it('المرشد يعدّل المحتوى ولا يمسّ التجارة ولا التحكّم', () => {
    const result = stripCommerceFields(edit, mentor);

    // ما يملكه
    expect(result.title).toBe('معسكر الذكاء الاصطناعي');
    expect(result.description).toBe('وصف محدَّث');

    // ما لا يملكه: تسعير المنتج ونشره وفتح الوصول قرارات ليست له
    for (const field of [
      'price',
      'compareAtPrice',
      'isFree',
      'status',
      'seats',
      'mentorId',
      'discordUrl',
      'enrollmentClosesAt',
    ]) {
      expect(result, `${field} يجب أن يُحذف`).not.toHaveProperty(field);
    }
  });

  it('الأدمن يمرّ بكل شيء بلا مساس', () => {
    expect(stripCommerceFields(edit, admin)).toEqual(edit);
  });

  it('لا يعدّل المُدخل الأصلي', () => {
    const input = { ...edit };
    stripCommerceFields(input, mentor);

    expect(input.price).toBe(1);
  });
});
