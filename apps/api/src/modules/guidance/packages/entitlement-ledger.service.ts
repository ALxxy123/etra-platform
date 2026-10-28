import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { GuidanceLedgerEntryType, Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';

type Tx = Prisma.TransactionClient;

interface BalanceRow {
  id: string;
  granted: number;
  reserved: number;
  consumed: number;
}

export interface LedgerResult {
  entryId: string;
  /** العملية سبقت بنفس مفتاح منع التكرار — لا أثر جديد. */
  replayed: boolean;
}

/**
 * دفتر الاستحقاقات — §2.1 من الخطة.
 *
 * ## الترتيب داخل كل معاملة (لا يُغيَّر)
 *
 * ١. **قفل صفّ الرصيد** (`SELECT … FOR UPDATE`). كل عمليات المفتاح الواحد في
 *    الاشتراك الواحد تصطفّ هنا.
 * ٢. **فحص مفتاح منع التكرار بعد القفل** لا قبله: في READ COMMITTED تقرأ
 *    العبارة التالية للقفل ما التزمته المعاملة السابقة، فطلبان بنفس المفتاح
 *    لا يمرّان كلاهما. (فحصٌ قبل القفل يرى «لا شيء» في الاثنين.)
 * ٣. فحص الكفاية، ثم قيد الدفتر، ثم تحديث الأعمدة — في المعاملة نفسها.
 *
 * CHECK على الصفّ (`guidance_balances_within_granted`) شبكة أمان أخيرة، لا الآلية.
 */
@Injectable()
export class GuidanceEntitlementLedger {
  constructor(private readonly prisma: PrismaService) {}

  /** منح رصيد (داخل معاملة المتّصل — تسوية الدفع). */
  async grantInTx(
    tx: Tx,
    input: { enrollmentId: string; key: string; quantity: number; idempotencyKey: string; reason: string; actorId?: string },
  ): Promise<LedgerResult> {
    await tx.$executeRaw`
      INSERT INTO guidance_entitlement_balances (id, "enrollmentId", key, "updatedAt")
      VALUES (gen_random_uuid(), ${input.enrollmentId}::uuid, ${input.key}, now())
      ON CONFLICT ("enrollmentId", key) DO NOTHING`;
    const balance = await this.lock(tx, input.enrollmentId, input.key);
    const prior = await this.replay(tx, input.idempotencyKey, 'GRANT', balance.id);
    if (prior) return prior;
    const entry = await this.append(tx, balance.id, input, 'GRANT', input.quantity);
    await tx.guidanceEntitlementBalance.update({
      where: { id: balance.id },
      data: { granted: { increment: input.quantity } },
    });
    return { entryId: entry, replayed: false };
  }

  /** سحب المتاح غير المحجوز وغير المستهلك (الاسترداد). لا شيء متاح ⇒ لا قيد. */
  async revokeAvailableInTx(
    tx: Tx,
    input: { enrollmentId: string; key: string; idempotencyKey: string; reason: string; actorId?: string },
  ): Promise<LedgerResult | null> {
    const rows = await tx.$queryRaw<BalanceRow[]>`
      SELECT id, granted, reserved, consumed FROM guidance_entitlement_balances
      WHERE "enrollmentId" = ${input.enrollmentId}::uuid AND key = ${input.key} FOR UPDATE`;
    const balance = rows[0];
    if (!balance) return null;
    const prior = await this.replay(tx, input.idempotencyKey, 'REVOKE', balance.id);
    if (prior) return prior;
    const available = balance.granted - balance.reserved - balance.consumed;
    if (available <= 0) return null;
    const entry = await this.append(tx, balance.id, input, 'REVOKE', available);
    await tx.guidanceEntitlementBalance.update({
      where: { id: balance.id },
      data: { granted: { decrement: available } },
    });
    return { entryId: entry, replayed: false };
  }

  /**
   * حجز رصيد لعملية لم تكتمل بعد (جلسة محجوزة، تشغيل لاب). يعيد معرّف قيد
   * الحجز الذي يُستهلك أو يُحرَّر لاحقاً — مرة واحدة فقط.
   */
  async reserve(input: {
    enrollmentId: string;
    key: string;
    quantity: number;
    idempotencyKey: string;
    reason: string;
    actorId?: string;
  }): Promise<LedgerResult> {
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
      throw new Error('كمية الحجز عدد صحيح موجب');
    }
    return this.retryOnDuplicate(input.idempotencyKey, 'RESERVE', () =>
      this.prisma.$transaction((tx) => this.reserveInTx(tx, input)),
    );
  }

  /**
   * الحجز داخل معاملة المتّصل — حين يجب أن يقع مع كتابة أخرى أو لا يقع (حجز
   * جلسة: الموعد والرصيد معاً). على المتّصل ترتيب أقفاله قبل قفل الرصيد.
   */
  async reserveInTx(
    tx: Tx,
    input: { enrollmentId: string; key: string; quantity: number; idempotencyKey: string; reason: string; actorId?: string },
  ): Promise<LedgerResult> {
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
      throw new Error('كمية الحجز عدد صحيح موجب');
    }
    const balance = await this.lockOrMissing(tx, input.enrollmentId, input.key);
    const prior = await this.replay(tx, input.idempotencyKey, 'RESERVE', balance.id);
    if (prior) return prior;
    const available = balance.granted - balance.reserved - balance.consumed;
    if (available < input.quantity) {
      throw new ConflictException('لا رصيد كافٍ في باقتك لهذه العملية');
    }
    const entry = await this.append(tx, balance.id, input, 'RESERVE', input.quantity);
    await tx.guidanceEntitlementBalance.update({
      where: { id: balance.id },
      data: { reserved: { increment: input.quantity } },
    });
    return { entryId: entry, replayed: false };
  }

  /** الحجز تمّ (جلسة اكتملت، أو غياب يُحتسب). */
  consume(input: { reservationId: string; idempotencyKey: string; reason: string; actorId?: string }) {
    return this.settle('CONSUME', input);
  }

  /** الحجز أُلغي (إلغاء في وقته، غياب المرشد) — يعود الرصيد. */
  release(input: { reservationId: string; idempotencyKey: string; reason: string; actorId?: string }) {
    return this.settle('RELEASE', input);
  }

  private settle(
    type: 'CONSUME' | 'RELEASE',
    input: { reservationId: string; idempotencyKey: string; reason: string; actorId?: string },
  ): Promise<LedgerResult> {
    return this.retryOnDuplicate(input.idempotencyKey, type, () =>
      this.prisma.$transaction((tx) => this.settleInTx(tx, type, input)),
    );
  }

  /** استهلاك الحجز أو تحريره داخل معاملة المتّصل (نتيجة الجلسة مع قيدها). */
  async settleInTx(
    tx: Tx,
    type: 'CONSUME' | 'RELEASE',
    input: { reservationId: string; idempotencyKey: string; reason: string; actorId?: string },
  ): Promise<LedgerResult> {
    const reservation = await tx.guidanceCreditLedger.findUnique({
      where: { id: input.reservationId },
      select: { id: true, type: true, enrollmentId: true, key: true, quantity: true },
    });
    if (!reservation || reservation.type !== 'RESERVE') {
      throw new NotFoundException('الحجز غير موجود');
    }
    const balance = await this.lock(tx, reservation.enrollmentId, reservation.key);
    const prior = await this.replay(tx, input.idempotencyKey, type, balance.id);
    if (prior) return prior;
    const closed = await tx.guidanceCreditLedger.findFirst({
      where: { reservationId: reservation.id, type: { in: ['CONSUME', 'RELEASE'] } },
      select: { type: true },
    });
    if (closed) throw new ConflictException('أُغلق هذا الحجز مسبقاً');

    const entry = await this.append(
      tx,
      balance.id,
      { enrollmentId: reservation.enrollmentId, key: reservation.key, ...input },
      type,
      reservation.quantity,
      reservation.id,
    );
    await tx.guidanceEntitlementBalance.update({
      where: { id: balance.id },
      data:
        type === 'CONSUME'
          ? { reserved: { decrement: reservation.quantity }, consumed: { increment: reservation.quantity } }
          : { reserved: { decrement: reservation.quantity } },
    });
    return { entryId: entry, replayed: false };
  }

  balances(enrollmentId: string) {
    return this.prisma.guidanceEntitlementBalance.findMany({
      where: { enrollmentId },
      select: { key: true, granted: true, reserved: true, consumed: true },
      orderBy: { key: 'asc' },
    });
  }

  private async lock(tx: Tx, enrollmentId: string, key: string): Promise<BalanceRow> {
    const rows = await tx.$queryRaw<BalanceRow[]>`
      SELECT id, granted, reserved, consumed FROM guidance_entitlement_balances
      WHERE "enrollmentId" = ${enrollmentId}::uuid AND key = ${key} FOR UPDATE`;
    const row = rows[0];
    if (!row) throw new Error(`لا صفّ رصيد ${key} للاشتراك ${enrollmentId}`);
    return row;
  }

  private async lockOrMissing(tx: Tx, enrollmentId: string, key: string): Promise<BalanceRow> {
    const rows = await tx.$queryRaw<BalanceRow[]>`
      SELECT id, granted, reserved, consumed FROM guidance_entitlement_balances
      WHERE "enrollmentId" = ${enrollmentId}::uuid AND key = ${key} FOR UPDATE`;
    const row = rows[0];
    if (!row) throw new ConflictException('باقتك لا تشمل هذه الخدمة');
    return row;
  }

  /**
   * قيدٌ سابق بالمفتاح نفسه: نفس العملية على نفس الرصيد ⇒ إعادة نتيجتها.
   * مفتاح أُعيد استعماله لعملية أخرى ⇒ خطأ لا «نجاح» يخفي عيباً في المتّصل.
   */
  private async replay(
    tx: Tx,
    idempotencyKey: string,
    type: GuidanceLedgerEntryType,
    balanceId: string,
  ): Promise<LedgerResult | null> {
    const prior = await tx.guidanceCreditLedger.findUnique({
      where: { idempotencyKey },
      select: { id: true, type: true, balanceId: true },
    });
    if (!prior) return null;
    if (prior.type !== type || prior.balanceId !== balanceId) {
      throw new ConflictException('مفتاح منع التكرار مستعمل لعملية أخرى');
    }
    return { entryId: prior.id, replayed: true };
  }

  private async append(
    tx: Tx,
    balanceId: string,
    input: { enrollmentId: string; key: string; idempotencyKey: string; reason: string; actorId?: string },
    type: GuidanceLedgerEntryType,
    quantity: number,
    reservationId?: string,
  ): Promise<string> {
    const entry = await tx.guidanceCreditLedger.create({
      data: {
        enrollmentId: input.enrollmentId,
        balanceId,
        key: input.key,
        type,
        quantity,
        idempotencyKey: input.idempotencyKey,
        reservationId: reservationId ?? null,
        reason: input.reason,
        actorId: input.actorId ?? null,
      },
      select: { id: true },
    });
    return entry.id;
  }

  /**
   * التصادم الوحيد الممكن بعد القفل: فهرس فريد (مفتاح منع التكرار على رصيد
   * آخر، أو إغلاق الحجز نفسه). المعاملة تراجعت كلها؛ نقرأ ما التزمه الآخر.
   */
  private async retryOnDuplicate(
    idempotencyKey: string,
    type: GuidanceLedgerEntryType,
    run: () => Promise<LedgerResult>,
  ): Promise<LedgerResult> {
    try {
      return await run();
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const prior = await this.prisma.guidanceCreditLedger.findUnique({
        where: { idempotencyKey },
        select: { id: true, type: true },
      });
      if (prior?.type === type) return { entryId: prior.id, replayed: true };
      throw new ConflictException('تعارضت العملية مع عملية متزامنة — أعد المحاولة');
    }
  }
}
