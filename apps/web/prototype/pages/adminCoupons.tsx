import { useState, type ReactNode } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { InputField, SelectField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../components/Table/Table";
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
} from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog';

type AdminCoupon = {
  id: string;
  code: string;
  description?: string | null;
  type: "PERCENTAGE" | "FIXED";
  value: number | string;
  maxDiscount?: number | string | null;
  minAmount?: number | string | null;
  scope: string;
  maxRedemptions?: number | null;
  maxPerUser: number;
  redemptionCount: number;
  startsAt?: string | null;
  expiresAt?: string | null;
  isActive: boolean;
};

type CouponPage = { items: AdminCoupon[]; total: number };

const EMPTY_PAGE: CouponPage = { items: [], total: 0 };

const SCOPE_LABELS: Record<string, string> = {
  ALL: "كل المشتريات",
  COURSES: "المعسكرات فقط",
  SUBSCRIPTIONS: "اشتراكات قديمة (للسجلات السابقة)",
  SPECIFIC_COURSES: "معسكرات محدّدة",
};

const EMPTY_FORM = {
  code: "",
  description: "",
  type: "PERCENTAGE" as "PERCENTAGE" | "FIXED",
  value: "",
  maxDiscount: "",
  minAmount: "",
  scope: "ALL",
  maxRedemptions: "",
  maxPerUser: "1",
  expiresAt: "",
};

type DraftPreviewRow = {
  amount: number;
  discount: number;
  final: number;
  rejection: string | null;
};

/** نفس رسائل رفض الخادم — كي يقرأ الأدمن نفس ما سيراه المشتري. */
const REJECTION_LABELS: Record<string, string> = {
  INACTIVE: "الكوبون غير مفعّل",
  NOT_STARTED: "لم يبدأ سريانه بعد",
  EXPIRED: "انتهت صلاحيته",
  EXHAUSTED: "استُنفدت حصته",
  USER_LIMIT: "المستخدم بلغ حدّه",
  SCOPE_MISMATCH: "لا ينطبق على هذا الشراء",
  BELOW_MIN_AMOUNT: "المبلغ أقل من الحد الأدنى",
};

/** الحقول الرقمية اختيارية في الـAPI — الفارغ يُحذف لا يُرسل صفراً. */
function optionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

function formatDiscount(coupon: AdminCoupon): ReactNode {
  const value = Number(coupon.value);
  if (coupon.type === "PERCENTAGE") {
    return (
      <span>
        {formatArNumber(value)}٪
        {coupon.maxDiscount ? (
          <>
            {" "}
            (بحد أقصى <SaudiRiyalAmount amount={Number(coupon.maxDiscount)} />)
          </>
        ) : null}
      </span>
    );
  }
  return <SaudiRiyalAmount amount={value} />;
}

function formatUsage(coupon: AdminCoupon): string {
  const used = formatArNumber(coupon.redemptionCount);
  return coupon.maxRedemptions
    ? `${used} / ${formatArNumber(coupon.maxRedemptions)}`
    : used;
}

function formatExpiry(coupon: AdminCoupon): string {
  if (!coupon.expiresAt) return "بلا انتهاء";
  return new Date(coupon.expiresAt).toLocaleDateString("ar-SA");
}

export function AdminCoupons() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  // معاينة المسودة قبل الحفظ: مبالغ عيّنة يفحص عليها الأدمن أثر ما يكتبه.
  const [previewAmounts, setPreviewAmounts] = useState("330");
  const [previewRows, setPreviewRows] = useState<DraftPreviewRow[] | null>(
    null,
  );
  const [previewBusy, setPreviewBusy] = useState(false);
  const couponsResource = useBackendResource<CouponPage>({
    path: "/coupons/admin?pageSize=100",
    initial: EMPTY_PAGE,
    isEmpty: (page) => page.items.length === 0,
    errorMessage: "تعذّر تحميل الكوبونات.",
  });
  const coupons = couponsResource.data;
  const reload = couponsResource.retry;

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await action();
      reload();
    } catch (err) {
      setError(
        backendErrorMessage(
          err,
          "تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة.",
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  function toggleActive(coupon: AdminCoupon) {
    void run(coupon.id, () =>
      backendPatch(`/coupons/admin/${coupon.id}`, {
        isActive: !coupon.isActive,
      }),
    );
  }

  async function removeCoupon(coupon: AdminCoupon) {
    const used = coupon.redemptionCount > 0;
    const question = used
      ? `الكوبون «${coupon.code}» استُخدم ${coupon.redemptionCount} مرة، فسيُعطَّل بدل حذفه حفاظاً على السجل المالي. متابعة؟`
      : `حذف الكوبون «${coupon.code}»؟`;
    if (!(await confirmDialog(question))) return;
    void run(coupon.id, async () => {
      const result = await backendDelete<{
        deleted: boolean;
        deactivated: boolean;
      }>(`/coupons/admin/${coupon.id}`);
      setNotice(
        result.deactivated ? "الكوبون استُخدم سابقاً — عُطّل بدل حذفه." : null,
      );
    });
  }

  async function createCoupon() {
    setError(null);
    setNotice(null);

    const code = form.code.trim().toUpperCase();
    const value = optionalNumber(form.value);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
      setError("الرمز: ٣ إلى ٣٢ حرفاً لاتينياً أو رقماً أو _ - فقط.");
      return;
    }
    if (value === undefined || value <= 0) {
      setError("أدخل قيمة خصم أكبر من صفر.");
      return;
    }
    if (form.type === "PERCENTAGE" && value > 100) {
      setError("نسبة الخصم لا تتجاوز ١٠٠٪.");
      return;
    }

    setBusyId("new");
    try {
      await backendPost("/coupons/admin", {
        code,
        description: form.description.trim() || undefined,
        type: form.type,
        value,
        // سقف الخصم للنِسَب فقط — الـAPI يرفضه مع الخصم الثابت
        maxDiscount:
          form.type === "PERCENTAGE"
            ? optionalNumber(form.maxDiscount)
            : undefined,
        minAmount: optionalNumber(form.minAmount),
        scope: form.scope,
        maxRedemptions: optionalNumber(form.maxRedemptions),
        maxPerUser: optionalNumber(form.maxPerUser) ?? 1,
        expiresAt: form.expiresAt
          ? new Date(form.expiresAt).toISOString()
          : undefined,
      });
      setForm(EMPTY_FORM);
      setShowForm(false);
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر إنشاء الكوبون."));
    } finally {
      setBusyId(null);
    }
  }

  /** معاينة المسودة على الخادم بنفس دوال الحساب التي ستحكم الكوبون فعلاً. */
  async function previewDraft() {
    const value = optionalNumber(form.value);
    if (value === undefined || value <= 0) {
      setError("أدخل قيمة الخصم أولاً لتعاين أثرها.");
      return;
    }
    const amounts = previewAmounts
      .split(/[,،\s]+/)
      .map((raw) => Number(raw.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (!amounts.length) {
      setError("أدخل مبلغاً واحداً على الأقل للمعاينة.");
      return;
    }

    setPreviewBusy(true);
    setError(null);
    try {
      const result = await backendPost<{ results: DraftPreviewRow[] }>(
        "/coupons/admin/preview-draft",
        {
          type: form.type,
          value,
          maxDiscount:
            form.type === "PERCENTAGE" ? optionalNumber(form.maxDiscount) : null,
          minAmount: optionalNumber(form.minAmount) ?? null,
          scope: form.scope,
          courseIds: [],
          startsAt: null,
          expiresAt: form.expiresAt
            ? new Date(form.expiresAt).toISOString()
            : null,
          isActive: true,
          amounts: amounts.slice(0, 5),
        },
      );
      setPreviewRows(result.results);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّرت المعاينة."));
    } finally {
      setPreviewBusy(false);
    }
  }

  return (
    <Container>
      <PageHeader
        title="الكوبونات"
        actions={
          <Button variant="primary" onClick={() => setShowForm((s) => !s)}>
            {showForm ? "إلغاء" : "كوبون جديد +"}
          </Button>
        }
      />

      {error ? (
        <p
          className="etra-small"
          style={{ fontWeight: 700, color: "var(--color-error, #b91c1c)" }}
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="etra-small" style={{ fontWeight: 700 }}>
          {notice}
        </p>
      ) : null}

      {showForm ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}
          >
            <InputField
              label="الرمز"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder="WELCOME25"
              dir="ltr"
            />
            <InputField
              label="الوصف (اختياري)"
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              placeholder="حملة العودة للمدارس"
            />
            <SelectField
              id="coupon-type"
              label="نوع الخصم"
              value={form.type}
              onChange={(e) =>
                setForm({
                  ...form,
                  type: e.target.value as "PERCENTAGE" | "FIXED",
                })
              }
            >
              <option value="PERCENTAGE">نسبة مئوية</option>
              <option value="FIXED">مبلغ ثابت</option>
            </SelectField>
            <InputField
              label={form.type === "PERCENTAGE" ? "النسبة (٪)" : "المبلغ"}
              type="number"
              min={0}
              value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })}
            />
            {form.type === "PERCENTAGE" ? (
              <InputField
                label="سقف الخصم (اختياري)"
                type="number"
                min={0}
                value={form.maxDiscount}
                onChange={(e) =>
                  setForm({ ...form, maxDiscount: e.target.value })
                }
              />
            ) : null}
            <InputField
              label="أقل مبلغ شراء (اختياري)"
              type="number"
              min={0}
              value={form.minAmount}
              onChange={(e) => setForm({ ...form, minAmount: e.target.value })}
            />
            <SelectField
              id="coupon-scope"
              label="النطاق"
              value={form.scope}
              onChange={(e) => setForm({ ...form, scope: e.target.value })}
            >
              <option value="ALL">كل المشتريات</option>
              <option value="COURSES">المعسكرات فقط</option>
            </SelectField>
            <InputField
              label="حد الاستخدام الكلي (اختياري)"
              type="number"
              min={1}
              value={form.maxRedemptions}
              onChange={(e) =>
                setForm({ ...form, maxRedemptions: e.target.value })
              }
            />
            <InputField
              label="حد الاستخدام لكل مستخدم"
              type="number"
              min={1}
              value={form.maxPerUser}
              onChange={(e) => setForm({ ...form, maxPerUser: e.target.value })}
            />
            <InputField
              label="تاريخ الانتهاء (اختياري)"
              type="date"
              value={form.expiresAt}
              onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
            />
          </div>

          {/*
            معاينة قبل الحفظ: الحساب على الخادم بنفس دوال الكوبون الحقيقي
            (`findRejection` و`computeDiscount`) لا تقدير محلي — فما يراه
            الأدمن هنا هو ما سيحصل للعميل بعد الحفظ بالضبط.
          */}
          <div
            style={{
              display: "grid",
              gap: 8,
              padding: "12px 14px",
              background: "var(--bg-muted, #f6f5fa)",
              borderRadius: 10,
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr auto",
                gap: 8,
                alignItems: "end",
              }}
            >
              <InputField
                label="معاينة الخصم على مبلغ (ريال — افصل بفاصلة)"
                value={previewAmounts}
                onChange={(e) => setPreviewAmounts(e.target.value)}
                placeholder="330, 500"
              />
              <Button
                variant="secondary"
                onClick={() => void previewDraft()}
                disabled={previewBusy}
              >
                {previewBusy ? "جارٍ الحساب…" : "احسب الخصم"}
              </Button>
            </div>
            {previewRows ? (
              <Table
                rowKey={(row) => String(row.amount)}
                rows={previewRows}
                columns={[
                  {
                    key: "amount",
                    header: "قيمة الشراء",
                    render: (row) => (
                      <SaudiRiyalAmount amount={row.amount} fractionDigits={2} />
                    ),
                  },
                  {
                    key: "discount",
                    header: "الخصم",
                    render: (row) =>
                      row.rejection ? (
                        <Badge tone="warning">
                          {REJECTION_LABELS[row.rejection] ?? row.rejection}
                        </Badge>
                      ) : (
                        <span style={{ color: "#0f7a4a", fontWeight: 700 }}>
                          −<SaudiRiyalAmount amount={row.discount} fractionDigits={2} />
                        </span>
                      ),
                  },
                  {
                    key: "final",
                    header: "يدفع العميل",
                    render: (row) =>
                      row.rejection ? (
                        "—"
                      ) : (
                        <SaudiRiyalAmount amount={row.final} fractionDigits={2} />
                      ),
                  },
                ]}
              />
            ) : null}
            <p className="etra-small" style={{ margin: 0 }}>
              لا يُحتسب استخدام الكوبون إلا عند <strong>نجاح الدفع</strong> —
              الدفعات المعلّقة تحجز الحصة ٦٠ دقيقة فقط ثم تُحرَّر تلقائياً.
            </p>
          </div>

          <div>
            <Button
              variant="primary"
              onClick={createCoupon}
              disabled={busyId === "new"}
            >
              {busyId === "new" ? "جارٍ الإنشاء..." : "إنشاء الكوبون"}
            </Button>
          </div>
        </Card>
      ) : null}

      <DashboardResourceState
        state={couponsResource}
        emptyTitle="لا توجد كوبونات بعد"
        emptyDescription="أنشئ كوبوناً ليظهر للعملاء عند إتمام الشراء."
        emptyAction={
          <Button onClick={() => setShowForm(true)}>كوبون جديد</Button>
        }
        onRetry={couponsResource.retry}
      >
        {() => (
          <Table
            rowKey={(r) => r.id}
            columns={[
              {
                key: "code",
                header: "الرمز",
                render: (r) => (
                  <span dir="ltr" style={{ fontWeight: 800 }}>
                    {r.code}
                  </span>
                ),
              },
              {
                key: "value",
                header: "الخصم",
                render: (r) => formatDiscount(r),
              },
              {
                key: "scope",
                header: "النطاق",
                render: (r) => SCOPE_LABELS[r.scope] ?? r.scope,
              },
              {
                key: "usage",
                header: "الاستخدام",
                render: (r) => formatUsage(r),
              },
              {
                key: "exp",
                header: "الانتهاء",
                render: (r) => formatExpiry(r),
              },
              {
                key: "st",
                header: "الحالة",
                render: (r) => (
                  <Badge tone={r.isActive ? "success" : "gray"}>
                    {r.isActive ? "مفعّل" : "معطّل"}
                  </Badge>
                ),
              },
              {
                key: "a",
                header: "",
                render: (r) => (
                  <div style={{ display: "flex", gap: 6 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === r.id}
                      onClick={() => toggleActive(r)}
                    >
                      {r.isActive ? "تعطيل" : "تفعيل"}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId === r.id}
                      onClick={() => removeCoupon(r)}
                    >
                      حذف
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={coupons.items}
          />
        )}
      </DashboardResourceState>
    </Container>
  );
}
