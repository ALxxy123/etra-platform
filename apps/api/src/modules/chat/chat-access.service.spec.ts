import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CHAT_READ_ONLY_MESSAGE, ChatAccessService } from './chat-access.service';

const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;
const STUDENT = { id: 'student-1', role: 'STUDENT' } as never;
const ADMIN = { id: 'admin-1', role: 'ADMIN' } as never;

type Row = { mentorId: string; studentId: string };

function build(options: {
  users?: Array<{ id: string; role: string }>;
  assigned?: Row[];
  enrolled?: Row[];
}) {
  const users = options.users ?? [
    { id: 'mentor-1', role: 'MENTOR' },
    { id: 'student-1', role: 'STUDENT' },
    { id: 'admin-1', role: 'ADMIN' },
  ];
  const matches = (rows: Row[], or: Row[]) =>
    rows.filter((row) =>
      or.some((p) => p.mentorId === row.mentorId && p.studentId === row.studentId),
    );
  const prisma = {
    user: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        users.filter((user) => where.id.in.includes(user.id)),
      ),
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
        users.find((user) => user.id === where.id) ?? null,
      ),
    },
    mentorStudent: {
      findMany: vi.fn(async ({ where }: { where: { OR: Row[] } }) =>
        matches(options.assigned ?? [], where.OR),
      ),
    },
    enrollment: {
      findMany: vi.fn(async ({ where }: { where: { AND: [{ OR: Row[] }] } }) =>
        matches(options.enrolled ?? [], where.AND[0].OR),
      ),
    },
  };
  return { access: new ChatAccessService(prisma as never), prisma };
}

const direct = (id: string, a: string, b: string) => ({
  id,
  participants: [{ userId: a }, { userId: b }],
});

/**
 * سيناريو المراجعة: المرشد السابق يواصل الإرسال في محادثة قديمة بعد نقل
 * الطالب أو سحب وصوله، لأن الإرسال كان يفحص العضوية وحدها.
 */
describe('ChatAccessService.ensureCanSend', () => {
  it('يسمح ما دامت علاقة الإرشاد قائمة بالتسجيل', async () => {
    const { access } = build({
      enrolled: [{ mentorId: 'mentor-1', studentId: 'student-1' }],
    });

    await expect(
      access.ensureCanSend(MENTOR, direct('c-1', 'mentor-1', 'student-1')),
    ).resolves.toBeUndefined();
  });

  it('يرفض بعد انتهاء العلاقة — من الطرفين', async () => {
    const { access } = build({});
    const conversation = direct('c-1', 'mentor-1', 'student-1');

    await expect(access.ensureCanSend(MENTOR, conversation)).rejects.toThrow(
      new ForbiddenException(CHAT_READ_ONLY_MESSAGE),
    );
    await expect(access.ensureCanSend(STUDENT, conversation)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('الإسناد المباشر وحده يكفي', async () => {
    const { access } = build({
      assigned: [{ mentorId: 'mentor-1', studentId: 'student-1' }],
    });

    await expect(
      access.ensureCanSend(STUDENT, direct('c-1', 'student-1', 'mentor-1')),
    ).resolves.toBeUndefined();
  });

  it('المدير يراسل ويُراسَل بلا علاقة إرشاد', async () => {
    const { access } = build({});

    await expect(
      access.ensureCanSend(ADMIN, direct('c-1', 'admin-1', 'student-1')),
    ).resolves.toBeUndefined();
    await expect(
      access.ensureCanSend(STUDENT, direct('c-2', 'student-1', 'admin-1')),
    ).resolves.toBeUndefined();
  });

  it('الطرف الآخر محذوف أو موقوف ⇒ قراءة فقط حتى مع المدير', async () => {
    // الاستعلام يستبعد المحذوف والموقوف، فغيابه هنا يمثّلهما.
    const { access } = build({ users: [{ id: 'admin-1', role: 'ADMIN' }] });

    await expect(
      access.ensureCanSend(ADMIN, direct('c-1', 'admin-1', 'student-1')),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ChatAccessService.writableConversationIds', () => {
  it('يحسم قائمة كاملة بثلاثة استعلامات لا استعلامٍ لكل محادثة', async () => {
    const { access, prisma } = build({
      users: [
        { id: 'student-1', role: 'STUDENT' },
        { id: 'student-2', role: 'STUDENT' },
        { id: 'student-3', role: 'STUDENT' },
        { id: 'admin-1', role: 'ADMIN' },
      ],
      enrolled: [{ mentorId: 'mentor-1', studentId: 'student-1' }],
      assigned: [{ mentorId: 'mentor-1', studentId: 'student-3' }],
    });

    const writable = await access.writableConversationIds(MENTOR, [
      direct('c-1', 'mentor-1', 'student-1'),
      direct('c-2', 'mentor-1', 'student-2'),
      direct('c-3', 'mentor-1', 'student-3'),
      direct('c-4', 'mentor-1', 'admin-1'),
    ]);

    expect([...writable].sort()).toEqual(['c-1', 'c-3', 'c-4']);
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.mentorStudent.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.enrollment.findMany).toHaveBeenCalledTimes(1);
  });

  it('محادثة بلا طرف آخر أو بأكثر من طرف تُغلق للكتابة', async () => {
    const { access } = build({});

    const writable = await access.writableConversationIds(ADMIN, [
      { id: 'solo', participants: [{ userId: 'admin-1' }] },
      {
        id: 'group',
        participants: [{ userId: 'admin-1' }, { userId: 'a' }, { userId: 'b' }],
      },
    ]);

    expect(writable.size).toBe(0);
  });

  it('طالب↔طالب لا يُكتب فيه أبداً', async () => {
    const { access } = build({
      users: [
        { id: 'student-1', role: 'STUDENT' },
        { id: 'student-2', role: 'STUDENT' },
      ],
    });

    const writable = await access.writableConversationIds(STUDENT, [
      direct('c-1', 'student-1', 'student-2'),
    ]);
    expect(writable.size).toBe(0);
  });
});

describe('ChatAccessService.ensureCanStartWith', () => {
  it('يبقى كما كان: علاقة قائمة شرط لبدء المحادثة', async () => {
    const { access } = build({});

    await expect(access.ensureCanStartWith(MENTOR, 'student-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('يسمح بعلاقة تسجيل نشطة', async () => {
    const { access } = build({
      enrolled: [{ mentorId: 'mentor-1', studentId: 'student-1' }],
    });

    await expect(access.ensureCanStartWith(STUDENT, 'mentor-1')).resolves.toBeUndefined();
  });
});
