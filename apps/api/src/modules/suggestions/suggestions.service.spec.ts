import { NotFoundException } from '@nestjs/common';
import type { Prisma, Suggestion } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SuggestionsService } from './suggestions.service';
import type {
  ISuggestionsRepository,
  SuggestionPage,
  SuggestionRow,
} from './suggestions.repository';

function row(over: Partial<Suggestion> = {}): Suggestion {
  return {
    id: 'sug-1',
    userId: null,
    name: null,
    email: null,
    message: 'أتمنى إضافة مسار للأمن السيبراني',
    status: 'NEW',
    adminNote: null,
    reviewedAt: null,
    reviewedById: null,
    createdAt: new Date('2026-09-03T10:00:00Z'),
    updatedAt: new Date('2026-09-03T10:00:00Z'),
    ...over,
  } as Suggestion;
}

function makeRepo(over: Partial<ISuggestionsRepository> = {}) {
  const created: Prisma.SuggestionCreateInput[] = [];
  const repo: ISuggestionsRepository = {
    create: vi.fn(async (data: Prisma.SuggestionCreateInput) => {
      created.push(data);
      return row({ id: 'sug-new' });
    }),
    findById: vi.fn(async () => null),
    list: vi.fn(
      async () =>
        ({ items: [], total: 0, page: 1, pageSize: 20 }) as SuggestionPage,
    ),
    update: vi.fn(async () => row() as SuggestionRow),
    countByStatus: vi.fn(async () => ({})),
    findRecentDuplicate: vi.fn(async () => null),
    ...over,
  };
  return { repo, created };
}

const ADMINS = [{ id: 'admin-1' }, { id: 'admin-2' }];

function makeDeps() {
  const notifications = {
    create: vi.fn(async () => undefined),
    createForUsers: vi.fn(async (ids) => ids.length),
  };
  const prisma = { user: { findMany: vi.fn(async () => ADMINS) } };
  return { notifications, prisma };
}

function build(repoOver: Partial<ISuggestionsRepository> = {}) {
  const { repo, created } = makeRepo(repoOver);
  const { notifications, prisma } = makeDeps();
  const service = new SuggestionsService(
    repo,
    prisma as never,
    notifications as never,
  );
  return { service, repo, created, notifications, prisma };
}

describe('SuggestionsService.submit', () => {
  let ctx: ReturnType<typeof build>;

  beforeEach(() => {
    ctx = build();
  });

  it('يحفظ اقتراح زائر بلا حساب ولا بريد', async () => {
    const result = await ctx.service.submit({
      message: 'أتمنى إضافة مسار للأمن السيبراني',
    });

    expect(result.id).toBe('sug-new');
    expect(ctx.created[0]).toMatchObject({ email: null, name: null });
    expect(ctx.created[0]).not.toHaveProperty('user');
  });

  it('ينسب الاقتراح لصاحبه حين يكون مسجّل الدخول', async () => {
    await ctx.service.submit(
      { message: 'أتمنى إضافة مسار للأمن السيبراني' },
      'user-9',
    );

    expect(ctx.created[0]?.user).toEqual({ connect: { id: 'user-9' } });
  });

  it('يخفض البريد إلى حروف صغيرة قبل الحفظ', async () => {
    await ctx.service.submit({
      message: 'أتمنى إضافة مسار للأمن السيبراني',
      email: 'Ahmed@Etra.SA',
    });

    expect(ctx.created[0]?.email).toBe('ahmed@etra.sa');
  });

  it('يُشعر كل أدمن نشط باقتراح واحد', async () => {
    await ctx.service.submit({ message: 'أتمنى إضافة مسار للأمن السيبراني' });

    // كتابة واحدة تحمل كل الأدمن — لا كتابة لكل واحد.
    expect(ctx.notifications.createForUsers).toHaveBeenCalledTimes(1);
    expect(ctx.notifications.createForUsers.mock.calls[0]![0]).toEqual(
      ADMINS.map((admin) => admin.id),
    );
  });

  it('يقتطع نصّ الإشعار الطويل ولا يقتطع القصير', async () => {
    const long = 'ن'.repeat(400);
    await ctx.service.submit({ message: long });

    const [, { message }] = (
      ctx.notifications.createForUsers as unknown as {
        mock: { calls: [string[], { message: string }][] };
      }
    ).mock.calls[0]!;
    expect(message.length).toBeLessThan(long.length);
    expect(message.endsWith('…')).toBe(true);
  });

  /** النقر المزدوج على زر الإرسال لا يصحّ أن يُنتج اقتراحين وإشعارين. */
  it('يُعيد نفس المعرّف ولا يحفظ مرتين عند إرسال مكرَّر', async () => {
    const dup = build({
      findRecentDuplicate: vi.fn(async () => row({ id: 'sug-old' })),
    });

    const result = await dup.service.submit({
      message: 'أتمنى إضافة مسار للأمن السيبراني',
    });

    expect(result.id).toBe('sug-old');
    expect(dup.repo.create).not.toHaveBeenCalled();
    expect(dup.notifications.createForUsers).not.toHaveBeenCalled();
  });

  /**
   * الاقتراح حُفظ فعلاً — وتعذُّر إبلاغ الأدمن مشكلة تشغيلية تُسجَّل، لا خطأ
   * يُرجع لمن كتب رأيه.
   */
  it('ينجح ولو تعذّر إشعار الأدمن', async () => {
    const { repo } = makeRepo();
    const service = new SuggestionsService(
      repo,
      { user: { findMany: vi.fn(async () => { throw new Error('db down') }) } } as never,
      { create: vi.fn() } as never,
    );

    await expect(
      service.submit({ message: 'أتمنى إضافة مسار للأمن السيبراني' }),
    ).resolves.toMatchObject({ id: 'sug-new' });
  });
});

describe('SuggestionsService.review', () => {
  it('يرمي 404 لاقتراح غير موجود', async () => {
    const { service } = build();
    await expect(
      service.review('missing', { status: 'ACCEPTED' }, 'admin-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('يسجّل المراجِع ووقت المراجعة مع القرار', async () => {
    const { service, repo } = build({
      findById: vi.fn(async () => row() as SuggestionRow),
    });

    await service.review('sug-1', { status: 'ACCEPTED' }, 'admin-1');

    expect(repo.update).toHaveBeenCalledWith(
      'sug-1',
      expect.objectContaining({
        status: 'ACCEPTED',
        reviewedBy: { connect: { id: 'admin-1' } },
        reviewedAt: expect.any(Date),
      }),
    );
  });

  /** `null` قيمة مقصودة (مسح الملاحظة) — لا يصحّ أن يبتلعها فحص السقوط. */
  it('يمرّر ملاحظة فارغة صراحةً ويتجاهل الحقل الغائب', async () => {
    const { service, repo } = build({
      findById: vi.fn(async () => row() as SuggestionRow),
    });

    await service.review('sug-1', { adminNote: null }, 'admin-1');
    expect(repo.update).toHaveBeenCalledWith(
      'sug-1',
      expect.objectContaining({ adminNote: null }),
    );

    await service.review('sug-1', { status: 'REVIEWING' }, 'admin-1');
    const second = (repo.update as unknown as { mock: { calls: unknown[][] } })
      .mock.calls[1]![1] as Record<string, unknown>;
    expect(second).not.toHaveProperty('adminNote');
  });
});

describe('SuggestionsService.summary', () => {
  it('يملأ الحالات الغائبة بصفر', async () => {
    const { service } = build({
      countByStatus: vi.fn(async () => ({ NEW: 3 })),
    });

    await expect(service.summary()).resolves.toEqual({
      new: 3,
      reviewing: 0,
      accepted: 0,
      declined: 0,
    });
  });
});
