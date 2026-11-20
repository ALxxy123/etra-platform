import { useState, type ReactNode } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Modal } from "../../components/Modal/Modal";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { formatBootcampDateTime } from "../../lib/bootcamps";
import { backendErrorMessage, backendPost } from "../../lib/backendClient";
import { useBackendResource } from "../../lib/useBackendResource";
import {
  amountBreakdown,
  isGiftTransaction,
  SHARE_CORRECTION_BLOCKERS,
  providerLabel,
  REFUND_REASON_LABELS,
  statusView,
  toNumber,
  whatsappLink,
  type AdminPaymentDetail,
} from "./transactionsModel";
import "./admin-transactions.css";

type Props = {
  paymentId: string;
  onClose: () => void;
  onRefund: (paymentId: string) => void;
};

const when = (iso: string | null | undefined) => formatBootcampDateTime(iso) || "—";

/**
 * تفاصيل دفعة واحدة: لماذا هي في حالتها، وكم دفع العميل ومن أين جاء الخصم،
 * وكيف يُتواصل معه، وما حاوله قبلها وبعدها.
 *
 * الغاية أن يُجيب المشرف عن «هل خُصم من العميل؟» و«هل أتواصل معه؟» من هنا،
 * بلا فتح لوحة البوابة ولا البحث عن الطالب في شاشة أخرى.
 */
export function PaymentDetailDialog({ paymentId, onClose, onRefund }: Props) {
  const detail = useBackendResource<AdminPaymentDetail | null>({
    path: `/payments/admin/${paymentId}`,
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر تحميل تفاصيل المعاملة.",
  });
  const payment = detail.data;

  return (
    <Modal
      open
      size="lg"
      title="تفاصيل المعاملة"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إغلاق
          </Button>
          {payment?.status === "PAID" ? (
            <Button variant="secondary" onClick={() => onRefund(payment.id)}>
              استرداد
            </Button>
          ) : null}
        </>
      }
    >
      {detail.status === "loading" ? (
        <p className="admin-muted" role="status">
          جارٍ التحميل…
        </p>
      ) : !payment ? (
        <div className="admin-notice admin-notice--error" role="alert">
          {detail.error ?? "تعذّر تحميل تفاصيل المعاملة."}{" "}
          <button type="button" className="txn-link-button" onClick={detail.retry}>
            أعد المحاولة
          </button>
        </div>
      ) : (
        <PaymentDetailBody payment={payment} onChanged={detail.retry} />
      )}
    </Modal>
  );
}

function PaymentDetailBody({
  payment,
  onChanged,
}: {
  payment: AdminPaymentDetail;
  onChanged: () => void;
}) {
  const view = statusView(payment);
  const amounts = amountBreakdown(payment);
  const { coupon, student } = amounts;
  const usedWallet = amounts.wallet > 0;
  const correction = payment.mentorShareCorrection ?? null;
  const whatsapp = whatsappLink(payment.user?.phone);
  const giftEmail = payment.bootcampSeatOrder?.giftRecipientEmail;
  const isGift = isGiftTransaction(payment);

  return (
    <div className="txn-detail">
      <header className="txn-detail__head">
        <div>
          <p className="txn-detail__product">
            {payment.bootcampSeatOrder?.courseTitle ?? payment.course?.title ?? "دفعة بلا منتج مرتبط"}
          </p>
          <p className="admin-muted txn-detail__sub">
            {providerLabel(payment.provider)} · بدأت {when(payment.createdAt)}
          </p>
        </div>
        <div className="txn-detail__amount">
          <SaudiRiyalAmount amount={amounts.saleTotal} fractionDigits={2} />
          <Badge tone={view.tone}>{view.label}</Badge>
          {isGift ? <Badge tone="info">إهداء</Badge> : null}
        </div>
      </header>

      <div
        className={`txn-diagnosis txn-diagnosis--${payment.diagnosis.tone}`}
        role="note"
      >
        <strong>{payment.diagnosis.title}</strong>
        <p>{payment.diagnosis.detail}</p>
      </div>

      <div className="txn-detail__grid">
        <Section title="المبلغ">
          <Row label="سعر القائمة">
            <SaudiRiyalAmount amount={amounts.listPrice} fractionDigits={2} />
          </Row>
          {coupon > 0 ? (
            <Row
              label={
                payment.coupon ? (
                  <>
                    خصم الكوبون <code className="admin-table__code">{payment.coupon.code}</code>
                  </>
                ) : (
                  "خصم الكوبون"
                )
              }
            >
              − <SaudiRiyalAmount amount={coupon} fractionDigits={2} />
            </Row>
          ) : null}
          {student > 0 ? (
            <Row label="خصم الطالب الجامعي">
              − <SaudiRiyalAmount amount={student} fractionDigits={2} />
            </Row>
          ) : null}
          {usedWallet ? (
            <>
              <Row label="قيمة البيع" strong>
                <SaudiRiyalAmount amount={amounts.saleTotal} fractionDigits={2} />
              </Row>
              <Row label="من رصيد المحفظة">
                <SaudiRiyalAmount amount={amounts.wallet} fractionDigits={2} />
              </Row>
              {amounts.external > 0 ? (
                <Row label="دُفع عبر البوابة">
                  <SaudiRiyalAmount amount={amounts.external} fractionDigits={2} />
                </Row>
              ) : null}
            </>
          ) : (
            <Row label="المطلوب من العميل" strong>
              <SaudiRiyalAmount amount={amounts.saleTotal} fractionDigits={2} />
            </Row>
          )}
          {amounts.mentorShare !== null ? (
            <>
              <Row
                label={
                  amounts.mentorSharePct !== null
                    ? `حصة المرشد (${amounts.mentorSharePct.toLocaleString("ar-SA")}٪${usedWallet && !correction ? " من المدفوع" : ""})`
                    : "حصة المرشد"
                }
              >
                <SaudiRiyalAmount amount={amounts.mentorShare} fractionDigits={2} />
              </Row>
              {amounts.platformShare !== null ? (
                <Row label="حصة المنصة">
                  {amounts.platformShare < 0 ? (
                    <span className="txn-negative">
                      − <SaudiRiyalAmount amount={-amounts.platformShare} fractionDigits={2} />
                    </span>
                  ) : (
                    <SaudiRiyalAmount amount={amounts.platformShare} fractionDigits={2} />
                  )}
                </Row>
              ) : null}
            </>
          ) : null}
          {correction ? (
            <MentorShareCorrection
              paymentId={payment.id}
              correction={correction}
              pct={amounts.mentorSharePct}
              onCorrected={onChanged}
            />
          ) : null}
        </Section>

        <Section title={isGift ? "المُهدي (الدافع)" : "العميل"}>
          <Row label="الاسم">{payment.user?.fullName ?? "—"}</Row>
          <Row label="البريد">
            {payment.user?.email ? (
              <a className="txn-ltr" href={`mailto:${payment.user.email}`}>
                {payment.user.email}
              </a>
            ) : (
              "—"
            )}
          </Row>
          <Row label="الجوال">
            {payment.user?.phone ? (
              <span className="txn-inline">
                <span className="txn-ltr">{payment.user.phone}</span>
                {whatsapp ? (
                  <a href={whatsapp} target="_blank" rel="noreferrer">
                    واتساب
                  </a>
                ) : null}
              </span>
            ) : (
              "غير مسجّل"
            )}
          </Row>
          {payment.user?.createdAt ? (
            <Row label="عضو منذ">{when(payment.user.createdAt)}</Row>
          ) : null}
        </Section>

        <Section title="العملية">
          {isGift ? (
            <Row label="بريد مستلم الإهداء">
              {giftEmail ? <span className="txn-ltr">{giftEmail}</span> : "يظهر بعد قبول الدعوة"}
            </Row>
          ) : null}
          <Row label="المعرّف">
            <CopyCode value={payment.id} />
          </Row>
          <Row label="مرجع البوابة">
            {payment.moyasarPaymentId ?? payment.offlineReference ? (
              <CopyCode value={(payment.moyasarPaymentId ?? payment.offlineReference)!} />
            ) : (
              "—"
            )}
          </Row>
          <Row label="الفاتورة">{payment.invoice?.number ?? "لم تصدر"}</Row>
          <Row label="تاريخ الدفع">{when(payment.paidAt)}</Row>
          {payment.offlineTransferredAt ? (
            <Row label="تاريخ التحويل">{when(payment.offlineTransferredAt)}</Row>
          ) : null}
          {payment.refundedAt ? <Row label="الاسترداد">{when(payment.refundedAt)}</Row> : null}
        </Section>

        <Section title="ما بعد الدفع">
          <Row label="منح الوصول">{when(payment.accessGrantedAt)}</Row>
          {payment.accessRevokedAt ? (
            <Row label="سحب الوصول">{when(payment.accessRevokedAt)}</Row>
          ) : null}
          <Row label="إيصال البريد">{when(payment.receiptSentAt)}</Row>
          <Row label="التسوية">
            {payment.settlementPending ? "تُعاد تلقائياً" : payment.status === "PAID" ? "مكتملة" : "—"}
          </Row>
        </Section>
      </div>

      {payment.attempts.length > 1 ? (
        <Section title={`محاولات العميل لهذا المنتج (${payment.attempts.length.toLocaleString("ar-SA")})`}>
          <ol className="txn-attempts">
            {payment.attempts.map((attempt) => {
              const attemptView = statusView(attempt);
              return (
                <li
                  key={attempt.id}
                  className={attempt.id === payment.id ? "txn-attempts__current" : undefined}
                  aria-current={attempt.id === payment.id ? "true" : undefined}
                >
                  <span>{when(attempt.createdAt)}</span>
                  <span className="admin-muted">{providerLabel(attempt.provider)}</span>
                  <SaudiRiyalAmount amount={toNumber(attempt.amount)} fractionDigits={2} />
                  <Badge tone={attemptView.tone}>{attemptView.label}</Badge>
                </li>
              );
            })}
          </ol>
        </Section>
      ) : null}

      {payment.refundAudits.length ? (
        <Section title="سجلّ الاسترداد">
          <ul className="txn-audit">
            {payment.refundAudits.map((audit) => (
              <li key={audit.id}>
                <strong>{REFUND_REASON_LABELS[audit.reason] ?? audit.reason}</strong>
                {audit.overridden ? <Badge tone="warning">تجاوز الضوابط</Badge> : null}
                <span className="admin-muted">
                  {audit.actor?.fullName ?? "—"} · {when(audit.createdAt)}
                </span>
                {audit.note ? <p>{audit.note}</p> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {payment.manualAudits.length ? (
        <Section title="سجلّ القيد اليدوي">
          <ul className="txn-audit">
            {payment.manualAudits.map((audit) => (
              <li key={audit.id}>
                <strong className="txn-ltr">{audit.reference}</strong>
                <span className="admin-muted">
                  {audit.actor?.fullName ?? "—"} · {when(audit.createdAt)}
                </span>
                {audit.note ? <p>{audit.note}</p> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}

/**
 * دفعة محفظة قديمة حُسبت حصة مرشدها على قيمة البيع كاملة. التصحيح يمرّ
 * بالخادم (يعيد الحساب بنفسه ويقيّد الفرق في محفظة المرشد) بعد تأكيد صريح.
 */
function MentorShareCorrection({
  paymentId,
  correction,
  pct,
  onCorrected,
}: {
  paymentId: string;
  correction: NonNullable<AdminPaymentDetail["mentorShareCorrection"]>;
  pct: number | null;
  onCorrected: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = correction.blockedReason
    ? SHARE_CORRECTION_BLOCKERS[correction.blockedReason] ?? correction.blockedReason
    : null;

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await backendPost(`/payments/admin/${paymentId}/mentor-share-correction`, {});
      onCorrected();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تصحيح الحصة."));
      setBusy(false);
    }
  };

  return (
    <div className="txn-diagnosis txn-diagnosis--warning txn-share-fix" role="note">
      <strong>حصة المرشد محسوبة على قيمة البيع لا على المدفوع</strong>
      <p>
        سُجّلت قبل تعديل القاعدة وتشمل رصيد المحفظة. الصحيح
        {pct !== null ? ` (${pct.toLocaleString("ar-SA")}٪ من المدفوع)` : ""}:{" "}
        <SaudiRiyalAmount amount={toNumber(correction.expected)} fractionDigits={2} /> — زيادة{" "}
        <SaudiRiyalAmount amount={toNumber(correction.overpaid)} fractionDigits={2} />.
      </p>
      {blocked ? (
        <p>لا يُصحَّح آلياً: {blocked}</p>
      ) : confirming ? (
        <div className="txn-share-fix__actions">
          <p>
            تُخفَّض حصة الدفعة، ويُخصم الفرق من محفظة المرشد بقيد مستقل. لا يمكن التراجع من هنا.
          </p>
          <Button variant="primary" size="sm" onClick={apply} disabled={busy}>
            {busy ? "جارٍ التصحيح…" : "تأكيد التصحيح"}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
            إلغاء
          </Button>
        </div>
      ) : (
        <div className="txn-share-fix__actions">
          <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
            صحّح الحصة
          </Button>
        </div>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="txn-section">
      <h3 className="txn-section__title">{title}</h3>
      {children}
    </section>
  );
}

function Row({
  label,
  children,
  strong = false,
}: {
  label: ReactNode;
  children: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={strong ? "txn-row txn-row--strong" : "txn-row"}>
      <span className="txn-row__label">{label}</span>
      <span className="txn-row__value">{children}</span>
    </div>
  );
}

/** المعرّفات تُنسخ لتُلصق في لوحة البوابة أو رسالة دعم — لا لتُقرأ. */
function CopyCode({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="txn-inline">
      <code className="admin-table__code txn-code" title={value}>
        {value}
      </code>
      <button
        type="button"
        className="txn-link-button"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? "نُسخ" : "نسخ"}
      </button>
    </span>
  );
}
