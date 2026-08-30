import { CheckCircle2, Link2, Wallet } from "lucide-react";
import { CONTACT, mailtoUrl } from "@etra/constants";
import { Badge } from "../components/Badge/Badge";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StatCard } from "../components/StatCard/StatCard";
import { Table } from "../components/Table/Table";
import { firstName, useBackendUser } from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./ambassador-dashboard.css";

/**
 * لوحة السفير.
 *
 * **ما يوفّره الباكند لهذا الدور ثلاثة مسارات قراءة فقط:** `/ambassadors/dashboard`
 * و`/ambassadors/referrals` و`/ambassadors/earnings`. لا مسار إحالة عام ولا تتبّع نقرات،
 * ولا لطلب سحب (السحوبات يُنشئها الأدمن عبر `POST /ambassadors/admin/payouts`)،
 * ولا لحفظ بيانات بنكية، ولا لتتبّع النقرات.
 *
 * فحُذف من هذه الصفحة كل زرّ ومقياس لا يقابله شيء: مولّد QR وهمي مرسوم بمربّعات
 * عشوائية، ورسوم بيانية تُغذّى بمصفوفة فارغة أبداً، وعدّاد نقرات ثابت على صفر،
 * ومستويات سفير لا وجود لها في المخطّط، ومرشّحات لا ترشّح.
 *
 * **وحالة البرنامج معلنة في أعلى الصفحة:** `recordReferral` لا يُستدعى إلا في
 * فرع `SUBSCRIPTION` من `payments.service`، وشراء الاشتراك مرفوض في
 * `payments.controller`. أي أن الرصيد لا يتحرّك اليوم مهما بلغت المشاركة، وإخفاء
 * ذلك عن السفير وتركه ينتظر عائداً لا يأتي أسوأ من مصارحته.
 */

type AmbassadorDashboardData = {
  code: string;
  commissionPerSubscription: number;
  totalReferrals: number;
  activeReferrals: number;
  cancelledReferrals: number;
  pendingEarnings: number;
  paidEarnings: number;
};

type AmbassadorReferral = {
  id: string;
  status: string;
  commissionAmount: number;
  createdAt: string;
};

type AmbassadorPayout = {
  id: string;
  amount: number;
  status: string;
  createdAt: string;
  reference?: string | null;
};

const EMPTY_DASHBOARD: AmbassadorDashboardData = {
  code: "",
  commissionPerSubscription: 0,
  totalReferrals: 0,
  activeReferrals: 0,
  cancelledReferrals: 0,
  pendingEarnings: 0,
  paidEarnings: 0,
};
const EMPTY_REFERRALS: AmbassadorReferral[] = [];
const EMPTY_PAYOUTS: AmbassadorPayout[] = [];

function useAmbassadorData() {
  return {
    user: useBackendUser(),
    dashboard: useBackendResource({
      path: "/ambassadors/dashboard",
      initial: EMPTY_DASHBOARD,
      isEmpty: () => false,
      errorMessage: "تعذّر تحميل ملخص حساب السفير",
    }),
    referrals: useBackendResource({
      path: "/ambassadors/referrals",
      initial: EMPTY_REFERRALS,
      isEmpty: () => false,
      errorMessage: "تعذّر تحميل الإحالات",
    }),
    payouts: useBackendResource({
      path: "/ambassadors/earnings",
      initial: EMPTY_PAYOUTS,
      isEmpty: () => false,
      errorMessage: "تعذّر تحميل سجل الصرف",
    }),
  };
}

function arDate(value: string): string {
  return new Intl.DateTimeFormat("ar-SA", { dateStyle: "medium" }).format(
    new Date(value),
  );
}

function statusLabel(status: string): string {
  if (status === "PAID") return "مدفوع";
  if (status === "APPROVED") return "معتمد";
  if (status === "CANCELLED") return "ملغى";
  return "قيد المراجعة";
}

function statusTone(status: string): "success" | "brand" | "gray" | "warning" {
  if (status === "PAID") return "success";
  if (status === "APPROVED") return "brand";
  if (status === "CANCELLED") return "gray";
  return "warning";
}

function AmbassadorEmpty({ text }: { text: string }) {
  return <p className="ambassador-empty-line">{text}</p>;
}

/**
 * إشعار حالة البرنامج. يظهر في كل شاشات السفير لأن القيد يسري عليها جميعاً.
 */
function ProgramNotice() {
  return (
    <Card className="ambassador-card ambassador-notice" role="note">
      <div>
        <Badge tone="warning">البرنامج قيد التفعيل</Badge>
        <p className="ambassador-notice__text">
          رمز السفير محفوظ في حسابك، لكن لا يوجد حالياً رابط إحالة عام فعّال،
          والمنصة لا تحتسب الزيارات أو التسجيلات أو المشتريات الجديدة كإحالات،
          ولا تنشئ عنها عوائد. ما يظهر في السجل أدناه بيانات تاريخية فقط إن
          وُجدت، وسنعلن الآلية والشروط قبل تشغيل البرنامج.
        </p>
      </div>
      <a
        className="ambassador-notice__link"
        href={mailtoUrl("استفسار عن برنامج السفراء")}
      >
        استفسر عن البرنامج
      </a>
    </Card>
  );
}

function AmbassadorCodeCard({ code }: { code: string }) {
  return (
    <Card className="ambassador-card ambassador-referral">
      <p className="ambassador-kicker">رمز السفير المسجّل</p>
      {code ? (
        <p className="ambassador-referral__url" dir="ltr">
          {code}
        </p>
      ) : (
        <AmbassadorEmpty text="لم يُنشأ رمز سفير لهذا الحساب بعد. تواصل مع فريق إترا." />
      )}
    </Card>
  );
}

export function AmbassadorHome() {
  const { user, dashboard, referrals } = useAmbassadorData();

  return (
    <Container>
      <PageHeader
        title={`مرحباً، ${firstName(user?.fullName)}`}
        meta="رمز حسابك والسجل التاريخي المرتبط به."
      />

      <ProgramNotice />
      <DashboardResourceState
        state={dashboard}
        emptyTitle="لا توجد بيانات لحساب السفير"
        onRetry={dashboard.retry}
      >
        {(summary) => (
          <DashboardResourceState
            state={referrals}
            emptyTitle="لا توجد إحالات مسجّلة"
            onRetry={referrals.retry}
          >
            {(referralData) => {
              const recent = referralData.slice(0, 5);
              return (
                <>
                  <section className="ambassador-hero">
                    <div>
                      <h2>عرّف مجتمعك التقني ببرامج إترا</h2>
                      <p>
                        راجع رمز حسابك والسجل التاريخي أدناه. لا يوجد رابط عام
                        للمشاركة، واحتساب الإحالات والعوائد الجديدة غير مفعّل
                        حالياً.
                      </p>
                    </div>
                    <AmbassadorCodeCard code={summary.code} />
                  </section>

                  <div className="ambassador-stats">
                    <StatCard
                      icon={<Link2 size={18} strokeWidth={1.8} aria-hidden />}
                      label="إجمالي الإحالات"
                      value={formatArNumber(summary.totalReferrals)}
                    />
                    <StatCard
                      icon={
                        <CheckCircle2 size={18} strokeWidth={1.8} aria-hidden />
                      }
                      label="إحالات نشطة"
                      value={formatArNumber(summary.activeReferrals)}
                    />
                    <StatCard
                      icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
                      label="رصيد قيد المراجعة"
                      value={
                        <SaudiRiyalAmount amount={summary.pendingEarnings} />
                      }
                    />
                    <StatCard
                      icon={<Wallet size={18} strokeWidth={1.8} aria-hidden />}
                      label="إجمالي المدفوع"
                      value={<SaudiRiyalAmount amount={summary.paidEarnings} />}
                    />
                  </div>

                  <Card className="ambassador-card ambassador-section">
                    <h3 className="etra-h4">أحدث الإحالات</h3>
                    {recent.length ? (
                      <div className="ambassador-timeline">
                        {recent.map((referral) => (
                          <p key={referral.id}>
                            <strong>{arDate(referral.createdAt)}</strong>
                            <span>
                              <SaudiRiyalAmount
                                amount={Number(referral.commissionAmount ?? 0)}
                              />{" "}
                              · {statusLabel(referral.status)}
                            </span>
                          </p>
                        ))}
                      </div>
                    ) : (
                      <AmbassadorEmpty text="لا توجد إحالات تاريخية مسجّلة على هذا الحساب." />
                    )}
                  </Card>
                </>
              );
            }}
          </DashboardResourceState>
        )}
      </DashboardResourceState>
    </Container>
  );
}

export function AmbassadorLinks() {
  const { dashboard } = useAmbassadorData();

  return (
    <Container>
      <PageHeader
        title="رمز السفير"
        meta="رمز الحساب والسجل التاريخي؛ برنامج الإحالات الجديدة متوقف حالياً."
      />

      <ProgramNotice />
      <DashboardResourceState
        state={dashboard}
        emptyTitle="لا يوجد رمز سفير لهذا الحساب"
        onRetry={dashboard.retry}
      >
        {(data) => (
          <>
            <AmbassadorCodeCard code={data.code} />
            <Card className="ambassador-card ambassador-section">
              <h3 className="etra-h4">حالة البرنامج</h3>
              <p className="etra-body">
                لا يوجد رابط إحالة عام فعّال في الوضع الحالي، والرمز المعروض
                معرّف حساب فقط. لا تعتمد عليه كمصدر عمولة حتى تعلن إترا تفعيل
                البرنامج وشروطه رسمياً.
              </p>
              {data.code ? (
                <p className="ambassador-code-line">
                  رمزك: <strong dir="ltr">{data.code}</strong>
                </p>
              ) : null}
            </Card>
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}

export function AmbassadorEarnings() {
  const { dashboard, referrals, payouts } = useAmbassadorData();

  return (
    <Container>
      <PageHeader title="العوائد" meta="ما سُجّل باسمك، وما صُرف منه." />

      <ProgramNotice />
      <DashboardResourceState
        state={dashboard}
        emptyTitle="لا توجد بيانات عوائد"
        onRetry={dashboard.retry}
      >
        {(summary) => (
          <DashboardResourceState
            state={referrals}
            emptyTitle="لا توجد إحالات"
            onRetry={referrals.retry}
          >
            {(referralData) => (
              <DashboardResourceState
                state={payouts}
                emptyTitle="لا توجد عمليات صرف"
                onRetry={payouts.retry}
              >
                {(payoutData) => (
                  <>
                    <section className="ambassador-balance">
                      <Card className="ambassador-card ambassador-balance__main">
                        <p className="ambassador-kicker">رصيد قيد المراجعة</p>
                        <strong>
                          <SaudiRiyalAmount amount={summary.pendingEarnings} />
                        </strong>
                        <span>
                          يُعتمد بعد مراجعة فريق إترا للإحالات المرتبطة به.
                        </span>
                      </Card>
                      <Card className="ambassador-card">
                        <h3 className="etra-h4">الصرف</h3>
                        <p className="etra-body">
                          يتولّى فريق إترا صرف المستحقّات المعتمدة. للاستفسار عن
                          دفعة، راسلنا على{" "}
                          <span dir="ltr">{CONTACT.email}</span>.
                        </p>
                      </Card>
                    </section>

                    <Card className="ambassador-card ambassador-section">
                      <h3 className="etra-h4">تفصيل الإحالات</h3>
                      <Table
                        rowKey={(r) => r.id}
                        columns={[
                          {
                            key: "date",
                            header: "التاريخ",
                            render: (r) => arDate(r.createdAt),
                          },
                          {
                            key: "commission",
                            header: "العمولة",
                            render: (r) => (
                              <SaudiRiyalAmount
                                amount={Number(r.commissionAmount ?? 0)}
                              />
                            ),
                          },
                          {
                            key: "status",
                            header: "الحالة",
                            render: (r) => (
                              <Badge tone={statusTone(r.status)}>
                                {statusLabel(r.status)}
                              </Badge>
                            ),
                          },
                        ]}
                        rows={referralData}
                      />
                      {!referralData.length ? (
                        <AmbassadorEmpty text="لا توجد إحالات مسجّلة بعد." />
                      ) : null}
                    </Card>

                    <Card className="ambassador-card ambassador-section">
                      <h3 className="etra-h4">سجل الصرف</h3>
                      {payoutData.length ? (
                        <Table
                          rowKey={(r) => r.id}
                          columns={[
                            {
                              key: "date",
                              header: "التاريخ",
                              render: (r) => arDate(r.createdAt),
                            },
                            {
                              key: "amount",
                              header: "المبلغ",
                              render: (r) => (
                                <SaudiRiyalAmount
                                  amount={Number(r.amount ?? 0)}
                                />
                              ),
                            },
                            {
                              key: "reference",
                              header: "المرجع",
                              render: (r) =>
                                r.reference ? (
                                  <span dir="ltr">{r.reference}</span>
                                ) : (
                                  "—"
                                ),
                            },
                            {
                              key: "status",
                              header: "الحالة",
                              render: (r) => (
                                <Badge tone={statusTone(r.status)}>
                                  {statusLabel(r.status)}
                                </Badge>
                              ),
                            },
                          ]}
                          rows={payoutData}
                        />
                      ) : (
                        <AmbassadorEmpty text="لا توجد عمليات صرف على هذا الحساب." />
                      )}
                    </Card>
                  </>
                )}
              </DashboardResourceState>
            )}
          </DashboardResourceState>
        )}
      </DashboardResourceState>
    </Container>
  );
}

export function AmbassadorProfile() {
  const { user, dashboard } = useAmbassadorData();

  return (
    <Container>
      <PageHeader title="الملف الشخصي" meta="بيانات حسابك كسفير في إترا." />

      <DashboardResourceState
        state={dashboard}
        emptyTitle="لا توجد بيانات لحساب السفير"
        onRetry={dashboard.retry}
      >
        {() => (
          <div className="ambassador-grid ambassador-grid--profile">
            <Card className="ambassador-card ambassador-profile-card">
              <div className="ambassador-profile-card__avatar" aria-hidden>
                {firstName(user?.fullName).slice(0, 1)}
              </div>
              <h3>{user?.fullName ?? "سفير إترا"}</h3>
              {user?.email ? <p dir="ltr">{user.email}</p> : null}
              <Badge tone="gray">احتساب العمولة غير مفعّل حالياً</Badge>
            </Card>

            <Card className="ambassador-card">
              <h3 className="etra-h4">تعديل البيانات</h3>
              <p className="etra-body">
                لتحديث اسمك أو بيانات التحويل البنكي، راسل فريق إترا على{" "}
                <a href={mailtoUrl("تحديث بيانات حساب السفير")} dir="ltr">
                  {CONTACT.email}
                </a>
                .
              </p>
            </Card>
          </div>
        )}
      </DashboardResourceState>
    </Container>
  );
}

/**
 * التحليلات: أُزيلت الشاشة ولم يبقَ لها مدخل في `nav/config.ts`.
 *
 * كانت تعرض رسمين بيانيين يُغذّيان بمصفوفة فارغة دائماً، وقمع تحويل قمّته صفر
 * ثابت لأن الباكند لا يعدّ الزيارات، ومرشّحات تاريخ ونطاق لا ترشّح شيئاً. تُعاد
 * حين يُضاف عدّ النقرات ومسار يُرجع سلاسل زمنية.
 */
