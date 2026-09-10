import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LiveSession, MentorSchedule, SessionActionItem } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import { isSessionJoinable } from '../courses/bootcamp-status';
import { BootcampRosterService } from '../courses/bootcamp-roster.service';
import { CourseAccessService } from '../courses/course-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SessionAccessService } from './session-access.service';
import {
  SESSIONS_REPOSITORY,
  type ISessionsRepository,
  type SessionListFilter,
  type SessionWithRelations,
} from './sessions.repository';
import type {
  ActionItemDto,
  BookSessionDto,
  CompleteSessionDto,
  CreateScheduleDto,
  CreateSessionDto,
  JoinSessionDto,
  RecordingDto,
  UpdateActionItemDto,
  UpdateSessionDto,
} from './dto/session.dto';

/** انتهاك قيد التفرّد في Postgres عبر Prisma. */
const UNIQUE_VIOLATION = 'P2002';

@Injectable()
export class SessionsService {
  constructor(
    @Inject(SESSIONS_REPOSITORY)
    private readonly repository: ISessionsRepository,
    private readonly access: SessionAccessService,
    private readonly notifications: NotificationsService,
    private readonly courseAccess: CourseAccessService,
    private readonly roster: BootcampRosterService,
  ) {}

  /** حقن قابل للاستبدال في الاختبار بدل التلاعب بالساعة العامة. */
  protected now(): Date {
    return new Date();
  }

  // ───────────────────────────── قراءة ─────────────────────────────

  listMine(user: AuthUser, scope: SessionListFilter['scope']) {
    const filter: SessionListFilter = { scope, now: this.now() };
    return user.role === 'MENTOR' || user.role === 'ADMIN'
      ? this.repository.listForMentor(user.id, filter)
      : this.repository.listForStudent(user.id, filter);
  }

  /** جلسات الطالب تحديداً — يحتاجها المرشد أيضاً حين يستعرض حسابه كمتعلّم. */
  listAsParticipant(userId: string, scope: SessionListFilter['scope']) {
    return this.repository.listForStudent(userId, { scope, now: this.now() });
  }

  getOne(user: AuthUser, id: string): Promise<SessionWithRelations> {
    return this.access.ensureCanView(user, id);
  }

  /*
   * ─────────── لماذا يُنزَع `meetingUrl` من مسارَي الاكتشاف أدناه ───────────
   *
   * `SESSION_INCLUDE` في المستودع يُرجع صفّ `LiveSession` كاملاً، و`meetingUrl`
   * أحد أعمدته. ومسارا الاكتشاف — «الورش المفتوحة» و«الفتحات الشاغرة» — يخدمان
   * كل مستخدم مصادَق **قبل** أن يحجز شيئاً. فكان أي طالب يفتح `/sessions/slots`
   * أو `/sessions/group-open` فيقرأ رابط اجتماع كل مرشد وكل ورشة، ويدخلها بلا
   * حجز ولا حضور في قائمة المشاركين.
   *
   * الرابط يُكشف حيث يُحرَس فقط: `getOne` (عبر `access.ensureCanView`) وقوائم
   * «جلساتي»/«التي أحضرها» — وكلّها مقيَّدة بالمشارك أو المرشد أو الأدمن.
   */

  /** الفتحات الشاغرة للحجز — أساس تقويم «احجز جلسة». */
  async listAvailableSlots(mentorId?: string) {
    const slots = await this.repository.listOpenSchedules(this.now(), mentorId);
    return slots.map(({ meetingUrl: _meetingUrl, ...slot }) => slot);
  }

  /** الجلسات الجماعية المفتوحة، مع تعليم ما امتلأ منها ليعرضه العميل معطّلاً. */
  async listOpenGroupSessions() {
    const sessions = await this.repository.listOpenGroupSessions(this.now());
    return sessions.map(
      ({ meetingUrl: _meetingUrl, recordingUrl: _recordingUrl, ...session }) => ({
        ...session,
        seatsLeft: Math.max(0, session.capacity - session.participants.length),
      }),
    );
  }

  // ───────────────────────── إنشاء وتعديل (المرشد) ─────────────────────────

  async create(user: AuthUser, dto: CreateSessionDto): Promise<LiveSession> {
    this.ensureFuture(dto.startAt);
    // جلسة فردية ينشئها المرشد تبقى بسعة ١ مهما أُرسل، وجلسة جماعية تحتاج
    // مقعدين فأكثر وإلا فهي فردية بمسمّى مختلف.
    const capacity = dto.kind === 'ONE_ON_ONE' ? 1 : Math.max(2, dto.capacity);

    // ربط الجلسة بدورة يمنح مسجّليها وصولاً إليها، فيلزم أن يملك المرشد تلك
    // الدورة. بدون هذا الفحص كان أي مرشد يُلحق جلسة بأي دورة فيبلغ بها
    // مسجّلي معسكر ليس له.
    if (dto.courseId) {
      await this.courseAccess.ensureCanManageCourse(user, dto.courseId);
    }

    const session = await this.repository.create({
      title: dto.title,
      description: dto.description,
      kind: dto.kind,
      capacity,
      startAt: dto.startAt,
      endAt: dto.endAt,
      meetingUrl: dto.meetingUrl,
      mentor: { connect: { id: user.id } },
      ...(dto.courseId ? { course: { connect: { id: dto.courseId } } } : {}),
    });

    // مسجّلو المعسكر يدخلون سجلّ الجلسة فوراً: هم من سيحضرها، ومنهم تُقرأ
    // قائمة المشاركين والتذكيرات وإشعارات التسجيل.
    if (dto.courseId) {
      await this.roster.syncQuietly('جلسة جديدة', () =>
        this.roster.addEnrolledToSession(session.id, dto.courseId as string),
      );
    }

    return session;
  }

  async update(
    user: AuthUser,
    id: string,
    dto: UpdateSessionDto,
  ): Promise<LiveSession> {
    const session = await this.access.ensureCanManage(user, id);
    this.ensureOpen(session);

    if (dto.capacity !== undefined && dto.capacity < session.participants.length) {
      throw new BadRequestException(
        'السعة الجديدة أقل من عدد المشاركين الحاليين',
      );
    }

    const updated = await this.repository.update(id, {
      ...(dto.title === undefined ? {} : { title: dto.title }),
      ...(dto.description === undefined ? {} : { description: dto.description }),
      ...(dto.meetingUrl === undefined ? {} : { meetingUrl: dto.meetingUrl }),
      ...(dto.capacity === undefined ? {} : { capacity: dto.capacity }),
      ...(dto.startAt && dto.endAt
        ? { startAt: dto.startAt, endAt: dto.endAt }
        : {}),
    });

    // تغيير الموعد أو الرابط يعني شيئاً للمشارك — نُعلمه بدل أن يكتشفه بنفسه
    if (dto.startAt || dto.meetingUrl) {
      await this.notifyParticipants(
        session,
        'تحديث على جلستك',
        `طرأ تغيير على «${session.title}» — راجع تفاصيل الجلسة.`,
      );
    }
    return updated;
  }

  async cancel(user: AuthUser, id: string): Promise<LiveSession> {
    const session = await this.access.ensureCanManage(user, id);
    this.ensureOpen(session);

    const cancelled = await this.repository.update(id, { status: 'CANCELLED' });
    await this.notifyParticipants(
      session,
      'أُلغيت الجلسة',
      `أُلغيت جلسة «${session.title}» المقرّرة ${formatAr(session.startAt)}.`,
    );
    return cancelled;
  }

  /** إنهاء الجلسة: ملخّص، رابط تسجيل، وحضور — ثم إشعار بالملخص. */
  async complete(
    user: AuthUser,
    id: string,
    dto: CompleteSessionDto,
  ): Promise<LiveSession> {
    const session = await this.access.ensureCanManage(user, id);
    if (session.status === 'CANCELLED') {
      throw new BadRequestException('لا يمكن إنهاء جلسة ملغاة');
    }

    for (const [studentId, attended] of Object.entries(dto.attendance ?? {})) {
      if (!session.participants.some((p) => p.studentId === studentId)) {
        throw new BadRequestException('أحد المعرّفات ليس مشاركاً في الجلسة');
      }
      await this.repository.setAttendance(id, studentId, attended);
    }

    const completed = await this.repository.update(id, {
      status: 'COMPLETED',
      ...(dto.summary === undefined ? {} : { summary: dto.summary }),
      ...(dto.recordingUrl === undefined
        ? {}
        : { recordingUrl: dto.recordingUrl }),
    });

    await this.notifyParticipants(
      session,
      'ملخّص الجلسة جاهز',
      dto.summary?.slice(0, 300) ??
        `انتهت جلسة «${session.title}» — راجع المهام المطلوبة منك.`,
    );
    return completed;
  }

  /**
   * نشر تسجيل الجلسة أو تحديثه — قبل إنهائها أو بعده، لا للملغاة.
   *
   * المشارك يُشعَر عند **أول** نشر فقط: تصحيح رابط لاحقاً لا يستحقّ إشعاراً
   * ثانياً. ومن غاب عن الجلسة هو أحوج الناس لهذا الإشعار — التسجيل طريقه
   * الوحيد لتعويضها.
   */
  async setRecording(
    user: AuthUser,
    id: string,
    dto: RecordingDto,
  ): Promise<LiveSession> {
    const session = await this.access.ensureCanManage(user, id);
    if (session.status === 'CANCELLED') {
      throw new BadRequestException('لا يُنشر تسجيل لجلسة ملغاة');
    }

    const updated = await this.repository.update(id, {
      recordingUrl: dto.recordingUrl,
    });

    if (!session.recordingUrl) {
      await this.notifyParticipants(
        session,
        'تسجيل الجلسة متاح',
        `تسجيل جلسة «${session.title}» متاح الآن — تابعه متى شئت من صفحة المعسكر.`,
      );
    }
    return updated;
  }

  // ───────────────────────────── حجز (الطالب) ─────────────────────────────

  /**
   * حجز فتحة من تقويم المرشد. التزامن محكوم بقيد `@unique` على `scheduleId`:
   * لو حجز طالبان الفتحة نفسها في اللحظة ذاتها، تنجح واحدة ويرتدّ الآخر بـ409
   * بدل أن يفوز الاثنان. لا يُعوَّل على فحصٍ مسبق وحده لأنه لا يمنع السباق.
   */
  async book(userId: string, dto: BookSessionDto): Promise<LiveSession> {
    const schedule = await this.repository.findSchedule(dto.scheduleId);
    if (!schedule) throw new NotFoundException('الموعد غير موجود');
    this.ensureFuture(schedule.startAt);

    try {
      const session = await this.repository.createBooking({
        schedule,
        studentId: userId,
        goals: dto.goals,
      });

      await this.notifications.create({
        userId: schedule.mentorId,
        type: 'SYSTEM',
        title: 'حجز جلسة جديدة',
        message: `حُجزت جلسة «${schedule.title}» ${formatAr(schedule.startAt)}.`,
        data: { sessionId: session.id },
      });
      return session;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('هذا الموعد محجوز — اختر موعداً آخر');
      }
      throw error;
    }
  }

  /** الانضمام لجلسة جماعية. السعة تُفحص، والتفرّد يمنع الانضمام مرتين. */
  async join(userId: string, sessionId: string, dto: JoinSessionDto) {
    const session = await this.access.getSessionOrThrow(sessionId);
    this.ensureOpen(session);
    this.ensureFuture(session.startAt);
    if (session.kind !== 'GROUP') {
      throw new BadRequestException('هذه جلسة فردية تُحجز من التقويم');
    }
    // جلسة مرتبطة بدورة أو معسكر: الوصول يأتي من التسجيل لا من حجز مباشر.
    // بدون هذا الشرط كان أي طالب ينضم لجلسة معسكر مدفوع مجاناً.
    this.ensureNotCourseBound(session);

    const taken = await this.repository.countParticipants(sessionId);
    if (taken >= session.capacity) {
      throw new ConflictException('اكتمل عدد المقاعد في هذه الجلسة');
    }

    try {
      return await this.repository.addParticipant(sessionId, userId, dto.goals);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('أنت مسجّل في هذه الجلسة بالفعل');
      }
      throw error;
    }
  }

  /**
   * تسجيل الطالب حضوره بنفسه عند ضغط زرّ الدخول.
   *
   * معسكرات إترا تُدار عبر ديسكورد، فالمنصة لا ترى الحضور بأي وسيلة أخرى؛
   * وتعليم المرشد اليدوي عند إنهاء الجلسة يبقى المرجع الذي يعلو على هذا.
   * ولذلك لا يُنقص هذا النداء حضوراً قُرّر: `attended = true` فقط، أبداً
   * `false` — مرشدٌ شطب اسم طالب لا يعيده الطالب بضغطة.
   *
   * النافذة هي نفسها نافذة فتح الرابط (`isSessionJoinable`): ربع ساعة قبل
   * البداية حتى النهاية. خارجها لا معنى للحضور.
   */
  async markSelfAttendance(userId: string, sessionId: string): Promise<void> {
    const session = await this.access.getSessionOrThrow(sessionId);
    if (!isSessionJoinable(session, this.now())) {
      throw new BadRequestException('لا يُسجَّل الحضور خارج وقت الجلسة');
    }

    const participant = await this.repository.findParticipant(sessionId, userId);
    if (!participant) throw new NotFoundException('لست مشاركاً في هذه الجلسة');
    if (participant.attended) return;

    await this.repository.setAttendance(sessionId, userId, true);
  }

  /**
   * انسحاب الطالب. الجلسة الفردية تُلغى بانسحاب صاحبها الوحيد — إبقاؤها
   * «مجدولة» بلا مشارك يترك المرشد ينتظر أحداً لن يأتي، ويحبس فتحة التقويم.
   */
  async leave(userId: string, sessionId: string): Promise<void> {
    const session = await this.access.getSessionOrThrow(sessionId);
    this.ensureOpen(session);
    this.ensureFuture(session.startAt, 'لا يمكن الانسحاب من جلسة بدأت');
    // الانسحاب ممنوع من جلسة الدفعة كما الانضمام: صفّ المشاركة هو ما يمنح
    // المشتري رؤية الجلسة، فحذفه يحبسه خارج جلسة دفع ثمنها.
    this.ensureNotCourseBound(session, 'لا يمكن الانسحاب من جلسة معسكر');

    const participant = await this.repository.findParticipant(sessionId, userId);
    if (!participant) throw new NotFoundException('لست مشاركاً في هذه الجلسة');

    await this.repository.removeParticipant(sessionId, userId);

    if (session.kind === 'ONE_ON_ONE') {
      await this.repository.update(sessionId, { status: 'CANCELLED' });
      await this.notifications.create({
        userId: session.mentorId,
        type: 'SYSTEM',
        title: 'أُلغي حجز جلسة',
        message: `انسحب الطالب من «${session.title}» ${formatAr(session.startAt)}.`,
        data: { sessionId },
      });
    }
  }

  // ────────────────────── الأهداف والمهام (المرشد) ──────────────────────

  async addActionItem(
    user: AuthUser,
    sessionId: string,
    dto: ActionItemDto,
  ): Promise<SessionActionItem> {
    await this.access.ensureCanManage(user, sessionId);
    const order = await this.repository.countActionItems(sessionId);
    return this.repository.addActionItem(sessionId, dto.text, order);
  }

  async updateActionItem(
    user: AuthUser,
    itemId: string,
    dto: UpdateActionItemDto,
  ): Promise<SessionActionItem> {
    const item = await this.repository.findActionItem(itemId);
    if (!item) throw new NotFoundException('المهمة غير موجودة');
    await this.access.ensureCanManage(user, item.sessionId);
    return this.repository.updateActionItem(itemId, dto);
  }

  async deleteActionItem(user: AuthUser, itemId: string): Promise<void> {
    const item = await this.repository.findActionItem(itemId);
    if (!item) throw new NotFoundException('المهمة غير موجودة');
    await this.access.ensureCanManage(user, item.sessionId);
    await this.repository.deleteActionItem(itemId);
  }

  // ─────────────────────── تقويم توفّر المرشد ───────────────────────

  listSchedules(mentorId: string) {
    return this.repository.listSchedules(mentorId, this.now());
  }

  createSchedule(user: AuthUser, dto: CreateScheduleDto): Promise<MentorSchedule> {
    this.ensureFuture(dto.startAt);
    return this.repository.createSchedule({
      title: dto.title,
      description: dto.description,
      startAt: dto.startAt,
      endAt: dto.endAt,
      meetingUrl: dto.meetingUrl,
      mentor: { connect: { id: user.id } },
    });
  }

  async deleteSchedule(user: AuthUser, scheduleId: string): Promise<MentorSchedule> {
    await this.access.ensureCanManageSchedule(user, scheduleId);
    const booked = await this.repository.listSchedules(user.id, new Date(0));
    const target = booked.find((row) => row.id === scheduleId);
    if (target?.session && target.session.status === 'SCHEDULED') {
      throw new BadRequestException(
        'الموعد محجوز بجلسة قائمة — ألغِ الجلسة أولاً',
      );
    }
    return this.repository.deleteSchedule(scheduleId);
  }

  // ─────────────────────────────── مساعدات ───────────────────────────────

  private ensureFuture(when: Date, message = 'لا يمكن الحجز في وقت مضى'): void {
    if (when.getTime() <= this.now().getTime()) {
      throw new BadRequestException(message);
    }
  }

  private ensureOpen(session: { status: string }): void {
    if (session.status !== 'SCHEDULED') {
      throw new BadRequestException('هذه الجلسة لم تعد مجدولة');
    }
  }

  /**
   * الجلسة المرتبطة بدورة أو معسكر لا تُحجز ولا يُنسحب منها فرداً: صفوف
   * المشاركة فيها يقودها التسجيل في الدورة (`BootcampRosterService`)، وفتحها
   * للحجز المباشر يمنح وصولاً مجانياً لمحتوى مدفوع.
   */
  private ensureNotCourseBound(
    session: { courseId?: string | null },
    message = 'جلسة معسكر — الوصول يكون بشراء المعسكر',
  ): void {
    // `!= null` مقصود: يلتقط `null` و`undefined` معاً. القاعدة تعيد `null`
    // دائماً، لكن الشرط الصارم `!== null` كان يرمي لأي جلسة بلا الحقل أصلاً.
    if (session.courseId != null) {
      throw new BadRequestException(message);
    }
  }

  private async notifyParticipants(
    session: SessionWithRelations,
    title: string,
    message: string,
  ): Promise<void> {
    // كتابة واحدة لكل المشاركين — لا صفّاً لكل طالب. جلسة معسكر قد تضمّ مئات.
    await this.notifications.createForUsers(
      session.participants.map((participant) => participant.studentId),
      {
        type: 'SYSTEM',
        title,
        message,
        data: { sessionId: session.id },
      },
    );
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === UNIQUE_VIOLATION
  );
}

function formatAr(date: Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(date);
}
