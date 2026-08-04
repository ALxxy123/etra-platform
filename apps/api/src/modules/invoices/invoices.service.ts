import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Invoice, Payment } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * يصدر فاتورة لدفعة مدفوعة. idempotent: الدفعة الواحدة لها فاتورة واحدة
   * لا تتغيّر أرقامها بعد الإصدار.
   *
   * ⚠️ **إترا معفاة من ضريبة القيمة المضافة**، فالفاتورة تجارية لا ضريبية:
   * لا نسبة ضريبة ولا مبلغ ضريبة ولا رمز QR نظامي. المبلغ المدفوع هو المبلغ
   * كاملاً. لو سُجّلت المنشأة في الضريبة لاحقاً فالمطلوب إضافة الحقول
   * والرمز — لا إعادة بناء الفوترة، فبنيتها وترقيمها باقيان كما هما.
   */
  async issueForPayment(payment: Payment): Promise<Invoice | null> {
    const existing = await this.prisma.invoice.findUnique({
      where: { paymentId: payment.id },
    });
    if (existing) return existing;

    const sellerName = await this.settings.get('invoice.sellerName');

    const total = Number(payment.amount);
    const discountAmount = Number(payment.discountAmount ?? 0);
    const issuedAt = payment.paidAt ?? new Date();

    const buyer = await this.prisma.user.findUnique({
      where: { id: payment.userId },
      select: { fullName: true, email: true },
    });

    return this.prisma.invoice.create({
      data: {
        number: await this.nextNumber(issuedAt),
        paymentId: payment.id,
        userId: payment.userId,
        sellerName,
        buyerName: buyer?.fullName ?? null,
        buyerEmail: buyer?.email ?? null,
        // بلا ضريبة يتساوى المجموع الفرعي والإجمالي. يبقى الحقلان معاً لأن
        // الخصم يفصل بينهما في الفواتير التي طُبِّق عليها كوبون.
        subtotal: total,
        discountAmount,
        total,
        currency: payment.currency,
        issuedAt,
      },
    });
  }

  listMine(userId: string) {
    return this.prisma.invoice.findMany({
      where: { userId },
      orderBy: { issuedAt: 'desc' },
    });
  }

  async getForUser(
    invoiceId: string,
    userId: string,
    isAdmin: boolean,
  ): Promise<Invoice> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
    });
    if (!invoice) throw new NotFoundException('الفاتورة غير موجودة');
    if (!isAdmin && invoice.userId !== userId) {
      throw new ForbiddenException('لا تملك صلاحية عرض هذه الفاتورة');
    }
    return invoice;
  }

  listForAdmin() {
    return this.prisma.invoice.findMany({
      orderBy: { issuedAt: 'desc' },
      take: 200,
    });
  }

  /**
   * ترقيم متسلسل سنوي: ETRA-2026-000001.
   * يعتمد على عدد فواتير السنة، ويعيد المحاولة عند التزامن (رقم فريد).
   */
  private async nextNumber(issuedAt: Date): Promise<string> {
    const year = issuedAt.getUTCFullYear();
    const startOfYear = new Date(Date.UTC(year, 0, 1));
    const startOfNextYear = new Date(Date.UTC(year + 1, 0, 1));

    const count = await this.prisma.invoice.count({
      where: { issuedAt: { gte: startOfYear, lt: startOfNextYear } },
    });

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = `ETRA-${year}-${String(count + 1 + attempt).padStart(6, '0')}`;
      const taken = await this.prisma.invoice.findUnique({
        where: { number: candidate },
        select: { id: true },
      });
      if (!taken) return candidate;
    }
    // احتياط شديد الندرة: لاحقة زمنية تضمن التفرّد
    return `ETRA-${year}-${Date.now()}`;
  }
}
