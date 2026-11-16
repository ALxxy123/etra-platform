import type { Prisma } from '@prisma/client';

/**
 * تعريف «السفير المعتمد» — مصدر واحد تقرؤه خدمة السفراء والمحادثات والكوبونات.
 *
 * حساب بدور `AMBASSADOR` عُيّن إدارياً، والطالب أو المرشد يحتاج طلباً مقبولاً
 * ولو بقي له ملف قديم. ملف بلا أحد الشرطين ليس عضوية.
 */
export const ADMITTED_PROFILE: Prisma.AmbassadorProfileWhereInput = {
  user: {
    OR: [
      { role: 'AMBASSADOR' },
      {
        role: { in: ['STUDENT', 'MENTOR'] },
        ambassadorApplications: { some: { status: 'APPROVED' } },
      },
    ],
  },
};

/** عضوية نشطة: معتمد، غير موقوف، غير محذوف، وحسابه نشط. */
export const ACTIVE_MEMBERSHIP: Prisma.AmbassadorProfileWhereInput = {
  AND: [
    ADMITTED_PROFILE,
    {
      isActive: true,
      deletedAt: null,
      user: { status: 'ACTIVE', deletedAt: null },
    },
  ],
};

export type MembershipState = 'ACTIVE' | 'SUSPENDED' | 'NONE';

/**
 * حالة العضوية من حقول الملف. `admitted` يُحسب بالاستعلام (`ADMITTED_PROFILE`)
 * لأنه يعتمد على الطلبات؛ هذه الدالة تحسم الباقي بلا قاعدة.
 *
 * - `ACTIVE`: كل المزايا (المجموعة، الخصم الشخصي، الإحالات).
 * - `SUSPENDED`: السجل المالي والمراسلة الخاصة مع الإدارة فقط.
 * - `NONE`: لا شيء من مزايا السفراء.
 */
export function membershipState(
  profile:
    | {
        isActive: boolean;
        deletedAt: Date | null;
        user?: { status: string; deletedAt: Date | null } | null;
      }
    | null
    | undefined,
): MembershipState {
  if (!profile || profile.deletedAt) return 'NONE';
  if (profile.user && (profile.user.deletedAt || profile.user.status !== 'ACTIVE')) {
    return 'NONE';
  }
  return profile.isActive ? 'ACTIVE' : 'SUSPENDED';
}
