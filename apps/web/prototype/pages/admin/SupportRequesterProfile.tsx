import { useState, type ReactNode } from "react";
import { Avatar } from "../../components/Avatar/Avatar";
import { Button } from "../../components/Button/Button";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { useBackendResource } from "../../lib/useBackendResource";
import { formatArNumber } from "../../lib/formatAr";
import { roleLabel, statusLabel } from "./shared";
import {
  profileLink,
  safeSupportFileUrl,
  SERVICE_STATUS_LABELS,
  supportDate,
  TICKET_STATUS_LABELS,
  type RequesterProfile,
  type RequesterRow,
  type RequesterSection,
} from "./supportProfileModel";

const EMPTY_PROFILE = null;
const EMPTY_PAGE = {
  items: [] as RequesterRow[],
  total: 0,
  page: 1,
  totalPages: 0,
};

export function SupportRequesterProfile({
  ticketId,
  onOpenTicket,
}: {
  ticketId: string;
  onOpenTicket: (id: string) => void;
}) {
  const resource = useBackendResource<RequesterProfile | null>({
    path: `/support/admin/tickets/${ticketId}/requester`,
    initial: EMPTY_PROFILE,
    isEmpty: (data) => !data,
    errorMessage: "تعذّر تحميل ملف صاحب التذكرة.",
  });
  return (
    <details className="support-person" open>
      <summary>ملف صاحب التذكرة</summary>
      <DashboardResourceState
        state={resource}
        emptyTitle="لا توجد بيانات لصاحب التذكرة"
        onRetry={resource.retry}
      >
        {(profile) =>
          profile && (
            <PersonProfile
              profile={profile}
              ticketId={ticketId}
              onOpenTicket={onOpenTicket}
            />
          )
        }
      </DashboardResourceState>
    </details>
  );
}

function PersonProfile({
  profile: p,
  ticketId,
  onOpenTicket,
}: {
  profile: RequesterProfile;
  ticketId: string;
  onOpenTicket: (id: string) => void;
}) {
  const [section, setSection] = useState<RequesterSection | "overview">(
    "overview",
  );
  const [copyNotice, setCopyNotice] = useState("");
  const counts = p._count;
  const link = profileLink(p.id, p.role);
  const tabs: {
    key: RequesterSection | "overview";
    label: string;
    count?: number;
  }[] = [
    { key: "overview", label: "الحساب" },
    { key: "enrollments", label: "المعسكرات", count: counts.enrollments },
    { key: "payments", label: "المدفوعات", count: counts.payments },
    { key: "invoices", label: "الفواتير", count: counts.invoices },
    { key: "subscriptions", label: "الاشتراكات", count: counts.subscriptions },
    { key: "lessons", label: "الدروس", count: counts.lessonProgress },
    { key: "assignments", label: "المهام", count: counts.submissions },
    { key: "quizzes", label: "الاختبارات", count: counts.quizAttempts },
    { key: "certificates", label: "الشهادات", count: counts.certificates },
    { key: "tickets", label: "سجل الدعم", count: counts.supportTickets },
    ...(p.role === "MENTOR"
      ? [{ key: "courses" as const, label: "معسكراته كمرشد" }]
      : []),
    ...(p.wallet
      ? [
          {
            key: "wallet" as const,
            label: "حركة المحفظة",
            count: p.wallet._count.transactions,
          },
        ]
      : []),
  ];
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyNotice("تم النسخ");
    } catch {
      setCopyNotice("تعذّر النسخ؛ يمكنك تحديد النص ونسخه.");
    }
  }
  return (
    <>
      <div className="support-person__header">
        <Avatar
          name={p.fullName}
          src={p.avatarUrl ?? undefined}
          size="lg"
          viewable
          caption={roleLabel(p.role)}
        />
        <div>
          <h4>{p.fullName}</h4>
          <p>
            {roleLabel(p.role)} · {statusLabel(p.status)}
            {p.deletedAt ? " · حساب محذوف" : ""}
          </p>
          <p dir="ltr">{p.email}</p>
        </div>
      </div>
      <div className="support-person__actions">
        <Button size="sm" variant="ghost" onClick={() => void copy(p.email)}>
          نسخ الإيميل
        </Button>
        {p.phone && (
          <Button size="sm" variant="ghost" onClick={() => void copy(p.phone!)}>
            نسخ الجوال
          </Button>
        )}
        {link && (
          <Button size="sm" variant="secondary" to={link}>
            فتح إدارة الحساب
          </Button>
        )}
      </div>
      {copyNotice && <p role="status">{copyNotice}</p>}
      <nav className="support-person__tabs" aria-label="تفاصيل صاحب التذكرة">
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab.key}
            aria-pressed={section === tab.key}
            onClick={() => setSection(tab.key)}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span>{formatArNumber(tab.count)}</span>
            )}
          </button>
        ))}
      </nav>
      {section === "overview" ? (
        <>
          <dl className="support-person__fields">
            <Field label="معرّف الحساب">
              <span dir="ltr">{p.id}</span>
            </Field>
            <Field label="الجوال">
              <span dir="ltr">{p.phone || "غير مضاف"}</span>
            </Field>
            <Field label="تاريخ التسجيل">{supportDate(p.createdAt)}</Field>
            <Field label="آخر دخول">
              {p.lastLoginAt
                ? supportDate(p.lastLoginAt)
                : "لم يسجل دخولًا بعد"}
            </Field>
            <Field label="تحقق البريد">
              {p.emailVerifiedAt
                ? `مؤكد · ${supportDate(p.emailVerifiedAt)}`
                : "غير مؤكد"}
            </Field>
            <Field label="آخر تحديث للحساب">{supportDate(p.updatedAt)}</Field>
            <Field label="الجامعة">
              {p.studentUniversity?.name || "غير مسجّلة"}
            </Field>
            <Field label="البريد الجامعي">
              <span dir="ltr">{p.studentEmail || "غير مضاف"}</span>
            </Field>
            <Field label="حالة التحقق الجامعي">
              {p.studentVerifiedAt
                ? p.studentVerifiedUntil &&
                  new Date(p.studentVerifiedUntil) <= new Date()
                  ? "انتهى التحقق"
                  : "موثّق"
                : "غير موثّق"}
            </Field>
            <Field label="صالح حتى">
              {supportDate(p.studentVerifiedUntil)}
            </Field>
            <Field label="تاريخ التحقق الجامعي">
              {supportDate(p.studentVerifiedAt)}
            </Field>
            <Field label="طريقة التحقق الجامعي">
              {p.studentVerificationMethod === "UNIVERSITY_EMAIL"
                ? "البريد الجامعي"
                : p.studentVerificationMethod === "MANUAL_PROOF"
                  ? "مستند إثبات"
                  : p.studentVerificationMethod || "—"}
            </Field>
            <Field label="المرشدون المرتبطون">
              {p.assignedMentors.map((row) => row.mentor.fullName).join("، ") ||
                "لا يوجد إسناد مباشر"}
              {p.assignedMentors.length >= 20 && (
                <small> · تُعرض أول ٢٠ علاقة</small>
              )}
            </Field>
            {p.deletedAt && (
              <Field label="تاريخ حذف الحساب">{supportDate(p.deletedAt)}</Field>
            )}
          </dl>
          {p.bio && <p className="support-person__text">{p.bio}</p>}
          {p.mentorProfile && (
            <section>
              <h5>ملف المرشد</h5>
              <dl className="support-person__fields">
                <Field label="المسمى">{p.mentorProfile.title}</Field>
                <Field label="التخصص">{p.mentorProfile.specialization}</Field>
                <Field label="الخبرات">
                  {p.mentorProfile.expertise.join("، ")}
                </Field>
                <Field label="تاريخ الانضمام">
                  {supportDate(p.mentorProfile.hiredAt)}
                </Field>
                <Field label="التسجيلات التي يرشدها">
                  {formatArNumber(counts.mentoredEnrollments)}
                </Field>
              </dl>
            </section>
          )}
          {p.ambassadorProfile && (
            <section>
              <h5>ملف السفير</h5>
              <dl className="support-person__fields">
                <Field label="الكود">{p.ambassadorProfile.code}</Field>
                <Field label="حالة السفير">
                  {p.ambassadorProfile.isActive ? "نشط" : "غير نشط"}
                </Field>
                <Field label="إجمالي العوائد">
                  <Money amount={p.ambassadorProfile.totalEarnings} />
                </Field>
                <Field label="العمولة لكل اشتراك">
                  <Money
                    amount={p.ambassadorProfile.commissionPerSubscription}
                  />
                </Field>
                <Field label="المبيعات">
                  {formatArNumber(p.ambassadorProfile._count.sales)}
                </Field>
                <Field label="الإحالات">
                  {formatArNumber(p.ambassadorProfile._count.referrals)}
                </Field>
                <Field label="طلبات الصرف">
                  {formatArNumber(p.ambassadorProfile._count.payouts)}
                </Field>
                <Field label="البنك">
                  {p.ambassadorProfile.payoutBankName}
                </Field>
                <Field label="اسم حساب الصرف">
                  {p.ambassadorProfile.payoutAccountName}
                </Field>
                <Field label="الآيبان">
                  <span dir="ltr">{p.ambassadorProfile.payoutIban || "—"}</span>
                </Field>
              </dl>
            </section>
          )}
          {p.wallet && (
            <p>
              رصيد المحفظة:{" "}
              <Money amount={p.wallet.balance} currency={p.wallet.currency} />
            </p>
          )}
        </>
      ) : (
        <RequesterRecords
          key={section}
          ticketId={ticketId}
          section={section}
          onOpenTicket={onOpenTicket}
        />
      )}
    </>
  );
}

function RequesterRecords({
  ticketId,
  section,
  onOpenTicket,
}: {
  ticketId: string;
  section: RequesterSection;
  onOpenTicket: (id: string) => void;
}) {
  const [page, setPage] = useState(1);
  const resource = useBackendResource<typeof EMPTY_PAGE>({
    path: `/support/admin/tickets/${ticketId}/requester/${section}?page=${page}&pageSize=10`,
    initial: EMPTY_PAGE,
    isEmpty: (data) => !data.items.length,
    errorMessage: "تعذّر تحميل السجلات.",
  });
  return (
    <>
      <DashboardResourceState
        state={resource}
        emptyTitle="لا توجد سجلات في هذا القسم"
        onRetry={resource.retry}
      >
        {(data) => (
          <div className="support-person__records">
            {data.items.map((row) => (
              <Record
                key={row.id}
                row={row}
                section={section}
                onOpenTicket={onOpenTicket}
              />
            ))}
          </div>
        )}
      </DashboardResourceState>
      {(resource.data.totalPages > 1 || page > 1) && (
        <div className="support-pagination">
          <Button
            size="sm"
            variant="ghost"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            السابق
          </Button>
          <span>
            صفحة {formatArNumber(page)} من{" "}
            {formatArNumber(resource.data.totalPages)} ·{" "}
            {formatArNumber(resource.data.total)} سجل
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={page >= resource.data.totalPages}
            onClick={() => setPage(page + 1)}
          >
            التالي
          </Button>
        </div>
      )}
    </>
  );
}

function Record({
  row: r,
  section,
  onOpenTicket,
}: {
  row: RequesterRow;
  section: RequesterSection;
  onOpenTicket: (id: string) => void;
}) {
  const course =
    r.course ||
    r.assignment?.course ||
    r.quiz?.course ||
    r.lesson?.module.course ||
    r.payment?.course;
  const title =
    r.subject ||
    r.assignment?.title ||
    r.quiz?.title ||
    r.lesson?.title ||
    r.number ||
    r.certificateNumber ||
    course?.title ||
    r.title ||
    r.description ||
    "سجل";
  const fileUrl = safeSupportFileUrl(r.fileUrl);
  return (
    <article className="support-person__record">
      <h5>{title}</h5>
      <dl className="support-person__fields">
        {r.status && (
          <Field label="الحالة">
            {section === "tickets"
              ? TICKET_STATUS_LABELS[r.status]
              : SERVICE_STATUS_LABELS[r.status] || r.status}
          </Field>
        )}
        <Field label="التاريخ">
          {supportDate(
            r.enrolledAt ||
              r.issuedAt ||
              r.startedAt ||
              r.createdAt ||
              r.updatedAt,
          )}
        </Field>
        <Field label="المعرّف">
          <span dir="ltr">{r.id}</span>
        </Field>
        {course && <Field label="المعسكر">{course.title}</Field>}
        {section === "enrollments" && (
          <>
            <Field label="الوصول">
              {SERVICE_STATUS_LABELS[r.accessState || ""] || r.accessState}
            </Field>
            <Field label="التقدّم">
              {formatArNumber(r.progressPercent ?? 0)}٪
            </Field>
            <Field label="المرشد">{r.mentor?.fullName || "غير معيّن"}</Field>
            <Field label="بداية الوصول">{supportDate(r.accessStartsAt)}</Field>
            <Field label="نهاية الوصول">
              {r.expiresAt ? supportDate(r.expiresAt) : "غير محددة"}
            </Field>
            <Field label="مصدر الوصول">
              {r.activeGrantId ? "مقعد ممنوح" : "تسجيل"}
            </Field>
          </>
        )}
        {r.amount !== undefined && (
          <Field label="المبلغ">
            <Money amount={r.amount} currency={r.currency} />
          </Field>
        )}
        {section === "payments" && (
          <>
            <Field label="طريقة الدفع">
              {(
                {
                  MOYASAR: "ميسّر",
                  STREAMPAY: "ستريم باي",
                  OFFLINE: "تحويل بنكي",
                  TABBY: "تابي",
                } as Record<string, string>
              )[r.provider || ""] || r.provider}
            </Field>
            <Field label="قيمة الشراء قبل الخصم">
              <Money amount={r.originalAmount} currency={r.currency} />
            </Field>
            <Field label="تاريخ الدفع">{supportDate(r.paidAt)}</Field>
            <Field label="تاريخ الاسترداد">{supportDate(r.refundedAt)}</Field>
            <Field label="الفاتورة">{r.invoice?.number}</Field>
            <Field label="الكوبون">{r.coupon?.code}</Field>
            <Field label="خصم الكوبون">
              <Money amount={r.discountAmount} currency={r.currency} />
            </Field>
            <Field label="خصم الطالب">
              <Money amount={r.studentDiscountAmount} currency={r.currency} />
            </Field>
            {r.offlineReference && (
              <Field label="مرجع التحويل">{r.offlineReference}</Field>
            )}
          </>
        )}
        {section === "invoices" && (
          <>
            <Field label="قبل الخصم">
              <Money amount={r.subtotal} currency={r.currency} />
            </Field>
            <Field label="الخصم">
              <Money amount={r.discountAmount} currency={r.currency} />
            </Field>
            <Field label="الإجمالي">
              <Money amount={r.total} currency={r.currency} />
            </Field>
            <Field label="الاسم في الفاتورة">{r.buyerName}</Field>
            <Field label="الإيميل في الفاتورة">
              <span dir="ltr">{r.buyerEmail || "—"}</span>
            </Field>
            <Field label="حالة الدفعة">
              {SERVICE_STATUS_LABELS[r.payment?.status || ""] ||
                r.payment?.status}
            </Field>
          </>
        )}
        {section === "subscriptions" && (
          <>
            <Field label="الخطة">
              {SERVICE_STATUS_LABELS[r.plan || ""] || r.plan}
            </Field>
            <Field label="التجديد التلقائي">
              {r.autoRenew ? "مفعّل" : "متوقف"}
            </Field>
            <Field label="الفترة الحالية">
              {supportDate(r.currentPeriodStart)} —{" "}
              {supportDate(r.currentPeriodEnd)}
            </Field>
            <Field label="الإلغاء">{supportDate(r.cancelledAt)}</Field>
          </>
        )}
        {(section === "assignments" || section === "quizzes") && (
          <>
            <Field label="الدرجة">
              {r.score == null
                ? "لم تُقيّم بعد"
                : `${formatArNumber(r.score)}${r.assignment ? ` / ${formatArNumber(r.assignment.maxScore)}` : "٪"}`}
            </Field>
            <Field label="تاريخ التسليم">{supportDate(r.submittedAt)}</Field>
            {r.reviewedBy && (
              <Field label="المراجع">{r.reviewedBy.fullName}</Field>
            )}
            {section === "quizzes" && (
              <>
                <Field label="المحاولة">
                  {formatArNumber(r.attemptNo ?? 1)}
                </Field>
                <Field label="النتيجة">
                  {r.status === "IN_PROGRESS"
                    ? "لم يكتمل الاختبار"
                    : r.passed
                      ? "ناجح"
                      : "لم يجتز"}
                </Field>
              </>
            )}
          </>
        )}
        {section === "lessons" && (
          <>
            <Field label="وقت المشاهدة">
              {formatArNumber(Math.floor((r.watchedSeconds ?? 0) / 60))} دقيقة
            </Field>
            <Field label="الإكمال">{supportDate(r.completedAt)}</Field>
          </>
        )}
        {section === "certificates" && (
          <>
            <Field label="مصدر الشهادة">
              {r.source === "GENERATED" ? "مولّدة من المنصة" : "مرفوعة"}
            </Field>
            <Field label="تاريخ الإرسال بالبريد">
              {supportDate(r.emailedAt)}
            </Field>
            <Field label="تاريخ السحب">{supportDate(r.revokedAt)}</Field>
          </>
        )}
        {section === "courses" && (
          <Field label="التسجيلات">
            {formatArNumber(r._count?.enrollments ?? 0)}
          </Field>
        )}
      </dl>
      {(r.content || r.feedback) && (
        <details>
          <summary>تفاصيل التسليم والمراجعة</summary>
          {r.content && <p className="support-person__text">{r.content}</p>}
          {r.feedback && (
            <p className="support-person__text">ملاحظات المرشد: {r.feedback}</p>
          )}
        </details>
      )}
      {fileUrl && (
        <a
          className="etra-btn etra-btn--ghost etra-btn--sm"
          href={fileUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          فتح ملف التسليم
        </a>
      )}
      {r.description && r.description !== title && <p>{r.description}</p>}
      {course?.kind === "BOOTCAMP" && !course.deletedAt && (
        <Button size="sm" variant="ghost" to={`/admin/bootcamps/${course.id}`}>
          فتح المعسكر
        </Button>
      )}
      {section === "tickets" && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => onOpenTicket(r.id)}
        >
          فتح هذه التذكرة
        </Button>
      )}
    </article>
  );
}

function Field({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children == null || children === "" ? "—" : children}</dd>
    </div>
  );
}
function Money({
  amount,
  currency = "SAR",
}: {
  amount?: string | number | null;
  currency?: string;
}) {
  if (amount == null) return <>—</>;
  return currency === "SAR" ? (
    <SaudiRiyalAmount amount={Number(amount)} />
  ) : (
    <>
      {formatArNumber(Number(amount))} {currency}
    </>
  );
}
