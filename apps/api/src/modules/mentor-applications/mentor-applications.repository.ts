import type { MentorApplication, Prisma } from '@prisma/client';

export const MENTOR_APPLICATIONS_REPOSITORY = Symbol(
  'MENTOR_APPLICATIONS_REPOSITORY',
);

export type MentorApplicationRow = MentorApplication & {
  reviewedBy: { id: string; fullName: string } | null;
};

/**
 * عقد تخزين طلبات الإرشاد. الخدمة لا تعرف Prisma، فتبقى قواعد منع التكرار
 * والقبول قابلة للاختبار بلا قاعدة بيانات — نمط بقية وحدات المشروع.
 */
export interface IMentorApplicationsRepository {
  list(status?: string): Promise<MentorApplicationRow[]>;
  findById(id: string): Promise<MentorApplicationRow | null>;
  /** طلب معلَّق بالبريد نفسه — يمنع ازدحام طلبين لشخص واحد على الأدمن. */
  findPendingByEmail(email: string): Promise<MentorApplication | null>;
  create(data: Prisma.MentorApplicationCreateInput): Promise<MentorApplication>;
  update(
    id: string,
    data: Prisma.MentorApplicationUpdateInput,
  ): Promise<MentorApplication>;
}
