import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  SupportRequesterPage,
  SupportRequesterSection,
} from "@etra/validators";
import { PrismaService } from "../../database/prisma/prisma.service";
import { isActiveEnrollment } from "../enrollments/enrollment-active";

const course = {
  id: true,
  title: true,
  slug: true,
  kind: true,
  status: true,
  deletedAt: true,
} as const;
const person = { id: true, fullName: true } as const;

/** ملف خدمة للأدمن، يُحدد صاحبه من التذكرة؛ جميع الحقول تُختار صراحة. */
@Injectable()
export class SupportRequesterService {
  constructor(private readonly prisma: PrismaService) {}

  private async owner(ticketId: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { userId: true },
    });
    if (!ticket) throw new NotFoundException("التذكرة غير موجودة");
    return ticket.userId;
  }

  async profile(ticketId: string) {
    const id = await this.owner(ticketId);
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        avatarUrl: true,
        bio: true,
        role: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        deletedAt: true,
        lastLoginAt: true,
        emailVerifiedAt: true,
        studentEmail: true,
        studentVerifiedAt: true,
        studentVerifiedUntil: true,
        studentVerificationMethod: true,
        studentUniversity: { select: { id: true, name: true } },
        mentorProfile: {
          select: {
            title: true,
            specialization: true,
            expertise: true,
            hiredAt: true,
            deletedAt: true,
          },
        },
        ambassadorProfile: {
          select: {
            code: true,
            isActive: true,
            totalEarnings: true,
            commissionPerSubscription: true,
            payoutAccountName: true,
            payoutBankName: true,
            payoutIban: true,
            deletedAt: true,
            _count: { select: { referrals: true, sales: true, payouts: true } },
          },
        },
        wallet: {
          select: {
            balance: true,
            currency: true,
            _count: { select: { transactions: true } },
          },
        },
        assignedMentors: {
          where: { deletedAt: null },
          select: { mentor: { select: person } },
          take: 20,
        },
        _count: {
          select: {
            enrollments: true,
            payments: true,
            invoices: true,
            subscriptions: true,
            submissions: true,
            quizAttempts: true,
            certificates: true,
            lessonProgress: true,
            supportTickets: true,
            mentoredEnrollments: true,
            createdCourses: true,
          },
        },
      },
    });
    if (!user) throw new NotFoundException("صاحب التذكرة غير موجود");
    return user;
  }

  async section(
    ticketId: string,
    section: SupportRequesterSection,
    query: SupportRequesterPage,
  ) {
    const id = await this.owner(ticketId);
    const paging = {
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    };
    const owner = { userId: id };
    const student = { studentId: id };
    switch (section) {
      case "enrollments": {
        const page = await this.paginate(
          this.prisma.enrollment.findMany({
            where: student,
            ...paging,
            orderBy: [{ enrolledAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              status: true,
              progressPercent: true,
              enrolledAt: true,
              completedAt: true,
              expiresAt: true,
              accessStartsAt: true,
              accessPolicyVersion: true,
              deletedAt: true,
              activeGrantId: true,
              course: { select: course },
              mentor: { select: person },
            },
          }),
          this.prisma.enrollment.count({ where: student }),
          query,
        );
        const now = new Date();
        return {
          ...page,
          items: page.items.map((row) => ({
            ...row,
            hasAccess: isActiveEnrollment(row, now) && !row.course.deletedAt,
            accessState: row.course.deletedAt
              ? "COURSE_REMOVED"
              : row.deletedAt
                ? "REVOKED"
                : !["ACTIVE", "COMPLETED"].includes(row.status)
                  ? row.status
                  : row.expiresAt && row.expiresAt <= now
                    ? "EXPIRED"
                    : isActiveEnrollment(row, now)
                      ? "ACTIVE"
                      : row.status,
          })),
        };
      }
      case "payments":
        return this.paginate(
          this.prisma.payment.findMany({
            where: owner,
            ...paging,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              type: true,
              status: true,
              provider: true,
              amount: true,
              currency: true,
              description: true,
              createdAt: true,
              paidAt: true,
              refundedAt: true,
              originalAmount: true,
              discountAmount: true,
              studentDiscountAmount: true,
              offlineReference: true,
              course: { select: course },
              coupon: { select: { code: true } },
              invoice: { select: { id: true, number: true } },
            },
          }),
          this.prisma.payment.count({ where: owner }),
          query,
        );
      case "invoices":
        return this.paginate(
          this.prisma.invoice.findMany({
            where: owner,
            ...paging,
            orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              number: true,
              paymentId: true,
              subtotal: true,
              discountAmount: true,
              total: true,
              currency: true,
              issuedAt: true,
              buyerName: true,
              buyerEmail: true,
              payment: { select: { status: true, course: { select: course } } },
            },
          }),
          this.prisma.invoice.count({ where: owner }),
          query,
        );
      case "subscriptions":
        return this.paginate(
          this.prisma.subscription.findMany({
            where: owner,
            ...paging,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              plan: true,
              status: true,
              amount: true,
              currency: true,
              autoRenew: true,
              startedAt: true,
              currentPeriodStart: true,
              currentPeriodEnd: true,
              cancelledAt: true,
              createdAt: true,
            },
          }),
          this.prisma.subscription.count({ where: owner }),
          query,
        );
      case "assignments":
        return this.paginate(
          this.prisma.assignmentSubmission.findMany({
            where: student,
            ...paging,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              status: true,
              score: true,
              content: true,
              fileUrl: true,
              feedback: true,
              submittedAt: true,
              reviewedAt: true,
              createdAt: true,
              certificatePassed: true,
              assignment: {
                select: {
                  id: true,
                  title: true,
                  maxScore: true,
                  dueAt: true,
                  kind: true,
                  course: { select: course },
                },
              },
              reviewedBy: { select: person },
            },
          }),
          this.prisma.assignmentSubmission.count({ where: student }),
          query,
        );
      case "quizzes":
        return this.paginate(
          this.prisma.quizAttempt.findMany({
            where: student,
            ...paging,
            orderBy: [{ startedAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              attemptNo: true,
              score: true,
              passed: true,
              status: true,
              startedAt: true,
              submittedAt: true,
              quiz: {
                select: {
                  id: true,
                  title: true,
                  passingScore: true,
                  course: { select: course },
                },
              },
            },
          }),
          this.prisma.quizAttempt.count({ where: student }),
          query,
        );
      case "certificates":
        return this.paginate(
          this.prisma.certificate.findMany({
            where: student,
            ...paging,
            orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              certificateNumber: true,
              status: true,
              issuedAt: true,
              revokedAt: true,
              source: true,
              emailedAt: true,
              course: { select: course },
            },
          }),
          this.prisma.certificate.count({ where: student }),
          query,
        );
      case "lessons":
        return this.paginate(
          this.prisma.lessonProgress.findMany({
            where: student,
            ...paging,
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              status: true,
              watchedSeconds: true,
              completedAt: true,
              updatedAt: true,
              lesson: {
                select: {
                  id: true,
                  title: true,
                  module: { select: { course: { select: course } } },
                },
              },
            },
          }),
          this.prisma.lessonProgress.count({ where: student }),
          query,
        );
      case "tickets":
        return this.paginate(
          this.prisma.supportTicket.findMany({
            where: owner,
            ...paging,
            orderBy: [{ lastReplyAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              subject: true,
              category: true,
              priority: true,
              status: true,
              createdAt: true,
              lastReplyAt: true,
              assignedTo: { select: person },
              _count: { select: { messages: true } },
            },
          }),
          this.prisma.supportTicket.count({ where: owner }),
          query,
        );
      case "courses": {
        const where = { OR: [{ mentorId: id }, { createdById: id }] };
        return this.paginate(
          this.prisma.course.findMany({
            where,
            ...paging,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              ...course,
              createdAt: true,
              _count: { select: { enrollments: true } },
            },
          }),
          this.prisma.course.count({ where }),
          query,
        );
      }
      case "wallet": {
        const where = { wallet: { userId: id } };
        const page = await this.paginate(
          this.prisma.walletTransaction.findMany({
            where,
            ...paging,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              type: true,
              amount: true,
              description: true,
              createdAt: true,
              wallet: { select: { currency: true } },
            },
          }),
          this.prisma.walletTransaction.count({ where }),
          query,
        );
        return {
          ...page,
          items: page.items.map(({ wallet, ...row }) => ({
            ...row,
            currency: wallet.currency,
          })),
        };
      }
    }
  }

  private async paginate<T>(
    items: Promise<T[]>,
    count: Promise<number>,
    query: SupportRequesterPage,
  ) {
    const [rows, total] = await Promise.all([items, count]);
    return {
      items: rows,
      total,
      ...query,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }
}
