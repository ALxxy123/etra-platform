import type { Prisma, Suggestion } from '@prisma/client';

export const SUGGESTIONS_REPOSITORY = Symbol('SUGGESTIONS_REPOSITORY');

/** ما يراه الأدمن في القائمة — صاحب الاقتراح إن كان مسجَّلاً، ومن راجعه. */
export type SuggestionRow = Suggestion & {
  user: { id: string; fullName: string; email: string } | null;
  reviewedBy: { id: string; fullName: string } | null;
};

export type SuggestionPage = {
  items: SuggestionRow[];
  total: number;
  page: number;
  pageSize: number;
};

/**
 * عقد تخزين الاقتراحات. الخدمة لا تعرف Prisma، فتبقى قواعد الإشعار ومنع
 * التكرار قابلة للاختبار بلا قاعدة بيانات — نمط بقية وحدات المشروع.
 */
export interface ISuggestionsRepository {
  create(data: Prisma.SuggestionCreateInput): Promise<Suggestion>;
  findById(id: string): Promise<SuggestionRow | null>;
  list(query: {
    page: number;
    pageSize: number;
    status?: string;
  }): Promise<SuggestionPage>;
  update(id: string, data: Prisma.SuggestionUpdateInput): Promise<SuggestionRow>;
  countByStatus(): Promise<Record<string, number>>;
  /**
   * نصّ مطابق من نفس المصدر خلال نافذة قصيرة — النقر المزدوج على زر الإرسال
   * لا يصحّ أن يُنتج اقتراحين وإشعارين.
   */
  findRecentDuplicate(args: {
    message: string;
    userId?: string;
    email?: string;
    since: Date;
  }): Promise<Suggestion | null>;
}
