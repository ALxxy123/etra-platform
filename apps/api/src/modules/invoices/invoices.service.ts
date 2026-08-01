import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Invoice, Payment } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { buildZatcaQr, splitVatInclusive } from './zatca-qr';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * يصدر فاتورة ضريبية مبسّطة لدفعة مدفوعة. idempotent: الدفعة الواحدة
   * لها فاتورة واحدة لا تتغيّر أرقامها بعد الإصدار.
   */
  async issueForPayment(payment: Payment): Promise<Invoice | null> {
    const existing = await this.prisma.invoice.findUnique({
      where: { paymentId: payment.id },
    });
    if (existing) return existing;

    const [sellerName, vatNumber, vatRate] = await Promise.all([
      this.settings.get('zatca.sellerName'),
      this.settings.get('zatca.vatNumber'),
      this.settings.get('zatca.vatRate'),
    ]);

    // المبلغ المدفوع فعلاً هو أساس الضريبة — الخصم يُعرض للتوثيق فقط
    const total = Number(payment.amount);
    const discountAmount = Number(payment.discountAmount ?? 0);
    const { subtotal, vatAmount } = splitVatInclusive(total, vatRate);
    const issuedAt = payment.paidAt ?? new Date();

    // بلا رقم ضريبي لا يجوز إصدار QR نظامي — نُصدر الفاتورة بلا رمز ونُنبّه،
    // فالسجل المالي يجب أن يوجد على أي حال.
    let qrBase64: string | null = null;
    if (vatNumber) {
      qrBase64 = buildZatcaQr({
        sellerName,
        vatNumber,
        timestamp: issuedAt,
        totalWithVat: total,
        vatAmount,
      });
    } else {
      this.logger.warn(
        `ZATCA_VAT_NUMBER غير مضبوط — صدرت الفاتورة بلا رمز QR نظامي (الدفعة ${payment.id})`,
      );
    }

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
        sellerVatNumber: vatNumber || null,
        buyerName: buyer?.fullName ?? null,
        buyerEmail: buyer?.email ?? null,
        subtotal,
        vatRate,
        vatAmount,
        discountAmount,
        total,
        currency: payment.currency,
        issuedAt,
        qrBase64,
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
