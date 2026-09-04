import { useMemo, useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { rateTone } from "../lib/bootcampPerformance";
import { datedFileName, downloadCsv } from "../lib/csv";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";

/**
 * مقارنة المعسكرات والمرشدين — تُجيب «أيّ معسكر يستحقّ التكرار؟».
 *
 * صفٌّ لكل معسكر بأرقامه الخمسة (إشغال، إيراد، حضور، إتمام، استرداد)، وجدولٌ
 * للمرشدين مجمّعاً من الصفوف نفسها. الأرقام كلها من الخادم — لا حساب هنا كي
 * لا يفترق رقم الصفحة عن رقم صفحة المعسكر الواحد.
 */

type BootcampRow = {
  id: string;
  title: string;
  slug: string;
  status: string;
  startsAt: string | null;
  availability: { state: string; enrollmentOpen: boolean };
  mentor: { id: string; fullName: string } | null;
  seatsTaken: number;
  seats: number | null;
  occupancyRate: number | null;
  revenue: number;
  refunded: number;
  refundRate: number;
  attendanceRate: number;
  completionRate: number;
  certificatesIssued: number;
};

type MentorRow = {
  id: string;
  fullName: string;
  bootcamps: number;
  students: number;
  revenue: number;
  attendanceRate: number;
  closedRate: number;
  recordedRate: number;
};

type Performance = { bootcamps: BootcampRow[]; mentors: MentorRow[] };

const EMPTY: Performance = { bootcamps: [], mentors: [] };

const STATE_LABELS: Record<string, string> = {
  UNSCHEDULED: "بلا مواعيد",
  AVAILABLE: "متاح",
  UPCOMING: "قادم",
  RUNNING: "جارٍ",
  ENDED: "منتهٍ",
};

/** أعمدة الترتيب — كلها عددية، فالمقارنة واحدة. */
type SortKey =
  | "revenue"
  | "seatsTaken"
  | "occupancyRate"
  | "attendanceRate"
  | "completionRate"
  | "refundRate";

const SORTS: Array<[SortKey, string]> = [
  ["revenue", "الإيراد"],
  ["seatsTaken", "المسجّلون"],
  ["occupancyRate", "الإشغال"],
  ["attendanceRate", "الحضور"],
  ["completionRate", "الإتمام"],
  ["refundRate", "الاسترداد"],
];

export function AdminBootcampPerformance() {
  const performance = useBackendResource<Performance>({
    path: "/courses/bootcamps/admin/performance",
    initial: EMPTY,
    isEmpty: (data) => data.bootcamps.length === 0,
    errorMessage: "تعذّر تحميل أداء المعسكرات.",
  });
  const [sort, setSort] = useState<SortKey>("revenue");

  const sorted = useMemo(() => {
    // النسخ قبل الترتيب: `sort` تُبدّل المصفوفة في مكانها، والبيانات مشتركة.
    return [...performance.data.bootcamps].sort(
      (a, b) => (b[sort] ?? -1) - (a[sort] ?? -1),
    );
  }, [performance.data.bootcamps, sort]);

  function exportBootcamps() {
    downloadCsv(
      datedFileName("etra-bootcamps-performance"),
      [
        "المعسكر",
        "الحالة",
        "المرشد",
        "المسجّلون",
        "المقاعد",
        "الإشغال",
        "الإيراد",
        "المستردّ",
        "نسبة الاسترداد",
        "الحضور",
        "الإتمام",
        "الشهادات",
      ],
      sorted.map((row) => [
        row.title,
        STATE_LABELS[row.availability.state] ?? row.availability.state,
        row.mentor?.fullName ?? "",
        row.seatsTaken,
        row.seats ?? "بلا حدّ",
        row.occupancyRate ?? "—",
        row.revenue,
        row.refunded,
        row.refundRate,
        row.attendanceRate,
        row.completionRate,
        row.certificatesIssued,
      ]),
    );
  }

  function exportMentors() {
    downloadCsv(
      datedFileName("etra-mentors-performance"),
      ["المرشد", "المعسكرات", "الطلاب", "الإيراد", "الحضور", "إنهاء الجلسات", "رفع التسجيلات"],
      performance.data.mentors.map((row) => [
        row.fullName,
        row.bootcamps,
        row.students,
        row.revenue,
        row.attendanceRate,
        row.closedRate,
        row.recordedRate,
      ]),
    );
  }

  return (
    <Container>
      <PageHeader
        title="أداء المعسكرات"
        meta="مقارنة كل معسكر بأرقامه، وكل مرشد بالتزامه."
        actions={
          <Button size="sm" variant="ghost" to="/admin/bootcamps">
            إدارة المعسكرات
          </Button>
        }
      />

      <Card className="admin-card">
        <DashboardResourceState
          state={performance}
          onRetry={performance.retry}
          emptyTitle="لا معسكرات بعد"
          emptyDescription="أنشئ معسكراً أولاً، ثم تظهر أرقامه هنا."
        >
          {() => (
            <>
              <div className="admin-toolbar">
                <div className="admin-filter-row">
                  <span className="admin-toolbar__count">الترتيب حسب:</span>
                  {SORTS.map(([key, label]) => (
                    <Button
                      key={key}
                      size="sm"
                      variant={sort === key ? "primary" : "ghost"}
                      onClick={() => setSort(key)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <Button size="sm" variant="ghost" onClick={exportBootcamps}>
                  تصدير CSV
                </Button>
              </div>

              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th scope="col">المعسكر</th>
                      <th scope="col">الحالة</th>
                      <th scope="col">المرشد</th>
                      <th scope="col">الإشغال</th>
                      <th scope="col">الإيراد</th>
                      <th scope="col">الحضور</th>
                      <th scope="col">الإتمام</th>
                      <th scope="col">الاسترداد</th>
                      <th scope="col">الشهادات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">
                          <Button
                            size="sm"
                            variant="ghost"
                            to={`/admin/bootcamps/${row.id}`}
                          >
                            {row.title}
                          </Button>
                        </th>
                        <td>
                          <Badge tone={row.availability.enrollmentOpen ? "success" : "gray"}>
                            {STATE_LABELS[row.availability.state] ?? row.availability.state}
                          </Badge>
                        </td>
                        <td>{row.mentor?.fullName ?? "—"}</td>
                        <td>
                          {row.occupancyRate === null
                            ? `${formatArNumber(row.seatsTaken)} (بلا حدّ)`
                            : `${formatArNumber(row.seatsTaken)}/${formatArNumber(row.seats ?? 0)} — ${formatArNumber(row.occupancyRate)}٪`}
                        </td>
                        <td>
                          <SaudiRiyalAmount amount={row.revenue} />
                        </td>
                        <td>
                          <Badge tone={rateTone(row.attendanceRate)}>
                            {formatArNumber(row.attendanceRate)}٪
                          </Badge>
                        </td>
                        <td>{formatArNumber(row.completionRate)}٪</td>
                        <td>
                          {row.refundRate > 0 ? (
                            <span className="admin-pill--danger">
                              {formatArNumber(row.refundRate)}٪
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{formatArNumber(row.certificatesIssued)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </DashboardResourceState>
      </Card>

      <Card className="admin-card">
        <div className="admin-toolbar">
          <h2 className="etra-h4">المرشدون</h2>
          <Button size="sm" variant="ghost" onClick={exportMentors}>
            تصدير CSV
          </Button>
        </div>
        {performance.data.mentors.length === 0 ? (
          <p className="admin-empty-line" role="status">
            لا مرشد مسنَد إلى أي معسكر بعد.
          </p>
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">المرشد</th>
                  <th scope="col">المعسكرات</th>
                  <th scope="col">الطلاب</th>
                  <th scope="col">الإيراد</th>
                  <th scope="col">متوسط الحضور</th>
                  <th scope="col">إنهاء الجلسات</th>
                  <th scope="col">رفع التسجيلات</th>
                </tr>
              </thead>
              <tbody>
                {performance.data.mentors.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <Button
                        size="sm"
                        variant="ghost"
                        to={`/admin/users/mentors/${row.id}`}
                      >
                        {row.fullName}
                      </Button>
                    </th>
                    <td>{formatArNumber(row.bootcamps)}</td>
                    <td>{formatArNumber(row.students)}</td>
                    <td>
                      <SaudiRiyalAmount amount={row.revenue} />
                    </td>
                    <td>
                      <Badge tone={rateTone(row.attendanceRate)}>
                        {formatArNumber(row.attendanceRate)}٪
                      </Badge>
                    </td>
                    <td>{formatArNumber(row.closedRate)}٪</td>
                    <td>{formatArNumber(row.recordedRate)}٪</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Container>
  );
}
