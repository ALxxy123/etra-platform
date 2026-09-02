import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { SubscriptionPlan } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import { isStudentActive } from "../student-verification/student-status";
import { SettingsService } from "./settings.service";

/**
 * سعر القائمة لأي شيء يُباع. مصدر واحد يستخدمه إنشاء الدفع ومعاينة الكوبون
 * معاً — فما يراه العميل في المعاينة هو ما يُحاسَب عليه بالضبط.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async planPrice(plan: SubscriptionPlan): Promise<number> {
    return plan === "YEARLY"
      ? this.settings.get("plans.yearly.price")
      : this.settings.get("plans.monthly.price");
  }

  async planName(plan: SubscriptionPlan): Promise<string> {
    return plan === "YEARLY"
      ? this.settings.get("plans.yearly.name")
      : this.settings.get("plans.monthly.name");
  }

  async mentorSharePct(): Promise<number> {
    return this.settings.get("finance.mentorSharePct");
  }

  /**
   * نسبة خصم الطالب الجامعي **لهذا المستخدم بعينه** — صفر لغير الموثَّق أو
   * لمن انتهت صلاحية توثيقه.
   *
   * تُقرأ حالة التوثيق **طازجة من القاعدة لا من رمز الجلسة**: من يتحقّق من
   * بريده الجامعي الآن يجب أن يرى خصمه في السلّة فوراً، لا بعد تجديد رمزه.
   *
   * ووجودها هنا لا في `PaymentsService` مقصود: هذه الخدمة هي المصدر الواحد
   * لسعر ما يُباع، فتقرؤها مواضع الشراء والمعاينة معاً ولا تتفرّق.
   */
  async studentDiscountPct(userId: string, now: Date = new Date()): Promise<number> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { studentVerifiedAt: true, studentVerifiedUntil: true },
    });
    if (!isStudentActive(user, now)) return 0;
    return this.settings.get("finance.studentDiscountPct");
  }

  /** سعر دورة قابلة للشراء. الدورة المجانية تُسجَّل مباشرة بلا دفع. */
  async coursePrice(courseId: string): Promise<number> {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { price: true, isFree: true },
    });
    if (!course) throw new NotFoundException("المعسكر غير موجود");
    if (course.isFree) {
      throw new BadRequestException("هذا المعسكر مجاني — سجّل مباشرة");
    }
    return Number(course.price);
  }

  /** كل الخطط بأسعارها وأسمائها — تعرضها صفحة الأسعار العامة. */
  async listPlans() {
    const all = await this.settings.getAll();
    return [
      {
        plan: "MONTHLY" as const,
        name: all["plans.monthly.name"],
        price: all["plans.monthly.price"],
        currency: "SAR",
        interval: "MONTH" as const,
      },
      {
        plan: "YEARLY" as const,
        name: all["plans.yearly.name"],
        price: all["plans.yearly.price"],
        currency: "SAR",
        interval: "YEAR" as const,
      },
    ];
  }
}
