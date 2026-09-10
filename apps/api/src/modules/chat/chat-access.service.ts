import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';

/** رسالة الرفض حين تنتهي العلاقة — الواجهة تعرض السجلّ للقراءة معها. */
export const CHAT_READ_ONLY_MESSAGE =
  'انتهت علاقة الإرشاد؛ المحادثة متاحة للقراءة فقط';

type MentorStudentPair = { mentorId: string; studentId: string };

type ConversationShape = {
  id: string;
  participants: Array<{ userId: string }>;
};

const pairKey = (pair: MentorStudentPair) => `${pair.mentorId}:${pair.studentId}`;

/** زوج مرشد↔طالب بين الطرفين، أو `null` إن لم يكونا كذلك. */
function mentorStudentPair(
  a: { id: string; role: string },
  b: { id: string; role: string },
): MentorStudentPair | null {
  if (a.role === ROLES.MENTOR && b.role === ROLES.STUDENT) {
    return { mentorId: a.id, studentId: b.id };
  }
  if (a.role === ROLES.STUDENT && b.role === ROLES.MENTOR) {
    return { mentorId: b.id, studentId: a.id };
  }
  return null;
}

/**
 * من يحقّ له مراسلة من.
 *
 * محادثة مفتوحة للجميع تعني بريداً مزعجاً بين الطلاب وانتحالاً للدعم، فالقاعدة
 * هنا: المراسلة تتبع علاقة قائمة أصلاً (إرشاد أو تسجيل في دورة)، والمدير
 * استثناء لأنه الجهة التي يُشتكى إليها.
 *
 * **القاعدة تُفحص عند كل رسالة لا عند فتح المحادثة وحده.** العلاقة تنتهي
 * بسحب الوصول أو الاسترداد أو نقل المرشد، والمحادثة القائمة تبقى بعدها. فلو
 * كفت العضوية لبقي المرشد السابق يراسل طالباً لم يعد طالبه. السجلّ نفسه يبقى
 * للقراءة: حذفه يُضيع ما قد يحتاجه الدعم.
 */
@Injectable()
export class ChatAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureCanStartWith(user: AuthUser, targetId: string): Promise<void> {
    if (user.id === targetId) {
      throw new ForbiddenException('لا يمكنك مراسلة نفسك');
    }

    const target = await this.prisma.user.findFirst({
      where: { id: targetId, deletedAt: null, status: { not: 'SUSPENDED' } },
      select: { id: true, role: true },
    });
    if (!target) throw new NotFoundException('المستخدم غير موجود');

    // المدير يراسل الجميع، والجميع يراسلون المدير (قناة الدعم البشري)
    if (user.role === ROLES.ADMIN || target.role === ROLES.ADMIN) return;

    // لا بد أن يكون أحد الطرفين مرشداً للآخر — طالب↔طالب ومرشد↔مرشد مرفوضان
    const pair = mentorStudentPair(user, target);
    if (!pair) {
      throw new ForbiddenException('المراسلة متاحة بينك وبين مرشدك أو الدعم');
    }

    const related = await this.relatedPairs([pair]);
    if (!related.has(pairKey(pair))) {
      throw new ForbiddenException('لا توجد علاقة إرشاد تتيح المراسلة');
    }
  }

  /** الكتابة في محادثة قائمة: القاعدة نفسها، مفحوصةً الآن. */
  async ensureCanSend(
    user: AuthUser,
    conversation: ConversationShape,
  ): Promise<void> {
    const writable = await this.writableConversationIds(user, [conversation]);
    if (!writable.has(conversation.id)) {
      throw new ForbiddenException(CHAT_READ_ONLY_MESSAGE);
    }
  }

  /**
   * أيّ هذه المحادثات يكتب فيها المستخدم الآن — بثلاثة استعلامات للقائمة
   * كلّها (الأطراف، والإسناد، والتسجيل) لا استعلامٍ لكل محادثة.
   *
   * كل المحادثات اليوم ثنائية (`createDirect`)؛ شكلٌ آخر (بلا طرف أو بأكثر من
   * طرف) يُغلق للكتابة حتى تُكتب له قاعدته — الإغلاق هو الخطأ الآمن.
   */
  async writableConversationIds(
    user: AuthUser,
    conversations: ConversationShape[],
  ): Promise<Set<string>> {
    const peerOf = new Map<string, string>();
    for (const conversation of conversations) {
      const peers = conversation.participants.filter((p) => p.userId !== user.id);
      if (peers.length === 1) peerOf.set(conversation.id, peers[0]!.userId);
    }
    if (peerOf.size === 0) return new Set();

    const peers = await this.prisma.user.findMany({
      where: {
        id: { in: [...new Set(peerOf.values())] },
        deletedAt: null,
        status: { not: 'SUSPENDED' },
      },
      select: { id: true, role: true },
    });
    const peerById = new Map(peers.map((peer) => [peer.id, peer]));

    const writable = new Set<string>();
    const pending: Array<{ conversationId: string; pair: MentorStudentPair }> = [];
    for (const [conversationId, peerId] of peerOf) {
      const peer = peerById.get(peerId);
      if (!peer) continue; // محذوف أو موقوف: السجلّ للقراءة
      if (user.role === ROLES.ADMIN || peer.role === ROLES.ADMIN) {
        writable.add(conversationId);
        continue;
      }
      const pair = mentorStudentPair(user, peer);
      if (pair) pending.push({ conversationId, pair });
    }

    const related = await this.relatedPairs(pending.map((row) => row.pair));
    for (const { conversationId, pair } of pending) {
      if (related.has(pairKey(pair))) writable.add(conversationId);
    }
    return writable;
  }

  /**
   * الأزواج التي تربطها علاقة إرشاد قائمة: إسناد مباشر لم يُنهَ، أو تسجيل
   * نشط يتبع المرشد — التعريف نفسه الذي يبني «طلابي».
   */
  private async relatedPairs(pairs: MentorStudentPair[]): Promise<Set<string>> {
    if (pairs.length === 0) return new Set();
    const anyPair = pairs.map(({ mentorId, studentId }) => ({ mentorId, studentId }));
    const [assigned, enrolled] = await Promise.all([
      this.prisma.mentorStudent.findMany({
        where: { deletedAt: null, OR: anyPair },
        select: { mentorId: true, studentId: true },
      }),
      this.prisma.enrollment.findMany({
        where: { AND: [{ OR: anyPair }, activeEnrollmentWhere()] },
        select: { mentorId: true, studentId: true },
      }),
    ]);
    return new Set(
      [...assigned, ...enrolled]
        .filter((row): row is MentorStudentPair => row.mentorId !== null)
        .map(pairKey),
    );
  }
}
