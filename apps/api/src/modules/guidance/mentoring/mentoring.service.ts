import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  type AssignGuidanceMentorInput,
  type CreateGuidanceMentorInput,
  type UpdateGuidanceMentorInput,
  guidanceMatchingRequirementsSchema,
  type GuidanceMatchingRequirements,
} from "@etra/validators";
import { NotificationsService } from "../../notifications/notifications.service";
import { GuidanceAccessService } from '../core/guidance-access.service';
import { assignmentNotifications } from "./mentoring-notifications";
import { evaluateMentor, rankMentors, UNMEASURED_CRITERIA } from "./matching";
import {
  GUIDANCE_MENTORING_REPOSITORY,
  type GuidanceMentoringRepository,
} from "./mentoring.repository";

const ASSIGN_REFUSALS = {
  NOT_FOUND: () => new NotFoundException("الاشتراك غير موجود"),
  NOT_ASSIGNABLE: () =>
    new ConflictException("الاشتراك غير مدفوع أو منتهٍ — لا يُعيَّن له مرشد"),
  MENTOR_UNAVAILABLE: () =>
    new ConflictException("المرشد موقوف عن استقبال طلاب جدد"),
  INELIGIBLE: () => new ConflictException("المرشد غير مؤهَّل لهذا الاشتراك"),
  FULL: () =>
    new ConflictException("امتلأت سعة المرشد الآن — اختر غيره أو ارفع سعته"),
  SAME_MENTOR: () => new ConflictException("هذا المرشد معيَّن للطالب بالفعل"),
  STALE: () =>
    new ConflictException(
      "تغيّر المرشد المعيَّن لهذا الطالب قبل حفظك — حدّث الصفحة وراجع",
    ),
  CONFLICT: () =>
    new ConflictException("عُيّن مرشد لهذا الاشتراك للتو — حدّث الصفحة"),
} as const;

/**
 * مرشدو الإرشاد والمطابقة (§29). الأدمن يضمّ المرشد ويحدّد مجالاته ومساراته
 * وسعته، ويعتمد التعيين بسبب مكتوب. المرشد يرى طلابه المعيَّنين وتقاريرهم.
 */
@Injectable()
export class GuidanceMentoringService {
  private readonly logger = new Logger(GuidanceMentoringService.name);
  constructor(
    @Inject(GUIDANCE_MENTORING_REPOSITORY)
    private readonly repo: GuidanceMentoringRepository,
    private readonly notifications: NotificationsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  listMentors() {
    return this.repo.listMentors();
  }

  candidates(query: string) {
    return this.repo.mentorCandidates(query);
  }

  async createMentor(actorId: string, input: CreateGuidanceMentorInput) {
    const created = await this.repo.createMentor(input, actorId);
    if (created === "NOT_MENTOR")
      throw new BadRequestException("الحساب ليس حساب مرشد");
    if (created === "EXISTS")
      throw new ConflictException("هذا المرشد منضمّ للإرشاد بالفعل");
    if (created === "UNKNOWN_TRACK")
      throw new BadRequestException(
        "مسار أو مستوى الأهلية غير موجود أو غير مشمول بمسارات المرشد",
      );
    return created;
  }

  async updateMentor(
    actorId: string,
    id: string,
    input: UpdateGuidanceMentorInput,
  ) {
    const updated = await this.repo.updateMentor(id, input, actorId);
    if (updated === "NOT_FOUND")
      throw new NotFoundException("المرشد غير موجود");
    if (updated === "CAPACITY_OCCUPIED")
      throw new ConflictException(
        "لا تُخفَّض السعة تحت عدد الطلاب القائمين مع المرشد",
      );
    if (updated === "UNKNOWN_TRACK")
      throw new BadRequestException(
        "مسار أو مستوى الأهلية غير موجود أو غير مشمول بمسارات المرشد",
      );
    return updated;
  }

  queue() {
    return this.repo.matchingQueue();
  }

  /** الاشتراك وتقريره، والمرشدون مرتّبين بأسباب ترشيحهم وموانع أهليتهم. */
  async matches(
    enrollmentId: string,
    rawRequirements?: { language?: string; levelKey?: string },
  ) {
    const subject = await this.repo.matchSubject(enrollmentId);
    if (!subject) throw new NotFoundException("الاشتراك غير موجود");
    let requirements: GuidanceMatchingRequirements | undefined;
    if (rawRequirements?.language || rawRequirements?.levelKey) {
      const parsed =
        guidanceMatchingRequirementsSchema.safeParse(rawRequirements);
      if (!parsed.success)
        throw new BadRequestException("أكّد لغة الطالب ومستوى المسار للمطابقة");
      if (!subject.levels.some((l) => l.key === parsed.data.levelKey))
        throw new BadRequestException("المستوى ليس ضمن إصدار مسار الطالب");
      requirements = parsed.data;
    }
    const mentors = await this.repo.mentorsForMatching();
    const ctx = {
      trackId: subject.track.id,
      family: subject.track.family,
      studentUserId: subject.student.id,
      requirements,
    };
    return {
      enrollment: subject,
      candidates: rankMentors(ctx, mentors).map(({ score: _score, ...m }) => m),
      unmeasured: UNMEASURED_CRITERIA,
      requirements: requirements ?? null,
    };
  }

  async assign(
    actorId: string,
    enrollmentId: string,
    input: AssignGuidanceMentorInput,
  ) {
    const subject = await this.repo.matchSubject(enrollmentId);
    if (!subject) throw new NotFoundException("الاشتراك غير موجود");
    const requirements = guidanceMatchingRequirementsSchema.safeParse(
      input.requirements,
    );
    if (!requirements.success)
      throw new BadRequestException(
        "أكّد لغة الطالب ومستوى المسار قبل التعيين",
      );
    if (!subject.levels.some((l) => l.key === requirements.data.levelKey))
      throw new BadRequestException("المستوى ليس ضمن إصدار مسار الطالب");
    const mentor = (await this.repo.mentorsForMatching()).find(
      (m) => m.id === input.mentorId,
    );
    if (!mentor) throw new NotFoundException("المرشد غير موجود");
    // الأهلية تُفحص هنا أيضاً لا في الواجهة وحدها: مرشد خارج المجال لا يُعيَّن بطلب مباشر.
    const fit = evaluateMentor(
      {
        trackId: subject.track.id,
        family: subject.track.family,
        studentUserId: subject.student.id,
        requirements: requirements.data,
      },
      mentor,
    );
    if (!fit.eligible) {
      throw new ConflictException({
        message: "المرشد غير مؤهَّل لهذا الاشتراك",
        issues: fit.blockers,
      });
    }

    const result = await this.repo.assign({
      enrollmentId,
      mentorId: input.mentorId,
      replaceMentorId: input.replaceMentorId,
      reason: input.reason,
      actorId,
      requirements: requirements.data,
    });
    if (!result.ok) throw ASSIGN_REFUSALS[result.reason]();
    for (const notification of assignmentNotifications(enrollmentId, result)) {
      try {
        await this.notifications.create(notification);
      } catch (error) {
        this.logger.warn(String(error));
      }
    }
    return { ok: true };
  }

  async myStudents(mentorUserId: string) {
    const rows = await this.repo.mentorStudents(mentorUserId);
    return this.access ? this.access.filterEnrollmentRows({ id: mentorUserId, role: 'MENTOR' }, rows) : rows;
  }
}
