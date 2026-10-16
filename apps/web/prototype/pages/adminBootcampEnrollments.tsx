import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import { InputField, SelectField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./admin-tables.css";

type Registration = {
  id: string;
  status: string;
  enrolledAt: string;
  hasAccess: boolean;
  accessExpired: boolean;
  student: { id: string; fullName: string; email: string };
  course: { id: string; title: string; deletedAt: string | null };
};
type EnrollmentPage = {
  items: Registration[];
  total: number;
  page: number;
  pageSize: number;
  courses: { id: string; title: string }[];
};
const EMPTY: EnrollmentPage = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 50,
  courses: [],
};

export function AdminBootcampEnrollments() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [courseId, setCourseId] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page) });
  if (query) params.set("q", query);
  if (courseId) params.set("courseId", courseId);
  const resource = useBackendResource<EnrollmentPage>({
    path: `/courses/bootcamps/admin/enrollments?${params}`,
    initial: EMPTY,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مسجّلي المعسكرات.",
  });
  const totalPages = Math.max(1, Math.ceil(resource.data.total / 50));
  return (
    <Container>
      <PageHeader title="مسجّلو المعسكرات" />
      <p>
        ابحث عن طالب لمعرفة المعسكرات المسجّل فيها وحالة تسجيله. يظهر صف لكل
        تسجيل.
      </p>
      <form
        className="admin-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(search.trim());
          setPage(1);
        }}
      >
        <InputField
          label="بحث باسم الطالب أو بريده"
          value={search}
          maxLength={200}
          onChange={(event) => setSearch(event.target.value)}
        />
        <SelectField
          label="المعسكر"
          value={courseId}
          onChange={(event) => {
            setCourseId(event.target.value);
            setPage(1);
          }}
        >
          <option value="">جميع المعسكرات</option>
          {resource.data.courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
          {courseId &&
          !resource.data.courses.some((course) => course.id === courseId) ? (
            <option value={courseId}>المعسكر المحدد</option>
          ) : null}
        </SelectField>
        <Button type="submit">بحث</Button>
        {search || query || courseId ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setSearch("");
              setQuery("");
              setCourseId("");
              setPage(1);
            }}
          >
            مسح الفلاتر
          </Button>
        ) : null}
      </form>
      <DashboardResourceState
        state={resource}
        onRetry={resource.retry}
        emptyTitle="لا توجد تسجيلات"
      >
        {(data) => (
          <>
            <p role="status">{formatArNumber(data.total)} تسجيل</p>
            {data.items.length ? (
              <Table
                rows={data.items}
                rowKey={(row) => row.id}
                columns={[
                  {
                    key: "name",
                    header: "اسم الطالب",
                    render: (row) => (
                      <Link to={`/admin/users/students/${row.student.id}`}>
                        {row.student.fullName}
                      </Link>
                    ),
                  },
                  {
                    key: "email",
                    header: "البريد الإلكتروني",
                    render: (row) => <span dir="ltr">{row.student.email}</span>,
                  },
                  {
                    key: "course",
                    header: "المعسكر",
                    render: (row) =>
                      row.course.deletedAt ? (
                        `${row.course.title} (محذوف)`
                      ) : (
                        <Link to={`/admin/bootcamps/${row.course.id}`}>
                          {row.course.title}
                        </Link>
                      ),
                  },
                  {
                    key: "status",
                    header: "حالة التسجيل",
                    render: (row) => (
                      <Badge tone={row.hasAccess ? "brand" : "gray"}>
                        {row.status === "CANCELLED"
                          ? "ملغي"
                          : row.course.deletedAt
                            ? "المعسكر محذوف"
                            : row.accessExpired || row.status === "EXPIRED"
                              ? "منتهي الوصول"
                              : row.hasAccess
                                ? row.status === "COMPLETED"
                                  ? "مكتمل — وصول فعّال"
                                  : "مسجّل — وصول فعّال"
                                : "وصول غير فعّال"}
                      </Badge>
                    ),
                  },
                  {
                    key: "date",
                    header: "تاريخ التسجيل",
                    render: (row) =>
                      new Date(row.enrolledAt).toLocaleDateString("ar-SA"),
                  },
                ]}
              />
            ) : (
              <p role="status">
                {query || courseId
                  ? "لا توجد تسجيلات تطابق البحث والفلاتر الحالية. جرّب اسماً آخر أو جميع المعسكرات."
                  : "لا يوجد طلاب مسجّلون في المعسكرات بعد."}
              </p>
            )}
            {data.total > data.pageSize ? (
              <nav
                className="admin-toolbar"
                aria-label="صفحات مسجّلي المعسكرات"
              >
                <Button
                  variant="ghost"
                  disabled={data.page <= 1}
                  onClick={() => setPage(data.page - 1)}
                >
                  السابق
                </Button>
                <span>
                  صفحة {formatArNumber(data.page)} من{" "}
                  {formatArNumber(totalPages)}
                </span>
                <Button
                  variant="ghost"
                  disabled={data.page >= totalPages}
                  onClick={() => setPage(data.page + 1)}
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
