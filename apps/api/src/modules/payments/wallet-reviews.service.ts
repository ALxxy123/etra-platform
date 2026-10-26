import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { Prisma, type StudentWalletReview } from "@prisma/client";
import { PERMISSIONS, ROLE_PERMISSIONS } from "@etra/constants";
import type { AuthUser } from "@etra/types";
import { PrismaService } from "../../database/prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PaymentsService } from "./payments.service";
import type { FinalityState } from "./wallet-finality";
import { decimalSarToMinor } from "./wallet-funding";

type Kind = "HOLD_RELEASE" | "LATE_PAYMENT_REFUND";
const REVIEW_TTL_MS = 24 * 3_600_000;
const FLAG: Record<Kind, string> = {
  HOLD_RELEASE: "studentWallet.holdReleaseEnabled",
  LATE_PAYMENT_REFUND: "studentWallet.latePaymentRefundEnabled",
};
/** How far the evidence lets us trust that no more money will arrive. Display only. */
const CERTAINTY: Record<FinalityState, "HIGH" | "MEDIUM" | "LOW" | "NONE"> = {
  COLLECTED: "HIGH", RELEASE_CANDIDATE: "MEDIUM", QUIET: "LOW", IN_FLIGHT: "LOW", OPEN: "LOW", REFUNDED: "NONE", UNKNOWN: "NONE",
};
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue;
const has = (user: Pick<AuthUser, "role">, permission: string) => (ROLE_PERMISSIONS[user.role] as readonly string[] | undefined)?.includes(permission) ?? false;

/**
 * Two-person decisions on money the system never moves by itself.
 *
 * HOLD_RELEASE — return a mixed order's reserved wallet share. Allowed only when fresh
 * provider evidence says RELEASE_CANDIDATE both at request and at approval. Elapsed time,
 * a missing webhook or a deactivated link are never enough; UNKNOWN stays under review.
 *
 * LATE_PAYMENT_REFUND — an external payment that succeeded after its hold was released is
 * refunded to its source, once, after provider re-verification. No wallet debit, no access.
 *
 * Both tools are off unless their `studentWallet.*Enabled` policy flag is approved.
 */
@Injectable()
export class WalletReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async requireFlag(kind: Kind) {
    const row = await this.prisma.setting.findUnique({ where: { key: FLAG[kind] } });
    if (row?.value !== true) throw new ForbiddenException(`${kind}_TOOL_DISABLED`);
  }

  private audit(actorId: string | null, userId: string, action: string, reason: string, data: Record<string, unknown>) {
    return this.prisma.studentWalletAudit.create({ data: { actorId, userId, action, reason: reason.slice(0, 500), data: json(data) } });
  }

  private async openReview(kind: Kind, input: { targetId: string; paymentId: string; userId: string; amountMinor: bigint; actorId: string; reason: string; evidence: unknown }) {
    try {
      const review = await this.prisma.studentWalletReview.create({ data: {
        kind, targetId: input.targetId, paymentId: input.paymentId, userId: input.userId, amountMinor: input.amountMinor,
        requestedById: input.actorId, reason: input.reason, evidence: json(input.evidence), expiresAt: new Date(Date.now() + REVIEW_TTL_MS),
      } });
      await this.audit(input.actorId, input.userId, `${kind}_REQUESTED`, input.reason, { reviewId: review.id, targetId: input.targetId });
      await this.notifications.notifyAdmins({ type: "PAYMENT", title: "طلب مراجعة مالية بانتظار موافقة ثانية",
        message: kind === "HOLD_RELEASE" ? "طلب تحرير حجز محفظة ينتظر موافقة موظف آخر." : "طلب استرداد دفعة متأخرة ينتظر موافقة موظف آخر.",
        dedupeKey: `wallet-review:${review.id}:requested`, data: { reviewId: review.id } }).catch(() => undefined);
      return this.dto(review);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("REVIEW_ALREADY_OPEN_OR_DONE");
      throw error;
    }
  }

  private dto(review: StudentWalletReview) { return { ...review, amountMinor: review.amountMinor.toString() }; }

  // ───────────────────────────── holds ─────────────────────────────

  async listHolds() {
    const holds = await this.prisma.studentWalletHold.findMany({ where: { status: "RESERVED" }, orderBy: { createdAt: "asc" }, take: 100 });
    const orders = await this.prisma.studentWalletOrder.findMany({ where: { holdId: { in: holds.map(hold => hold.id) } } });
    const payments = await this.prisma.payment.findMany({ where: { id: { in: orders.flatMap(order => order.paymentId ? [order.paymentId] : []) } },
      select: { id: true, status: true, provider: true, amount: true, linkDeactivatedAt: true, checkoutClosedAt: true, metadata: true, createdAt: true } });
    const users = await this.prisma.user.findMany({ where: { id: { in: orders.map(order => order.userId) } }, select: { id: true, fullName: true, email: true } });
    const reviews = await this.prisma.studentWalletReview.findMany({ where: { targetId: { in: holds.map(hold => hold.id) } }, orderBy: { createdAt: "desc" } });
    return { items: holds.map(hold => {
      const order = orders.find(row => row.holdId === hold.id);
      const payment = payments.find(row => row.id === order?.paymentId);
      const metadata = (payment?.metadata ?? {}) as Record<string, unknown>;
      const finality = (metadata.walletFinality ?? null) as { state?: FinalityState; reason?: string; checkedAt?: string } | null;
      return {
        holdId: hold.id, amountMinor: hold.amountMinor.toString(), createdAt: hold.createdAt, nextReviewAt: hold.nextReviewAt,
        student: users.find(user => user.id === order?.userId) ?? null,
        order: order ? { id: order.id, status: order.status, totalMinor: order.totalMinor.toString(), walletMinor: order.walletMinor.toString(),
          externalMinor: order.externalMinor.toString(), title: (order.snapshot as { title?: string } | null)?.title ?? null } : null,
        payment: payment ? { id: payment.id, status: payment.status, provider: payment.provider, amount: payment.amount.toString(),
          linkDeactivatedAt: payment.linkDeactivatedAt, checkoutClosedAt: payment.checkoutClosedAt,
          flags: ["refundedBeforeSettlementAt", "walletSettlementReviewAt", "gatewayPartialRefundAt"].filter(key => metadata[key]) } : null,
        heldBecause: order?.status === "REFUND_REVIEW" ? "REFUND_BEFORE_SETTLEMENT" : "AWAITING_EXTERNAL_PAYMENT",
        finality, certainty: finality?.state ? CERTAINTY[finality.state] : "NONE",
        reviews: reviews.filter(review => review.targetId === hold.id).map(review => this.dto(review)),
      };
    }) };
  }

  async refreshHold(holdId: string) {
    const order = await this.prisma.studentWalletOrder.findUnique({ where: { holdId } });
    const payment = order?.paymentId ? await this.prisma.payment.findUnique({ where: { id: order.paymentId } }) : null;
    if (!order || !payment) throw new NotFoundException("HOLD_NOT_FOUND");
    const evidence = await this.payments.walletFinalityEvidence(payment, order.externalMinor);
    return json({ ...evidence, certainty: CERTAINTY[evidence.assessment.state] });
  }

  async requestHoldRelease(actor: AuthUser, holdId: string, reason: string) {
    await this.requireFlag("HOLD_RELEASE");
    const hold = await this.prisma.studentWalletHold.findUnique({ where: { id: holdId } });
    const order = await this.prisma.studentWalletOrder.findUnique({ where: { holdId } });
    const payment = order?.paymentId ? await this.prisma.payment.findUnique({ where: { id: order.paymentId } }) : null;
    if (!hold || !order || !payment) throw new NotFoundException("HOLD_NOT_FOUND");
    if (hold.status !== "RESERVED") throw new ConflictException("HOLD_NOT_RESERVED");
    if (order.userId === actor.id) throw new ForbiddenException("SELF_REVIEW_FORBIDDEN");
    const evidence = await this.payments.walletFinalityEvidence(payment, order.externalMinor);
    if (evidence.assessment.state !== "RELEASE_CANDIDATE") throw new ConflictException(`FINALITY_${evidence.assessment.state}`);
    return this.openReview("HOLD_RELEASE", { targetId: holdId, paymentId: payment.id, userId: order.userId, amountMinor: hold.amountMinor, actorId: actor.id, reason, evidence });
  }

  // ───────────────────────────── late payments ─────────────────────────────

  async listLatePayments() {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM payments WHERE metadata ? 'walletSettlementReviewAt' ORDER BY "updatedAt" DESC LIMIT 100`;
    const payments = await this.prisma.payment.findMany({ where: { id: { in: rows.map(row => row.id) } },
      include: { user: { select: { id: true, fullName: true, email: true } } } });
    const reviews = await this.prisma.studentWalletReview.findMany({ where: { kind: "LATE_PAYMENT_REFUND", targetId: { in: rows.map(row => row.id) } }, orderBy: { createdAt: "desc" } });
    return { items: payments.map(payment => {
      const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
      return { paymentId: payment.id, status: payment.status, amount: payment.amount.toString(), student: payment.user,
        flaggedAt: metadata.walletSettlementReviewAt, holdReleasedAt: metadata.walletHoldReleasedAt ?? null, lateRefund: metadata.lateRefund ?? null,
        reviews: reviews.filter(review => review.targetId === payment.id).map(review => this.dto(review)) };
    }) };
  }

  async requestLatePaymentRefund(actor: AuthUser, paymentId: string, reason: string) {
    await this.requireFlag("LATE_PAYMENT_REFUND");
    const { payment, state, error } = await this.payments.latePaymentEvidence(paymentId);
    const metadata = (payment.metadata ?? {}) as Record<string, unknown>;
    if (!metadata.walletSettlementReviewAt || payment.status === "PAID" || payment.status === "REFUNDED") throw new ConflictException("NOT_A_LATE_PAYMENT_CASE");
    if (payment.userId === actor.id) throw new ForbiddenException("SELF_REVIEW_FORBIDDEN");
    if (!state) throw new ConflictException(`PROVIDER_EVIDENCE_UNAVAILABLE${error ? `: ${error}` : ""}`);
    const amountMinor = decimalSarToMinor(payment.amount.toString());
    if (state.amountMinor !== amountMinor) throw new ConflictException("PROVIDER_AMOUNT_MISMATCH");
    return this.openReview("LATE_PAYMENT_REFUND", { targetId: payment.id, paymentId: payment.id, userId: payment.userId, amountMinor, actorId: actor.id, reason, evidence: state });
  }

  // ───────────────────────────── decisions ─────────────────────────────

  /**
   * A financial operation may have committed just before its process stopped. Recover
   * only evidence tied to this exact decision; never infer completion from an amount,
   * elapsed time, or another operator's review.
   */
  private async completedEffect(review: StudentWalletReview): Promise<Record<string, unknown> | null> {
    if (review.kind === "HOLD_RELEASE") {
      const hold = await this.prisma.studentWalletHold.findUnique({ where: { id: review.targetId } });
      if (hold?.status !== "RELEASED") return null;
      const order = await this.prisma.studentWalletOrder.findUnique({ where: { holdId: review.targetId } });
      // The order can legitimately advance to a late-payment review/refund before
      // this bookkeeping resumes. The final hold and exact journal prove release.
      if (!order?.paymentId) return null;
      const payment = await this.prisma.payment.findUnique({ where: { id: order.paymentId } });
      const metadata = (payment?.metadata ?? {}) as Record<string, unknown>;
      if (metadata.walletHoldReleaseReviewId !== review.id) return null;
      const journal = await this.prisma.studentWalletJournal.findUnique({ where: { businessKey: `review:${review.id}:release` } });
      return journal ? { journalId: journal.id, paymentId: order.paymentId } : null;
    }
    const payment = await this.prisma.payment.findUnique({ where: { id: review.targetId } });
    const refund = (payment?.metadata as { lateRefund?: { state?: string; reviewId?: string; alreadyRefunded?: boolean } } | null)?.lateRefund;
    return payment?.status === "REFUNDED" && refund?.state === "CONFIRMED" && refund.reviewId === review.id
      ? { alreadyRefunded: refund.alreadyRefunded === true } : null;
  }

  private async finalize(review: StudentWalletReview, result: Record<string, unknown>, resumedById: string) {
    return this.prisma.$transaction(async tx => {
      const updated = await tx.studentWalletReview.updateMany({ where: {
        id: review.id, status: { in: ["EXECUTING", "REVIEW"] }, decidedById: review.decidedById,
      }, data: { status: "APPROVED", result: json(result) } });
      if (!updated.count) throw new ConflictException("REVIEW_ALREADY_DECIDED");
      await tx.studentWalletAudit.create({ data: {
        actorId: review.decidedById, userId: review.userId, action: `${review.kind}_APPROVED`,
        reason: (review.decisionNote || review.reason).slice(0, 500),
        data: json({ reviewId: review.id, result, ...(resumedById !== review.decidedById ? { resumedById } : {}) }),
      } });
      return this.dto(await tx.studentWalletReview.findUniqueOrThrow({ where: { id: review.id } }));
    });
  }

  async approve(actor: AuthUser, reviewId: string, note: string) {
    let review = await this.prisma.studentWalletReview.findUnique({ where: { id: reviewId } });
    if (!review) throw new NotFoundException("REVIEW_NOT_FOUND");
    const kind = review.kind as Kind;
    if (review.requestedById === actor.id || review.userId === actor.id) throw new ForbiddenException("INDEPENDENT_APPROVAL_REQUIRED");
    if (kind === "LATE_PAYMENT_REFUND" && !has(actor, PERMISSIONS.FINANCE_REFUND)) throw new ForbiddenException("FINANCE_REFUND_REQUIRED");
    if (!["PENDING", "EXECUTING", "REVIEW"].includes(review.status)) throw new ConflictException(`REVIEW_${review.status}`);
    // Bookkeeping for an already-applied obligation must remain recoverable even if
    // the tool was disabled afterwards. It does not authorize a new money movement.
    if (review.status !== "PENDING") {
      if (!review.decidedById) throw new ConflictException("REVIEW_DECISION_MISSING");
      const completed = await this.completedEffect(review);
      if (completed) return this.finalize(review, completed, actor.id);
    }
    await this.requireFlag(kind);
    if (review.status === "PENDING" && review.expiresAt < new Date()) {
      await this.prisma.studentWalletReview.updateMany({ where: { id: reviewId, status: "PENDING" }, data: { status: "EXPIRED" } });
      throw new ConflictException("REVIEW_EXPIRED");
    }
    if (kind === "HOLD_RELEASE") {
      // Evidence is re-read at approval: what was a candidate yesterday may have moved since.
      const order = await this.prisma.studentWalletOrder.findUnique({ where: { holdId: review.targetId } });
      const payment = order?.paymentId ? await this.prisma.payment.findUnique({ where: { id: order.paymentId } }) : null;
      if (!order || !payment) throw new NotFoundException("HOLD_NOT_FOUND");
      const evidence = await this.payments.walletFinalityEvidence(payment, order.externalMinor);
      if (evidence.assessment.state !== "RELEASE_CANDIDATE") throw new ConflictException(`FINALITY_${evidence.assessment.state}`);
    }
    if (review.status === "PENDING") {
      // Claim the decision: exactly one approver wins a race. Recovery keeps this
      // decision identity and note, rather than silently substituting the resumer.
      const decidedAt = new Date();
      const claimed = await this.prisma.studentWalletReview.updateMany({ where: { id: reviewId, status: "PENDING" },
        data: { status: "EXECUTING", decidedById: actor.id, decidedAt, decisionNote: note } });
      if (!claimed.count) throw new ConflictException("REVIEW_ALREADY_DECIDED");
      review = { ...review, status: "EXECUTING", decidedById: actor.id, decidedAt, decisionNote: note };
    } else if (review.status === "REVIEW") {
      const claimed = await this.prisma.studentWalletReview.updateMany({ where: { id: reviewId, status: "REVIEW" }, data: { status: "EXECUTING" } });
      if (!claimed.count) throw new ConflictException("REVIEW_ALREADY_DECIDED");
      review = { ...review, status: "EXECUTING" };
    }
    let result: Record<string, unknown>;
    try {
      result = kind === "HOLD_RELEASE"
        ? await this.payments.executeWalletHoldRelease(review.targetId, review.id)
        : await this.payments.executeLatePaymentRefund(review.targetId, review.id, review.decisionNote || review.reason);
    } catch (error) {
      // A commit acknowledgement can also be lost. Check its durable identity before
      // classifying a failure; if that read fails, leave EXECUTING for reconciliation.
      const completed = await this.completedEffect(review);
      if (completed) return this.finalize(review, completed, actor.id);
      const code = error instanceof Error ? error.message : "FAILED";
      // A contending execution may still be running on another instance. Never
      // clear its approval or reset it to PENDING when its payment lock is busy.
      if (error instanceof ServiceUnavailableException) throw error;
      const uncertain = code === "REFUND_OUTCOME_UNKNOWN" || code === "REFUND_OUTCOME_PENDING" || !(error instanceof ConflictException);
      const status = uncertain ? "REVIEW" : "REJECTED";
      await this.prisma.$transaction(async tx => {
        const updated = await tx.studentWalletReview.updateMany({ where: { id: reviewId, status: "EXECUTING" }, data: { status, result: json({ error: code }) } });
        if (updated.count) await tx.studentWalletAudit.create({ data: { actorId: review!.decidedById,
          userId: review!.userId, action: `${kind}_${status}`, reason: code.slice(0, 500), data: json({ reviewId }) } });
      });
      throw error;
    }
    // Deliberately outside the execution catch: a final audit/storage failure must
    // never downgrade an operation whose money movement has already committed.
    return this.finalize(review, result, actor.id);
  }

  async reject(actor: AuthUser, reviewId: string, note: string) {
    const review = await this.prisma.studentWalletReview.findUnique({ where: { id: reviewId } });
    if (!review) throw new NotFoundException("REVIEW_NOT_FOUND");
    // The requester may withdraw their own request; anyone else needs the approval permission (checked by the controller).
    const rejected = await this.prisma.studentWalletReview.updateMany({ where: { id: reviewId, status: "PENDING" },
      data: { status: "REJECTED", decisionNote: note, decidedAt: new Date(), ...(review.requestedById === actor.id || review.userId === actor.id ? {} : { decidedById: actor.id }) } });
    if (!rejected.count) throw new ConflictException("REVIEW_ALREADY_DECIDED");
    await this.audit(actor.id, review.userId, `${review.kind}_REJECTED`, note, { reviewId });
    return { status: "REJECTED" };
  }
}
