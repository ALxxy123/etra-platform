import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "../components/Button/Button";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../components/InputField/InputField";
import { Modal } from "../components/Modal/Modal";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { backendErrorMessage, backendGet } from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import "./adminRefundDialog.css";

/**
 * نافذة تأكيد الاسترداد.
 *
 * حلّت محلّ `window.confirm`: الاسترداد قرار يُتّخذ على قدر ما استهلكه الطالب
 * («مضى يومان وشاهد ٨٠٪» غير «مضى يومان ولم يفتحه»)، وسطرُ تأكيد واحد لا يحمل
 * ذلك. تجلب النافذة سياق القرار من الخادم عند فتحها لا قبله — استعلامٌ لكل صفّ
 * في دفتر المعاملات ثمنٌ لمعلومة لا تُقرأ في أغلب الصفوف.
 *
 * ما لا تفعله: لا تعرض خياراً لإبقاء وصول الطالب. كل استرداد ناجح يسحب الوصول،
 * والنافذة تُعلن ذلك ولا تعرض عكسه.
 */

export type RefundContext = {
  provider?: string;
  amount: number;
  paidAt: string | null;
  customer?: { fullName?: string | null; email?: string | null } | null;
  courseTitle: string | null;
  windowDays: number;
  daysSincePayment: number | null;
  outsideWindow: boolean;
  bootcampStarted: boolean;
  claimedSeats?: number;
  totalSeats?: number;
  progress: {
    progressPercent: number;
    lessonsCompleted: number;
    lessonsTotal: number;
    watchedSeconds: number;
    lastActivityAt: string | null;
    enrollmentStatus: string;
  } | null;
};

const REASONS = [
  { value: "REQUESTED_BY_CUSTOMER", label: "بطلب من العميل" },
  { value: "DUPLICATE", label: "عملية مكرّرة" },
  { value: "FRAUDULENT", label: "اشتباه احتيال" },
  { value: "OTHER", label: "سبب آخر" },
];

function formatArDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("ar-SA", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** دقائق كاملة — الثواني تفصيلٌ لا يغيّر قراراً. */
function watchedLabel(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${formatArNumber(minutes)} دقيقة`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? `${formatArNumber(hours)} ساعة`
    : `${formatArNumber(hours)} ساعة و${formatArNumber(rest)} دقيقة`;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="refund-dialog__metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function RefundDialog({
  paymentId,
  onClose,
  onConfirm,
  submitting,
  error,
  allowOverride = true,
}: {
  paymentId: string;
  allowOverride?: boolean;
  onClose: () => void;
  onConfirm: (input: {
    reason: string;
    note?: string;
    override: boolean;
    reverseReference?: string;
  }) => void;
  submitting: boolean;
  error: string | null;
}) {
  const [context, setContext] = useState<RefundContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reason, setReason] = useState("REQUESTED_BY_CUSTOMER");
  const [note, setNote] = useState("");
  const [reverseReference, setReverseReference] = useState("");
  const [override, setOverride] = useState(false);

  useEffect(() => {
    let alive = true;
    setContext(null);
    setLoadError(null);
    backendGet<RefundContext>(`/payments/admin/${paymentId}/refund-context`)
      .then((data) => {
        if (alive) setContext(data);
      })
      .catch((err) => {
        if (alive) {
          setLoadError(backendErrorMessage(err, "تعذّر تحميل سياق الاسترداد."));
        }
      });
    return () => {
      alive = false;
    };
  }, [paymentId]);

  const blocked = Boolean(
    context && (context.outsideWindow || context.bootcampStarted || context.claimedSeats),
  );
  // التجاوز بلا ملاحظة يرفضه الخادم؛ تعطيل الزرّ هنا يوفّر رحلة ذهاب وإياب
  // ليقرأ الأدمن ما تقوله الشاشة أصلاً.
  const needsNote = blocked && override && !note.trim();
  const canSubmit =
    context !== null && !submitting && !needsNote && (!blocked || override);

  return (
    <Modal
      open
      title="تأكيد الاسترداد"
      onClose={submitting ? () => undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            إلغاء
          </Button>
          <Button
            disabled={
              !canSubmit ||
              (blocked && !allowOverride) ||
              (context?.provider === "OFFLINE" && !reverseReference.trim())
            }
            onClick={() =>
              onConfirm({
                reason,
                note: note.trim() || undefined,
                override: allowOverride && blocked && override,
                reverseReference:
                  context?.provider === "OFFLINE"
                    ? reverseReference.trim()
                    : undefined,
              })
            }
          >
            {submitting ? "جارٍ التنفيذ…" : "تنفيذ الاسترداد"}
          </Button>
        </>
      }
    >
      {loadError ? (
        <p className="refund-dialog__error">{loadError}</p>
      ) : !context ? (
        <p className="refund-dialog__muted">جارٍ تحميل سياق القرار…</p>
      ) : (
        <div className="refund-dialog">
          <div className="refund-dialog__summary">
            <div>
              <span>المبلغ</span>
              <strong>
                <SaudiRiyalAmount amount={context.amount} />
              </strong>
            </div>
            <div>
              <span>العميل</span>
              <strong>
                {context.customer?.fullName ??
                  context.customer?.email ??
                  "غير معروف"}
              </strong>
            </div>
            <div>
              <span>المعسكر</span>
              <strong>{context.courseTitle ?? "—"}</strong>
            </div>
            <div>
              <span>تاريخ السداد</span>
              <strong>{formatArDate(context.paidAt)}</strong>
            </div>
          </div>

          <section className="refund-dialog__section">
            <h3>أين وصل الطالب؟</h3>
            {context.totalSeats !== undefined ? (
              <Metric
                label="المقاعد المستلمة"
                value={`${formatArNumber(context.claimedSeats ?? 0)} من ${formatArNumber(context.totalSeats)}`}
              />
            ) : context.progress ? (
              <div className="refund-dialog__metrics">
                <Metric
                  label="مضى على الشراء"
                  value={
                    context.daysSincePayment === null
                      ? "غير معروف"
                      : `${formatArNumber(context.daysSincePayment)} يوماً`
                  }
                />
                <Metric
                  label="نسبة التقدّم"
                  value={`${formatArNumber(context.progress.progressPercent)}٪`}
                />
                <Metric
                  label="الدروس المكتملة"
                  value={`${formatArNumber(context.progress.lessonsCompleted)} من ${formatArNumber(context.progress.lessonsTotal)}`}
                />
                <Metric
                  label="مدة المشاهدة"
                  value={watchedLabel(context.progress.watchedSeconds)}
                />
                <Metric
                  label="آخر نشاط"
                  value={formatArDate(context.progress.lastActivityAt)}
                />
              </div>
            ) : (
              /*
               * «لا تختلق ما لا يعرفه الباكند»: أصفارٌ هنا تُقرأ «طالب لم يشاهد
               * شيئاً» وهو ادّعاء عن عملية لا تسجيل لها أصلاً.
               */
              <p className="refund-dialog__muted">
                لا تقدّم يُقاس لهذه العملية — لا تسجيل مرتبط بها.
              </p>
            )}
          </section>

          {blocked ? (
            <div className="refund-dialog__warning" role="alert">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden />
              <div>
                <strong>هذا الاسترداد يخالف الضوابط</strong>
                <ul>
                  {context.outsideWindow ? (
                    <li>
                      {context.daysSincePayment === null
                        ? "الدفعة بلا تاريخ سداد مسجَّل، فلا تُثبت أنها داخل المهلة."
                        : `انقضت مهلة الاسترداد (${formatArNumber(context.windowDays)} أيام) — مضى ${formatArNumber(context.daysSincePayment)} يوماً.`}
                    </li>
                  ) : null}
                  {context.bootcampStarted ? (
                    <li>المعسكر انطلق فعلاً — المقعد حُجز وحُرم منه غيره.</li>
                  ) : null}
                  {context.claimedSeats ? (
                    <li>استلم المستفيدون مقاعد من الطلب. الاسترداد يسحب الوصول الممنوح من هذه المقاعد.</li>
                  ) : null}
                </ul>
                {allowOverride ? (
                  <label className="refund-dialog__override">
                    <input
                      type="checkbox"
                      checked={override}
                      onChange={(e) => setOverride(e.target.checked)}
                      disabled={submitting}
                    />
                    <span>
                      تجاوز الضوابط ونفّذ الاسترداد — يُسجَّل باسمي في دفتر
                      التدقيق
                    </span>
                  </label>
                ) : (
                  <p>تجاوز الضوابط يتطلب مراجعة الإدارة.</p>
                )}
              </div>
            </div>
          ) : null}

          {context.provider === "OFFLINE" ? (
            <>
              <p>
                هذا الإجراء يسجّل استرداداً نفّذته في البنك. أعد المبلغ أولاً ثم
                أدخل مرجع التحويل العكسي.
              </p>
              <InputField
                label="مرجع التحويل العكسي"
                value={reverseReference}
                maxLength={128}
                onChange={(event) => setReverseReference(event.target.value)}
                disabled={submitting}
              />
            </>
          ) : null}
          <SelectField
            label="سبب الاسترداد"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={submitting}
          >
            {REASONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </SelectField>

          <TextAreaField
            label={
              blocked && override ? "سبب التجاوز (إلزامي)" : "ملاحظة (اختيارية)"
            }
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={512}
            disabled={submitting}
            error={needsNote ? "التجاوز يتطلّب ملاحظة توضّح السبب." : undefined}
          />

          <p className="refund-dialog__notice">
            عند نجاح الاسترداد يُسحب وصول الطالب إلى هذا المعسكر تلقائياً
            ونهائياً، ويُلغى تسجيله وتُزال جدولته من الجلسات.
          </p>

          {error ? <p className="refund-dialog__error">{error}</p> : null}
        </div>
      )}
    </Modal>
  );
}
