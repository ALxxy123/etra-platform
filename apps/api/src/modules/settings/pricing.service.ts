import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { SubscriptionPlan } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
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

  /** سعر دورة قابلة للشراء. الدورة المجانية تُسجَّل مباشرة بلا دفع. */
  async coursePrice(courseId: string): Promise<number> {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { price: true, isFree: true },
    });
    if (!course) throw new NotFoundException("الدورة غير موجودة");
    if (course.isFree) {
      throw new BadRequestException("هذه الدورة مجانية — سجّل مباشرة");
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
