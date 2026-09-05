import { FinanceLookup } from "../components/FinanceLookup/FinanceLookup";
import { useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { InputField, TextAreaField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { backendErrorMessage, backendPost } from "../lib/backendClient";
import {
  validateManualPayment,
  type ManualPaymentForm,
} from "../lib/manualPaymentForm";

const EMPTY_FORM: ManualPaymentForm = {
  studentId: "",
  courseId: "",
  amount: "",
  reference: "",
  transferredAt: "",
  note: "",
};

/**
 * تسجيل تحويل بنكي تمّ خارج البوابة.
 *
 * التحقّق هنا يطابق `recordManualPaymentSchema` على الخادم — والخادم يبقى
 * الحَكَم: رسائله تُعرض كما هي عند الرفض، وأهمّها تعارض رقم المرجع (٤٠٩)
 * الذي لا تعرفه الواجهة أصلاً لأنه يُقرَّر بفهرس في القاعدة.
 */
export function FinanceManualPaymentPage() {
  const [form, setForm] = useState<ManualPaymentForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const update = (key: keyof ManualPaymentForm) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function submit(): Promise<void> {
    setServerError(null);
    setSuccess(null);

    const result = validateManualPayment(form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const payment = await backendPost<{ settlementPending: boolean }>(
        "/payments/admin/manual",
        result.value,
      );
      setSuccess(
        payment.settlementPending
          ? `سُجّل التحويل ${result.value.reference}. جارٍ استكمال التفعيل تلقائياً؛ لا تسجّله مرة أخرى.`
          : `سُجّل التحويل ${result.value.reference} وفُتح المعسكر للطالب.`,
      );
      setForm(EMPTY_FORM);
    } catch (error) {
      setServerError(
        backendErrorMessage(error, "تعذّر تسجيل التحويل. حاول مجدداً."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Container>
      <PageHeader
        title="تسجيل تحويل بنكي"
        subtitle="قيد دفعة تمّت خارج بوابة الدفع. يفتح المعسكر للطالب ويُصدر فاتورته."
      />

      <Card>
        <p className="etra-body">
          رقم المرجع إلزامي وفريد: هو ما يُطابَق به القيد بورقة البنك، وهو ما
          يمنع تسجيل التحويل نفسه مرّتين. ولا يجوز تسجيل دفعة لحسابك أنت.
        </p>
      </Card>

      <Card>
        <div className="admin-form-grid">
          <FinanceLookup
            kind="students"
            value={form.studentId}
            onChange={update("studentId")}
            disabled={saving}
          />
          <FinanceLookup
            kind="courses"
            value={form.courseId}
            onChange={update("courseId")}
            disabled={saving}
          />
          {errors.studentId || errors.courseId ? (
            <p role="alert">اختر الطالب والمعسكر قبل التسجيل.</p>
          ) : null}
          <InputField
            label="المبلغ (ريال)"
            type="number"
            min={0.01}
            step="0.01"
            value={form.amount}
            error={errors.amount}
            onChange={(event) => update("amount")(event.target.value)}
          />
          <InputField
            label="رقم مرجع التحويل"
            value={form.reference}
            error={errors.reference}
            hint="كما يظهر في كشف البنك"
            onChange={(event) => update("reference")(event.target.value)}
          />
          <InputField
            label="تاريخ التحويل"
            type="date"
            value={form.transferredAt}
            error={errors.transferredAt}
            onChange={(event) => update("transferredAt")(event.target.value)}
          />
          <TextAreaField
            label="ملاحظة (اختيارية)"
            rows={3}
            value={form.note}
            error={errors.note}
            onChange={(event) => update("note")(event.target.value)}
          />
        </div>

        {serverError ? (
          <p className="etra-form-error" role="alert">
            {serverError}
          </p>
        ) : null}
        {success ? (
          <p className="etra-form-success" role="status">
            {success}
          </p>
        ) : null}

        <Button onClick={submit} disabled={saving}>
          {saving ? "جارٍ التسجيل…" : "تسجيل التحويل"}
        </Button>
      </Card>
    </Container>
  );
}

export default FinanceManualPaymentPage;
