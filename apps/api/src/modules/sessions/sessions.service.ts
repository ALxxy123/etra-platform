import { liveClassroomAvailableFor } from '../../config/live-classroom-availability';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LiveSession, MentorSchedule, SessionActionItem } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import {
  isSessionJoinable,
  redactCourseMeetingUrl,
} from '../courses/bootcamp-status';
import { BootcampRosterService } from '../courses/bootcamp-roster.service';
import { assertWithinActiveAccess } from '../enrollments/enrollment-access-policy';
import { LifecycleService } from '../lifecycle/lifecycle.service';
import { CertificatesService } from '../certificates/certificates.service';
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
  BatchSessionsDto,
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

/**
 * ⚠️ أهداف الحجز يكتبها الطالب لمرشده. كان الحاضر يقرأ أهداف كل زملائه في
 * تفاصيل الجلسة وقوائمه — يبقى له صفّه كاملاً، ولغيره بلا أهداف.
 */
function hidePeerGoals<T extends { participants: Array<{ studentId: string; goals: string | null }> }>(
  session: T,
  viewerId: string,
): T {
  return {
    ...session,
    participants: session.participants.map((participant) =>
      participant.studentId === viewerId ? participant : { ...participant, goals: null },
    ),
  };
}

@Injectable()
export class SessionsService {
  constructor(
    @Inject(SESSIONS_REPOSITORY)
    private readonly repository: ISessionsRepository,
    private readonly access: SessionAccessService,
    private readonly notifications: NotificationsService,
    private readonly courseAccess: CourseAccessService,
    private readonly roster: BootcampRosterService,
    private readonly lifecycle: LifecycleService,
    @Optional() private readonly certificates?: CertificatesService,
  ) {}

  /** حقن قابل للاستبدال في الاختبار بدل التلاعب بالساعة العامة. */
  protected now(): Date {
    return new Date();
  }

  // ───────────────────────────── قراءة ─────────────────────────────

  async listMine(user: AuthUser, scope: SessionListFilter['scope']) {
    const filter: SessionListFilter = { scope, now: this.now() };
    if (user.role === 'MENTOR' || user.role === 'ADMIN') {
      return this.repository.listForMentor(user.id, filter);
    }
    return this.asAttendee(
      await this.repository.listForStudent(user.id, filter),
      user.id,
    );
  }

  /** جلسات الطالب تحديداً — يحتاجها المرشد أيضاً حين يستعرض حسابه كمتعلّم. */
  async listAsParticipant(userId: string, scope: SessionListFilter['scope']) {
    return this.asAttendee(
      await this.repository.listForStudent(userId, { scope, now: this.now() }),
      userId,
    );
  }

  async getOne(user: AuthUser, id: string): Promise<SessionWithRelations> {
    const session = await this.access.ensureCanView(user, id, this.now());
    return user.role === 'ADMIN' || session.mentorId === user.id
      ? session
      : hidePeerGoals(redactCourseMeetingUrl(session, this.now()), user.id);
  }

  /** جدول المعسكر كاملاً لمن يديره — أيّاً كان منشئ كل جلسة. */
  async listForCourse(
    user: AuthUser,
    courseId: string,
  ): Promise<SessionWithRelations[]> {
    await this.courseAccess.ensureCanManageCourse(user, courseId);
    return this.repository.listForCourse(courseId);
  }

  /** ما يراه الحاضر: رابط جلسة المعسكر مقفل حتى نافذة الدخول. */
  private asAttendee(sessions: SessionWithRelations[], viewerId: string) {
    const now = this.now();
    return sessions.map((session) =>
      hidePeerGoals(redactCourseMeetingUrl(session, now), viewerId),
    );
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

  /**
   * الجلسات الجماعية المفتوحة، مع تعليم ما امتلأ منها ليعرضه العميل معطّلاً.
   *
   * ⚠️ يقرؤه أي مستخدم مصادَق، فلا يحمل شيئاً عن المشاركين: كان يُرجع صفوفهم
   * كاملة (الاسم والصورة والمعرّف و**الأهداف التي كتبها الطالب عند الحجز**)
   * لكل من فتح الصفحة. العدد وحده يكفي البطاقة.
   */
  async listOpenGroupSessions() {
    const sessions = await this.repository.listOpenGroupSessions(this.now());
    return sessions.map(
      ({
        meetingUrl: _meetingUrl,
        recordingUrl: _recordingUrl,
        participants,
        ...session
      }) => ({
        ...session,
        summary: null,
        actionItems: [],
        participants: [],
        seatsTaken: participants.length,
        seatsLeft: Math.max(0, session.capacity - participants.length),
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
    const course = dto.courseId
      ? await this.courseAccess.ensureCanManageCourse(user, dto.courseId)
      : null;
    if (dto.courseId) await this.ensureWithinCourseAccess(dto.courseId, dto.endAt);

    const session = await this.repository.create({
      title: dto.title,
      description: dto.description,
      kind: dto.kind,
      capacity,
      startAt: dto.startAt,
      endAt: dto.endAt,
      meetingUrl: dto.meetingUrl,
      mentor: { connect: { id: this.courseSessionMentorId(user, course) } },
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

  /**
   * جدول معسكر كامل من «منشئ الجدول» — كلّه أو لا شيء.
   *
   * كان المرشد ينشئ جلسة المعسكر واحدة واحدة من نموذج «ورشة» عامّ. والتداخل
   * يُرفض هنا لا في الواجهة وحدها: جلستان في وقت واحد لطالب واحد خطأ لا يُصلحه
   * إلا إلغاء إحداهما وإشعار الجميع مرّتين.
   */
  /** Do not let a mentor schedule a delivery mode they (and their students) cannot open. */
  private ensureLiveClassroom(mentorId: string) {
    // Course mentors are MENTOR accounts; admins scheduling for them pass the mentor id.
    if (!liveClassroomAvailableFor((key) => process.env[key], { id: mentorId, role: 'MENTOR' })) {
      throw new BadRequestException('فصل إترا المباشر غير مفعّل لحسابك بعد — اختر رابطاً خارجياً');
    }
  }

  async createBatch(
    user: AuthUser,
    courseId: string,
    dto: BatchSessionsDto,
  ): Promise<LiveSession[]> {
    const course = await this.courseAccess.ensureCanManageCourse(user, courseId);
    const mentorId = this.courseSessionMentorId(user, course);
    if (dto.sessions.some((row) => row.delivery === 'ETRA_LIVE')) this.ensureLiveClassroom(mentorId);
    for (const row of dto.sessions) {
      this.ensureFuture(row.startAt, `موعد «${row.title}» مضى — اختر وقتاً قادماً`);
    }

    const existing = (await this.repository.listForCourse(courseId)).filter(
      (session) => session.status !== 'CANCELLED',
    );
    const overlaps = (a: { startAt: Date; endAt: Date }, b: { startAt: Date; endAt: Date }) =>
      a.startAt < b.endAt && b.startAt < a.endAt;
    dto.sessions.forEach((row, index) => {
      const inBatch = dto.sessions.slice(0, index).find((other) => overlaps(row, other));
      const clash = inBatch ?? existing.find((other) => overlaps(row, other));
      if (clash) {
        throw new BadRequestException(
          `«${row.title}» تتداخل مع «${clash.title}» — عدّل موعد إحداهما`,
        );
      }
    });
    const lastEnd = dto.sessions.reduce<Date | null>(
      (latest, row) => (!latest || row.endAt > latest ? row.endAt : latest),
      null,
    );
    await this.ensureWithinCourseAccess(courseId, lastEnd);

    const created = await this.repository.createMany(
      dto.sessions.map((row) => ({
        title: row.title,
        description: row.description,
        kind: 'GROUP' as const,
        // السعة لا تحكم جلسة المعسكر: الحضور يتبع الشراء لا الحجز
        // (`ensureNotCourseBound`). الحدّ الأعلى حتى لا تبدو «ممتلئة».
        capacity: 200,
        startAt: row.startAt,
        endAt: row.endAt,
        // الفصل المدمج لا يحتاج رابطاً: غرفته مربوطة بمعرّف الجلسة نفسها.
        meetingUrl: row.delivery === 'ETRA_LIVE' ? null : row.meetingUrl,
        delivery: row.delivery,
        mentor: { connect: { id: mentorId } },
        course: { connect: { id: courseId } },
      })),
    );

    for (const session of created) {
      await this.roster.syncQuietly('جدول المعسكر', () =>
        this.roster.addEnrolledToSession(session.id, courseId),
      );
    }

    // إشعار واحد للجدول كلّه لا إشعار لكل جلسة — عشر رسائل متتالية ضجيج.
    const first = created[0] ? await this.repository.findById(created[0].id) : null;
    if (first?.participants.length) {
      await this.notifications.createForUsers(
        first.participants.map((participant) => participant.studentId),
        {
          type: 'SYSTEM',
          title: 'نُشر جدول جلسات المعسكر',
          message: `أضاف المرشد ${created.length} ${created.length === 1 ? 'جلسة' : 'جلسات'} إلى جدول معسكرك — افتح خريطة المعسكر لترى مواعيدها.`,
          data: { courseId },
        },
      );
    }
    return created;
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
    if (session.courseId && dto.startAt && dto.endAt) {
      await this.ensureWithinCourseAccess(session.courseId, dto.endAt);
    }

    if (dto.delivery === 'ETRA_LIVE' && session.delivery !== 'ETRA_LIVE') {
      if (!session.courseId) throw new BadRequestException('الفصل المباشر متاح لجلسات المعسكرات فقط');
      this.ensureLiveClassroom(session.mentorId);
    }
    const toLive = dto.delivery === 'ETRA_LIVE';
    const updated = await this.repository.update(id, {
      ...(dto.title === undefined ? {} : { title: dto.title }),
      ...(dto.description === undefined ? {} : { description: dto.description }),
      ...(dto.delivery === undefined ? {} : { delivery: dto.delivery }),
      ...(toLive ? { meetingUrl: null } : dto.meetingUrl === undefined ? {} : { meetingUrl: dto.meetingUrl }),
      ...(dto.capacity === undefined ? {} : { capacity: dto.capacity }),
      ...(dto.startAt && dto.endAt
        ? { startAt: dto.startAt, endAt: dto.endAt }
        : {}),
    });

    // تغيير الموعد أو الرابط يعني شيئاً للمشارك — نُعلمه بدل أن يكتشفه بنفسه
    if (dto.startAt || dto.meetingUrl || (dto.delivery && dto.delivery !== session.delivery)) {
      const recipients = await this.notifyParticipants(
        session,
        'تحديث على جلستك',
        `طرأ تغيير على «${session.title}» — راجع تفاصيل الجلسة.`,
      );
      // البريد للموعد الجديد وحده: تغيير الرابط يظهر داخل المنصة عند الدخول.
      if (dto.startAt && dto.startAt.getTime() !== session.startAt.getTime()) {
        await this.lifecycle.sessionChanged({
          sessionId: session.id,
          courseId: session.courseId,
          title: updated.title,
          startAt: dto.startAt,
          change: 'rescheduled',
          recipients,
        });
      }
    }
    return updated;
  }

  async cancel(user: AuthUser, id: string): Promise<LiveSession> {
    const session = await this.access.ensureCanManage(user, id);
    this.ensureOpen(session);

    const cancelled = await this.repository.update(id, { status: 'CANCELLED' });
    const recipients = await this.notifyParticipants(
      session,
      'أُلغيت الجلسة',
      `أُلغيت جلسة «${session.title}» المقرّرة ${formatAr(session.startAt)}.`,
    );
    await this.lifecycle.sessionChanged({
      sessionId: session.id,
      courseId: session.courseId,
      title: session.title,
      startAt: session.startAt,
      change: 'cancelled',
      recipients,
    });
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

    const attendance = Object.entries(dto.attendance ?? {});
    for (const [studentId] of attendance) {
      if (!session.participants.some((p) => p.studentId === studentId)) {
        throw new BadRequestException('أحد المعرّفات ليس مشاركاً في الجلسة');
      }
    }
    const completed = await this.repository.completeWithAttendance(id, {
      status: 'COMPLETED',
      ...(dto.summary === undefined ? {} : { summary: dto.summary }),
      ...(dto.recordingUrl === undefined
        ? {}
        : { recordingUrl: dto.recordingUrl }),
    }, attendance);
    if (!completed) throw new BadRequestException('لا يمكن إنهاء جلسة ملغاة');

    await this.notifyParticipants(
      session,
      'ملخّص الجلسة جاهز',
      dto.summary?.slice(0, 300) ??
        `انتهت جلسة «${session.title}» — راجع المهام المطلوبة منك.`,
    );
    if (session.courseId) await this.certificates?.reconcile(undefined, session.courseId);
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

    try {
      const result = await this.repository.joinGroupSession(sessionId, userId, () => this.now(), dto.goals);
      switch (result.status) {
        case 'JOINED': return result.participant;
        case 'NOT_FOUND': throw new NotFoundException('الجلسة غير موجودة');
        case 'UNAVAILABLE': throw new BadRequestException('هذه الجلسة لم تعد مجدولة');
        case 'PAST': throw new BadRequestException('لا يمكن الحجز في وقت مضى');
        case 'NOT_GROUP': throw new BadRequestException('هذه جلسة فردية تُحجز من التقويم');
        case 'COURSE_BOUND': throw new BadRequestException('جلسة معسكر — الوصول يكون بشراء المعسكر');
        case 'FULL': throw new ConflictException('اكتمل عدد المقاعد في هذه الجلسة');
      }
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
    this.ensureOpen(session);
    if (!isSessionJoinable(session, this.now())) {
      throw new BadRequestException('لا يُسجَّل الحضور خارج وقت الجلسة');
    }

    const participant = await this.repository.findParticipant(sessionId, userId);
    if (!participant) throw new NotFoundException('لست مشاركاً في هذه الجلسة');
    // صفّ مشاركة بقي بعد سحب الوصول لا يمنح حضوراً جديداً.
    await this.access.ensureCurrentAccess(userId, session, this.now());
    if (participant.attended) return;

    if (!await this.repository.markSelfAttendanceIfScheduled(sessionId, userId, () => this.now())) {
      throw new BadRequestException('هذه الجلسة لم تعد متاحة لتسجيل الحضور');
    }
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

  /**
   * جلسة المعسكر لا تُحدَّد بعد أقرب انتهاء وصول لمشترك حالي: حضورها جزء
   * مما دفع ثمنه، وموعدٌ بعد نافذته وعدٌ لن يستطيع دخوله. يشمل الإنشاء
   * والجدول الكامل وإعادة الجدولة (التعويض).
   */
  private async ensureWithinCourseAccess(
    courseId: string,
    endAt: Date | null,
  ): Promise<void> {
    if (!endAt) return;
    assertWithinActiveAccess(
      endAt,
      await this.repository.earliestActiveTimedEnrollmentExpiry(courseId, this.now()),
    );
  }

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

  /**
   * مرشد جلسة الدورة هو مرشدها المسنَد حين يُنشئها الأدمن نيابةً عنه.
   *
   * كانت الجلسة تُسند لمنشئها دائماً، فجدولٌ بناه الأدمن يصير «جلسات الأدمن»:
   * لا تظهر في «جلساتي» عند المرشد، ويردّ عليه ٤٠٣ حين يعدّلها أو يُنهيها.
   * المرشد الذي يُنشئ بنفسه يبقى هو المرشد.
   */
  private courseSessionMentorId(
    user: AuthUser,
    course: { mentorId: string | null } | null | undefined,
  ): string {
    if (user.role === 'ADMIN' && course?.mentorId) return course.mentorId;
    return user.id;
  }

  /** @returns من أُبلغ فعلاً — يُعاد استعماله لرسائل البريد بالشرط نفسه. */
  private async notifyParticipants(
    session: SessionWithRelations,
    title: string,
    message: string,
  ): Promise<string[]> {
    const ids = session.participants.map((participant) => participant.studentId);
    // جلسة الدورة: من سُحب وصوله يبقى صفّه للتاريخ، لكنه لا يُبلَّغ بملخّص
    // أو تسجيل لم يعد يحقّ له فتحه.
    const recipients =
      session.courseId != null
        ? await this.repository.filterActiveCourseStudents(
            session.courseId,
            ids,
            this.now(),
          )
        : ids;
    // كتابة واحدة لكل المشاركين — لا صفّاً لكل طالب. جلسة معسكر قد تضمّ مئات.
    await this.notifications.createForUsers(
      recipients,
      {
        type: 'SYSTEM',
        title,
        message,
        data: { sessionId: session.id },
      },
    );
    return recipients;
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
