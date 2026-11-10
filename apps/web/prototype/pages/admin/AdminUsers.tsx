import { useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../../components/Avatar/Avatar";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { InputField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { Table } from "../../components/Table/Table";
import { backendDelete, backendPatch } from "../../lib/backendClient";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty, roleLabel, statusLabel } from "./shared";
import type { AdminPaginated, AdminUser } from "./shared";

const EMPTY_USERS: AdminPaginated<AdminUser> = { items: [], total: 0 };

const USER_ROLE_TABS: Array<{ label: string; role: string | null }> = [
  { label: "الكل", role: null },
  { label: "الطلاب", role: "STUDENT" },
  { label: "المرشدون", role: "MENTOR" },
  { label: "السفراء", role: "AMBASSADOR" },
  { label: "الإدارة", role: "ADMIN" },
  { label: "المالية", role: "FINANCE" },
];

const ROLE_OPTIONS = [
  "STUDENT",
  "MENTOR",
  "AMBASSADOR",
  "ADMIN",
  "FINANCE",
] as const;

/**
 * مسار صفحة تفاصيل المستخدم حسب دوره، أو `null` لمن لا صفحة له.
 *
 * الشاشات الثلاث (`AdminStudentDetail` و`AdminMentorDetail`
 * و`AdminAmbassadorDetail`) كاملة وموصولة بـ`GET /users/:id`، لكن لا رابط
 * يقود إليها في المستودع كلّه — فلا يفتحها أدمن إلا بكتابة العنوان يدوياً.
 *
 * **ولا مسار للأدمن**: `AppRoutes` يعرّف الطالب والمرشد والسفير فقط، فصفّ
 * بدور `ADMIN` يبقى نصّاً لا رابطاً مكسوراً.
 */
function userDetailPath(role: string, id: string): string | null {
  if (role === "STUDENT") return `/admin/users/students/${id}`;
  if (role === "MENTOR") return `/admin/users/mentors/${id}`;
  if (role === "AMBASSADOR") return `/admin/users/ambassadors/${id}`;
  return null;
}

const PAGE_SIZE = 50;

/**
 * التصفية والبحث والترقيم كلها في الخادم. كانت الصفحة تجلب أول ١٠٠ فقط
 * (سقف الخادم) وتصفّي الدور في المتصفح، فمن تجاوز المئة لا يظهر أبداً.
 */
export function AdminUsers() {
  const [roleFilter, setRoleFilter] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  if (roleFilter) params.set("role", roleFilter);
  if (query) params.set("q", query);
  const usersResource = useBackendResource<
    AdminPaginated<AdminUser> & { page?: number }
  >({
    path: `/users?${params}`,
    initial: EMPTY_USERS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل المستخدمين",
  });
  const users = usersResource.data;
  const totalPages = Math.max(1, Math.ceil(users.total / PAGE_SIZE));
  // رقم الصفحة من الرد لا من الحالة المحلية: بين النقر ووصول الطلب يبقى
  // الجدول القديم معروضاً إطاراً واحداً، فلا يُكتب فوقه رقم الصفحة الجديدة.
  const shownPage = users.page ?? page;

  function selectRole(role: string | null) {
    setRoleFilter(role);
    setPage(1);
  }

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      usersResource.retry();
    } catch {
      setError(
        "تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة وأنك مسجّل الدخول.",
      );
    } finally {
      setBusyId(null);
    }
  }

  function changeRole(user: AdminUser, role: string) {
    if (role === user.role) return;
    void run(user.id, () => backendPatch(`/users/${user.id}/role`, { role }));
  }

  function toggleStatus(user: AdminUser) {
    const nextStatus = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    void run(user.id, () =>
      backendPatch(`/users/${user.id}/status`, { status: nextStatus }),
    );
  }

  /**
   * منح/سحب إعفاء الحساب من رمز الدخول. المنح يُخفّف بوّابة دخول فيُستأذن
   * عليه صراحةً — على نمط تأكيد الحذف أدناه. والسحب لا يُستأذن: العودة إلى
   * الوضع الأكثر تشدّداً لا تحتاج حارساً.
   */
  function toggleLoginOtpExempt(user: AdminUser) {
    const exempt = !user.loginOtpExemptAt;
    if (
      exempt &&
      !window.confirm(
        `إعفاء «${user.fullName}» من رمز الدخول؟ سيدخل بكلمة مروره وحدها، ` +
          `فمن يعرفها يدخل الحساب. التسجيل الأول يبقى بحاجة إلى رمز.`,
      )
    )
      return;

    void run(user.id, () =>
      backendPatch(`/users/${user.id}/login-otp-exempt`, { exempt }),
    );
  }

  /**
   * إعادة ضبط التحقق بخطوتين لزميلٍ فقد جواله ورموز استرداده. تُخفّف بوّابة
   * دخول فيُستأذن عليها، والخادم يرفضها على حساب المنفِّذ نفسه ويُبطل جلسات
   * الحساب المُعاد ضبطه.
   */
  function resetTotp(user: AdminUser) {
    if (
      !window.confirm(
        `إعادة ضبط التحقق بخطوتين لحساب «${user.fullName}»؟ سيدخل بعدها بلا رمز ` +
          `التطبيق حتى يفعّله من جديد، وتُنهى جلساته الحالية. تأكد من هويته أولاً.`,
      )
    )
      return;
    void run(user.id, () => backendDelete(`/auth/totp/users/${user.id}`));
  }

  function removeUser(user: AdminUser) {
    if (
      !window.confirm(
        `حذف المستخدم «${user.fullName}»؟ لا يمكن التراجع بسهولة.`,
      )
    )
      return;
    void run(user.id, () => backendDelete(`/users/${user.id}`));
  }

  return (
    <Container>
      <PageHeader
        title="جميع المستخدمين"
        actions={
          usersResource.status === "success" ? (
            <Badge tone="brand">{formatArNumber(users.total)} مستخدم</Badge>
          ) : null
        }
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setQuery(search.trim());
        }}
        className="admin-toolbar"
      >
        <InputField
          id="admin-users-search"
          label="بحث بالاسم أو البريد"
          value={search}
          maxLength={200}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit">بحث</Button>
        {query ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setSearch("");
              setQuery("");
              setPage(1);
            }}
          >
            مسح البحث
          </Button>
        ) : null}
      </form>
      <div
        style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}
      >
        {USER_ROLE_TABS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            onClick={() => selectRole(tab.role)}
            style={{
              border: "none",
              background: "transparent",
              padding: 0,
              cursor: "pointer",
            }}
          >
            <Badge tone={roleFilter === tab.role ? "brand" : "gray"}>
              {tab.label}
            </Badge>
          </button>
        ))}
      </div>
      {error ? <AdminEmpty text={error} /> : null}
      <DashboardResourceState
        state={usersResource}
        emptyTitle="لا يوجد مستخدمون"
        onRetry={usersResource.retry}
      >
        {(data) => (
          <>
            <Table
              rowKey={(r) => r.id}
              columns={[
                {
                  key: "n",
                  header: "الاسم",
                  render: (r) => {
                    const to = userDetailPath(r.role, r.id);
                    return (
                      <span className="admin-user-cell">
                        <Avatar
                          name={r.fullName}
                          src={r.avatarUrl ?? undefined}
                          size="md"
                          viewable
                          caption={roleLabel(r.role)}
                        />
                        {to ? <Link to={to}>{r.fullName}</Link> : <span>{r.fullName}</span>}
                      </span>
                    );
                  },
                },
                { key: "e", header: "البريد", render: (r) => r.email },
                {
                  key: "r",
                  header: "الدور",
                  render: (r) => (
                    <select
                      value={r.role}
                      disabled={busyId === r.id}
                      onChange={(e) => changeRole(r, e.target.value)}
                      aria-label={`دور ${r.fullName}`}
                    >
                      {ROLE_OPTIONS.map((role) => (
                        <option key={role} value={role}>
                          {roleLabel(role)}
                        </option>
                      ))}
                    </select>
                  ),
                },
                {
                  key: "s",
                  header: "الحالة",
                  render: (r) => (
                    <Badge tone={r.status === "ACTIVE" ? "success" : "gray"}>
                      {statusLabel(r.status)}
                    </Badge>
                  ),
                },
                {
                  key: "otp",
                  header: "رمز الدخول",
                  // حسابات الإدارة معفاة بحكم دورها في الباكند، فزرٌّ هنا يوهم أنه
                  // يغيّر شيئاً بينما الدور يسبقه دائماً.
                  render: (r) =>
                    r.role === "ADMIN" ? (
                      <Badge tone="gray">معفى (إدارة)</Badge>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          gap: 6,
                          alignItems: "center",
                        }}
                      >
                        <Badge
                          tone={r.loginOtpExemptAt ? "warning" : "success"}
                        >
                          {r.loginOtpExemptAt ? "بلا رمز" : "مطلوب"}
                        </Badge>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === r.id}
                          onClick={() => toggleLoginOtpExempt(r)}
                        >
                          {r.loginOtpExemptAt ? "إعادة الرمز" : "إعفاء"}
                        </Button>
                      </div>
                    ),
                },
                {
                  key: "a",
                  header: "إدارة الحساب",
                  render: (r) => (
                    <details className="admin-account-actions">
                      <summary>إجراءات الحساب</summary>
                      <div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busyId === r.id}
                        onClick={() => toggleStatus(r)}
                      >
                        {r.status === "ACTIVE" ? "تعليق" : "تفعيل"}
                      </Button>
                      {r.totpEnabled ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === r.id}
                          onClick={() => resetTotp(r)}
                        >
                          إعادة ضبط التحقق بخطوتين
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busyId === r.id}
                        onClick={() => removeUser(r)}
                      >
                        حذف
                      </Button>
                      </div>
                    </details>
                  ),
                },
              ]}
              rows={data.items}
            />
            {!data.items.length ? (
              <AdminEmpty
                text={
                  query
                    ? "لا يوجد مستخدمون يطابقون البحث."
                    : "لا يوجد مستخدمون بهذا التصنيف."
                }
              />
            ) : null}
            {data.total > PAGE_SIZE ? (
              <nav
                aria-label="صفحات المستخدمين"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 12,
                  alignItems: "center",
                  marginTop: 16,
                }}
              >
                <Button
                  variant="ghost"
                  disabled={shownPage <= 1}
                  onClick={() => setPage(Math.max(1, shownPage - 1))}
                >
                  السابق
                </Button>
                <span>
                  صفحة {formatArNumber(shownPage)} من{" "}
                  {formatArNumber(totalPages)}
                </span>
                <Button
                  variant="ghost"
                  disabled={shownPage >= totalPages}
                  onClick={() => setPage(Math.min(totalPages, shownPage + 1))}
                >
                  التالي
                </Button>
              </nav>
            ) : null}
          </>
        )}
      </DashboardResourceState>
    </Container>
  );
}
