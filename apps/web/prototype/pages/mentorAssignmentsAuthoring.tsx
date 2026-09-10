import { useState, type FormEvent } from "react";
import { ClipboardList, FolderKanban, Plus } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../components/InputField/InputField";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
} from "../lib/backendClient";
import {
  assignmentPayload,
  draftForAssignment,
  type ManagedAssignment,
} from "../lib/assignmentDraft";
import { formatBootcampDateTime } from "../lib/bootcamps";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import "./mentor-assignments-authoring.css";

type MentorBootcamp = { course: { id: string; title: string } };

export function MentorAssignmentsAuthoring() {
  const courses = useBackendResource<MentorBootcamp[]>({
    path: "/courses/bootcamps/mentor/list",
    initial: [],
    isEmpty: (items) => items.length === 0,
    errorMessage: "تعذّر تحميل معسكراتك.",
  });
  const [selectedId, setSelectedId] = useState("");
  const courseId = courses.data.some((item) => item.course.id === selectedId)
    ? selectedId
    : (courses.data[0]?.course.id ?? "");
  return (
    <section className="mentor-work" aria-labelledby="mentor-work-title">
      <header className="mentor-work__heading">
        <div>
          <p className="mentor-work__eyebrow">التطبيق يصنع الفرق</p>
          <h2 id="mentor-work-title">واجبات ومشاريع المعسكر</h2>
          <p>حدّد للطالب ما سينفّذه، وما سيسلّمه، وكيف ستقيّم عمله.</p>
        </div>
        <FolderKanban size={32} aria-hidden="true" />
      </header>
      <DashboardResourceState
        state={courses}
        onRetry={courses.retry}
        emptyTitle="لا توجد معسكرات مسندة إليك"
      >
        {(items) => (
          <>
            <SelectField
              id="work-course"
              label="المعسكر"
              value={courseId}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {items.map(({ course }) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </SelectField>
            {courseId ? (
              <CourseWorkEditor key={courseId} courseId={courseId} />
            ) : null}
          </>
        )}
      </DashboardResourceState>
    </section>
  );
}

function CourseWorkEditor({ courseId }: { courseId: string }) {
  const work = useBackendResource<ManagedAssignment[]>({
    path: `/assignments?courseId=${courseId}`,
    initial: [],
    isEmpty: (items) => items.length === 0,
    errorMessage: "تعذّر تحميل واجبات ومشاريع المعسكر.",
  });
  const [editing, setEditing] = useState<ManagedAssignment | "new" | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  async function remove(item: ManagedAssignment) {
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      await backendDelete(`/assignments/${item.id}`);
      setDeleting(null);
      setNotice(`تم حذف «${item.title}».`);
      work.retry();
    } catch (cause) {
      setError(backendErrorMessage(cause, "تعذّر حذف المهمة."));
    } finally {
      setBusyId(null);
    }
  }
  return (
    <div className="mentor-work__body">
      <div className="mentor-work__toolbar">
        <span>مشروع ختامي أو تطبيق قصير بعد كل وحدة</span>
        <Button
          variant="primary"
          size="sm"
          disabled={editing !== null}
          onClick={() => {
            setEditing("new");
            setNotice("");
          }}
        >
          <Plus size={16} aria-hidden="true" /> إضافة مهمة
        </Button>
      </div>
      {notice ? (
        <p role="status" className="mentor-work__notice">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mentor-work__error">
          {error}
        </p>
      ) : null}
      {editing ? (
        <AssignmentForm
          key={editing === "new" ? "new" : editing.id}
          courseId={courseId}
          item={editing === "new" ? undefined : editing}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNotice("تم حفظ المهمة وأصبحت متاحة للمشتركين.");
            work.retry();
          }}
        />
      ) : null}
      <DashboardResourceState
        state={work}
        onRetry={work.retry}
        emptyTitle="ابدأ بأول مهمة لمعسكرك"
        emptyDescription="أضف واجبًا لتثبيت المهارة، أو مشروعًا يجمع ما تعلّمه الطالب."
      >
        {(items) => (
          <ul className="mentor-work__list">
            {items.map((item) => (
              <li key={item.id}>
                <div className="mentor-work__item-icon" aria-hidden="true">
                  {item.kind === "PROJECT" ? (
                    <FolderKanban size={22} />
                  ) : (
                    <ClipboardList size={22} />
                  )}
                </div>
                <div className="mentor-work__item-copy">
                  <h3>{item.title}</h3>
                  <div className="mentor-work__meta">
                    <Badge tone="brand">
                      {item.kind === "PROJECT" ? "مشروع" : "واجب"}
                    </Badge>
                    {item.isRequired ? (
                      <Badge tone="warning">تسليم مطلوب للشهادة</Badge>
                    ) : (
                      <Badge tone="gray">اختياري</Badge>
                    )}
                    <span>{formatArNumber(item.maxScore)} درجة</span>
                    {item.dueAt ? (
                      <time dateTime={item.dueAt}>
                        {formatBootcampDateTime(item.dueAt)} بتوقيت الرياض
                      </time>
                    ) : (
                      <span>بدون موعد نهائي</span>
                    )}
                    {item._count ? (
                      <span>
                        {item._count.submissions
                          ? `${formatArNumber(item._count.submissions)} تسليم`
                          : "لا تسليمات بعد"}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="mentor-work__actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={editing !== null || busyId !== null}
                    onClick={() => {
                      setEditing(item);
                      setNotice("");
                    }}
                  >
                    تعديل
                  </Button>
                  {deleting === item.id ? (
                    <>
                      <span>حذف هذه المهمة؟</span>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyId !== null}
                        onClick={() => void remove(item)}
                      >
                        {busyId === item.id ? "جارٍ الحذف…" : "تأكيد الحذف"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId !== null}
                        onClick={() => setDeleting(null)}
                      >
                        إلغاء
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyId !== null || editing !== null}
                      onClick={() => setDeleting(item.id)}
                    >
                      حذف
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DashboardResourceState>
    </div>
  );
}

function AssignmentForm({
  courseId,
  item,
  onSaved,
  onCancel,
}: {
  courseId: string;
  item?: ManagedAssignment;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => draftForAssignment(item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof draft>(
    key: K,
    value: (typeof draft)[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const payload = assignmentPayload(draft);
      if (item) await backendPatch(`/assignments/${item.id}`, payload);
      else await backendPost("/assignments", { courseId, ...payload });
      onSaved();
    } catch (cause) {
      setError(backendErrorMessage(cause, "تعذّر حفظ المهمة."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="mentor-work__form" onSubmit={submit}>
      <h3>{item ? "تعديل المهمة" : "مهمة جديدة"}</h3>
      <fieldset disabled={busy}>
        <div className="mentor-work__form-grid">
          <SelectField
            id="work-kind"
            label="نوع المهمة"
            value={draft.kind}
            onChange={(e) =>
              set("kind", e.target.value as "HOMEWORK" | "PROJECT")
            }
          >
            <option value="HOMEWORK">واجب</option>
            <option value="PROJECT">مشروع</option>
          </SelectField>
          <InputField
            id="work-title"
            label="العنوان"
            required
            minLength={2}
            maxLength={200}
            value={draft.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder={
              draft.kind === "PROJECT"
                ? "مثال: بناء موقع متكامل"
                : "مثال: تطبيق الوحدة الأولى"
            }
          />
        </div>
        <TextAreaField
          id="work-description"
          label="الفكرة والهدف"
          rows={3}
          maxLength={10000}
          value={draft.description}
          onChange={(e) => set("description", e.target.value)}
          placeholder="ماذا سيبني الطالب؟ وما المهارات التي سيطبّقها؟"
        />
        <TextAreaField
          id="work-requirements"
          label="المتطلبات وخطوات التنفيذ"
          rows={4}
          maxLength={10000}
          value={draft.requirements}
          onChange={(e) => set("requirements", e.target.value)}
          placeholder="اكتب المتطلبات والنطاق والأدوات المقترحة، كل نقطة في سطر."
        />
        <div className="mentor-work__form-grid">
          <TextAreaField
            id="work-deliverables"
            label="المخرجات المطلوب تسليمها"
            rows={4}
            maxLength={10000}
            value={draft.deliverables}
            onChange={(e) => set("deliverables", e.target.value)}
            placeholder="مثال: رابط المستودع، رابط العرض، شرح قراراتك."
          />
          <TextAreaField
            id="work-rubric"
            label="معايير التقييم"
            rows={4}
            maxLength={10000}
            value={draft.rubric}
            onChange={(e) => set("rubric", e.target.value)}
            placeholder="مثال: صحة التنفيذ ٥٠٪، جودة التجربة ٣٠٪، توثيق العمل ٢٠٪."
          />
          <InputField
            id="work-score"
            label="الدرجة النهائية"
            type="number"
            required
            min={1}
            max={1000}
            step={1}
            value={draft.maxScore}
            onChange={(e) => set("maxScore", e.target.value)}
          />
          <InputField
            id="work-due"
            label="موعد التسليم (اختياري)"
            type="datetime-local"
            value={draft.dueAt}
            onChange={(e) => set("dueAt", e.target.value)}
            hint="بتوقيت جهازك. يظهر التأخير للطالب مع بقاء التسليم متاحًا."
          />
        </div>
        <label className="mentor-work__required">
          <input
            type="checkbox"
            checked={draft.isRequired}
            onChange={(e) => set("isRequired", e.target.checked)}
          />
          <span>
            تسليم هذه المهمة مطلوب قبل إصدار الشهادة
            <small>العمل المعاد للتعديل يحتاج إلى إعادة تسليم.</small>
          </span>
        </label>
        {error ? (
          <p role="alert" className="mentor-work__error">
            {error}
          </p>
        ) : null}
        <div className="mentor-work__actions">
          <Button type="submit" variant="primary">
            {busy ? "جارٍ الحفظ…" : "حفظ المهمة"}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            إلغاء
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
