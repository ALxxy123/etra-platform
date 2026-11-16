import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Invoice, Payment } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { roundSar } from '../coupons/coupon-discount';
import { SettingsService } from '../settings/settings.service';
import { minorToDecimalSar } from '../payments/wallet-funding';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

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

    const walletOrder = (payment.metadata as Record<string, unknown> | null)?.studentWalletOrderId
      ? await this.prisma.studentWalletOrder.findUnique({ where: { paymentId: payment.id } }) : null;
    if (payment.provider === 'WALLET' && !walletOrder) throw new Error('WALLET_ORDER_MISSING');
    const total = walletOrder ? Number(minorToDecimalSar(walletOrder.totalMinor)) : roundSar(Number(payment.amount));
    // الخصمان معاً: الكوبون وخصم الطالب الجامعي. عمودان في القاعدة لأن دفتر
    // استهلاك الكوبونات يقرأ `discountAmount` وحده، لكنهما في الفاتورة سطر
    // خصم واحد يراه العميل.
    const purchaseDiscount = roundSar(
      Number(payment.discountAmount ?? 0) +
        Number(payment.studentDiscountAmount ?? 0),
    );
    const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
    const waivedAmount = Number(metadata.waivedAmount ?? 0);
    // A local waiver is an additional invoice discount, never a coupon
    // redemption. Cap it at the list-price gap to avoid counting it twice.
    const waiverDiscount =
      metadata.gatewayWaived === true && total === 0 && Number.isFinite(waivedAmount)
        ? Math.min(
            Math.max(0, waivedAmount),
            Math.max(0, Number(payment.originalAmount ?? purchaseDiscount + waivedAmount) - purchaseDiscount),
          )
        : 0;
    const discountAmount = roundSar(purchaseDiscount + waiverDiscount);
    // المجموع الفرعي = سعر القائمة قبل الخصم، **مشتقّاً** من المدفوع والخصم لا
    // منسوخاً من `originalAmount`: القاعدة تفرض
    // `invoices_subtotal_minus_discount_matches_total`، والمدفوع فعلاً هو
    // الحقيقة المالية. في كل دفعة سليمة يساوي الناتج `originalAmount` بالضبط
    // (`checkout-pricing.ts` يضمن `listPrice = الخصمان + total`)؛ ودفعة قديمة
    // بلا سعر قائمة أو بسعر غير متّسق تُصدر فاتورة صحيحة بدل أن تُرفض.
    //
    // ⚠️ 2026-09-14: كان `subtotal` يُنسخ من `originalAmount` بينما قيد القاعدة
    // القديم يفرض `subtotal = total`، فرُفضت كل فاتورة عليها خصم في الإنتاج.
    const subtotal = roundSar(total + discountAmount);
    if (
      payment.originalAmount != null &&
      roundSar(Number(payment.originalAmount)) !== subtotal
    ) {
      this.logger.warn(
        `الدفعة ${payment.id}: سعر القائمة ${Number(payment.originalAmount)} لا يساوي المدفوع ${total} + الخصم ${discountAmount} — الفاتورة تُبنى على المدفوع.`,
      );
    }
    const issuedAt = payment.paidAt ?? new Date();

    const buyer = await this.prisma.user.findUnique({
      where: { id: payment.userId },
      select: { fullName: true, email: true },
    });
    const seatOrder = metadata.product === 'bootcamp_seats'
      ? await this.prisma.bootcampSeatOrder.findUnique({ where: { paymentId: payment.id }, select: { organization: true } })
      : null;

    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        return await this.prisma.invoice.create({
          data: {
            number: await this.nextNumber(issuedAt),
            paymentId: payment.id,
            userId: payment.userId,
            sellerName,
            buyerName: seatOrder?.organization ?? buyer?.fullName ?? null,
            buyerEmail: buyer?.email ?? null,
            // بلا ضريبة يتساوى المجموع الفرعي والإجمالي **حين لا خصم**. ومع خصم
            // يفصل بينهما مقداره، فتقرأ الفاتورة: سعر القائمة، ناقص الخصم،
            // يساوي المستحق.
            subtotal,
            discountAmount,
            total,
            currency: payment.currency,
            issuedAt,
          },
        });
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') throw error;
        const concurrent = await this.prisma.invoice.findUnique({
          where: { paymentId: payment.id },
        });
        if (concurrent) return concurrent;
        if (attempt === 19) throw error;
      }
    }
    throw new Error('تعذّر تخصيص رقم الفاتورة');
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
