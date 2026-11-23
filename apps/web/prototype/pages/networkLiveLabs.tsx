import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { backendGet, backendPost, backendPut } from "../lib/backendClient";
import "./network-live.css";

type Lab = {
  id: string;
  title: string;
  description: string;
  courseId?: string;
  trackId?: string;
  mentorIds?: string[];
  published?: boolean;
  revision?: number;
};
type Attempt = {
  id: string;
  userId: string;
  state: string;
  expiresAt: string;
  score?: number | null;
  passed?: boolean | null;
  createdAt: string;
};
type Options = {
  courses: { id: string; title: string }[];
  tracks: { id: string; title: string }[];
  mentors: { id: string; fullName: string }[];
};
const api = "/network-labs/live";
const message = (error: unknown) =>
  error instanceof Error ? error.message : "تعذّر إتمام الطلب";

function Console({
  attempt,
  onClose,
}: {
  attempt: Attempt;
  onClose: () => void;
}) {
  const [node, setNode] = useState("sw1");
  const [command, setCommand] = useState("show vlan brief");
  const [outputs, setOutputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<string>();
  const terminal = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (terminal.current)
      terminal.current.scrollTop = terminal.current.scrollHeight;
  }, [outputs, node]);
  async function action(action: string) {
    setBusy(true);
    setError("");
    try {
      const value = await backendPost<{
        output?: string;
        passed?: boolean;
        score?: number;
      }>(`${api}/attempts/${attempt.id}/action`, {
        action,
        ...(action === "command" ? { node, command } : {}),
      });
      if (action === "command") {
        setOutputs((previous) => ({
          ...previous,
          [node]: ((previous[node] ?? "") + "\n" + (value.output ?? "")).slice(
            -64000,
          ),
        }));
        setCommand("");
      }
      if (action === "submit")
        setResult(`${value.score}/100 — ${value.output}`);
      if (action === "reset") {
        setOutputs({});
        setResult(undefined);
      }
      if (action === "stop") onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="nl-console" aria-label="مساحة لاب Cisco">
      <div className="nl-heading">
        <h2>إصلاح اتصال VLAN 10</h2>
        <span>
          تنتهي الجلسة {new Date(attempt.expiresAt).toLocaleTimeString("ar-SA")}
        </span>
      </div>
      <p>
        الراوتران جاهزان بعنواني 10.250.10.1 و10.250.10.2. افحص السويتش، وضع
        منفذيه المتصلين بالراوترين في VLAN 10، ثم اختبر الاتصال واحفظ الإعدادات.
      </p>
      <div
        className="nl-topology"
        aria-label="r1 متصل بالسويتش sw1 المتصل بالراوتر r2"
      >
        {["r1", "sw1", "r2"].map((id, index) => (
          <div className="nl-topology-part" key={id}>
            {index > 0 && <span className="nl-wire">Ethernet0/{index}</span>}
            <button
              className={node === id ? "selected" : ""}
              disabled={busy}
              onClick={() => setNode(id)}
              aria-pressed={node === id}
            >
              <span aria-hidden="true">{id === "sw1" ? "▤" : "⬡"}</span>
              <strong>{id}</strong>
              <small>{id === "sw1" ? "Cisco IOL L2" : "Cisco IOL L3"}</small>
            </button>
          </div>
        ))}
      </div>
      <p className="nl-hint">
        اضغط الجهاز لفتح طرفيته. نطاق التجربة: show، ping، إعداد VLAN ومنافذ
        Ethernet0/1 وEthernet0/2، وحفظ الإعدادات.
      </p>
      <pre
        ref={terminal}
        className="nl-terminal"
        dir="ltr"
        aria-label={`مخرجات ${node}`}
      >
        {outputs[node] || `${node}: اكتب show version للتحقق من الجهاز الفعلي`}
      </pre>
      <form
        className="nl-command"
        onSubmit={(event) => {
          event.preventDefault();
          if (command.trim() && !busy) void action("command");
        }}
      >
        <label htmlFor="cisco-command">
          أمر على <bdi>{node}</bdi>
        </label>
        <input
          id="cisco-command"
          dir="ltr"
          value={command}
          maxLength={180}
          autoComplete="off"
          disabled={busy}
          onChange={(e) => setCommand(e.target.value)}
        />
        <button type="submit" disabled={busy || !command.trim()}>
          إرسال الأمر
        </button>
      </form>
      {error && (
        <p role="alert" className="nl-error">
          {error}
        </p>
      )}
      {result && (
        <p role="status" className="nl-result">
          {result}
        </p>
      )}
      <div className="nl-actions">
        <button disabled={busy} onClick={() => void action("submit")}>
          فحص الحل وتسليمه
        </button>
        <button
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                "إعادة هذه المحاولة إلى بداية التمرين؟ ستفقد إعداداتها الحالية.",
              )
            )
              void action("reset");
          }}
        >
          إعادة ضبط المحاولة
        </button>
        <button disabled={busy} onClick={() => void action("stop")}>
          إنهاء الجلسة وتحرير الأجهزة
        </button>
        {busy && <span role="status">جارٍ تنفيذ الطلب على Cisco…</span>}
      </div>
    </section>
  );
}

export function NetworkLiveLabs({
  staff = false,
  admin = false,
}: {
  staff?: boolean;
  admin?: boolean;
}) {
  const [params] = useSearchParams();
  const [labs, setLabs] = useState<Lab[]>([]);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<Attempt>();
  const [options, setOptions] = useState<Options>({
    courses: [],
    tracks: [],
    mentors: [],
  });
  const [scope, setScope] = useState("");
  const [mentors, setMentors] = useState<string[]>([]);
  const [title, setTitle] = useState("تمرين Cisco: إصلاح اتصال VLAN 10");
  const [description, setDescription] = useState(
    "افحص إعدادات السويتش وأصلح اتصال الراوترين باستخدام VLAN 10، ثم احفظ الإعدادات وسلّم الحل.",
  );
  const [reviews, setReviews] = useState<Attempt[]>();
  async function refresh() {
    const value = await backendGet<{ labs: Lab[]; ready: boolean }>(
      `${api}/labs`,
    );
    setLabs(value.labs);
    setReady(value.ready);
  }
  useEffect(() => {
    let active = true;
    Promise.all([
      backendGet<{ labs: Lab[]; ready: boolean }>(`${api}/labs`),
      admin ? backendGet<Options>(`${api}/options`) : Promise.resolve(null),
    ])
      .then(([value, data]) => {
        if (active) {
          setLabs(value.labs);
          setReady(value.ready);
          if (data) setOptions(data);
        }
      })
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [admin]);
  async function perform(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const filtered = labs.filter(
    (lab) => !params.get("courseId") || lab.courseId === params.get("courseId"),
  );
  return (
    <main className="nl-page" dir="rtl">
      <header>
        <span className="nl-kicker">CISCO IOL · تمرين تجريبي واحد</span>
        <h1>
          {staff ? "إدارة لابات الشبكات الفعلية" : "مختبر الشبكات الفعلي"}
        </h1>
        <p>
          {staff
            ? "إتاحة التمرين لمعسكر أو مسار إرشاد، وإسناد المرشدين ومراجعة نتائج الطلاب."
            : "أجهزة Cisco خاصة بمحاولتك، وتقييم من حالة الشبكة الفعلية."}
        </p>
      </header>
      {!loading && !ready && (
        <p role="status" className="nl-warning">
          اتصال مشغّل Cisco لم يُفعّل في هذه البيئة بعد. لن تبدأ أجهزة أو تظهر
          نتائج تجريبية.
        </p>
      )}
      {error && (
        <p className="nl-error" role="alert">
          {error}
        </p>
      )}
      {loading && <p role="status">جارٍ التحقق من الصلاحيات…</p>}
      {admin && (
        <form
          className="nl-create"
          onSubmit={(e) => {
            e.preventDefault();
            void perform(async () => {
              const [kind, id] = scope.split(":");
              await backendPost(`${api}/labs`, {
                title,
                description,
                ...(kind === "course" ? { courseId: id } : { trackId: id }),
                mentorIds: mentors,
              });
            });
          }}
        >
          <h2>إتاحة التمرين وإسناد المرشد</h2>
          <label>
            اسم التمرين
            <input
              value={title}
              maxLength={120}
              minLength={3}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            وصف الطالب
            <textarea
              value={description}
              required
              minLength={5}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label>
            المعسكر أو مسار الإرشاد
            <select
              required
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="">اختر جهة الإتاحة</option>
              <optgroup label="المعسكرات">
                {options.courses.map((c) => (
                  <option key={c.id} value={`course:${c.id}`}>
                    {c.title}
                  </option>
                ))}
              </optgroup>
              <optgroup label="إرشاد الشبكات">
                {options.tracks.map((t) => (
                  <option key={t.id} value={`track:${t.id}`}>
                    {t.title}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <label>
            المرشدون المسموح لهم بإدارة هذا اللاب
            <select
              multiple
              value={mentors}
              onChange={(e) =>
                setMentors(Array.from(e.target.selectedOptions, (o) => o.value))
              }
            >
              {options.mentors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy || !scope}>
            إنشاء مسودة التمرين
          </button>
        </form>
      )}
      <div className="nl-catalog">
        {filtered.map((lab) => (
          <article key={lab.id}>
            <small>
              {lab.courseId ? "معسكر" : "إرشاد شبكات"}
              {staff && (lab.published ? " · منشور" : " · مسودة")}
            </small>
            <h2>{lab.title}</h2>
            <p>{lab.description}</p>
            {admin && (
              <label>
                إسناد المرشدين
                <select
                  multiple
                  value={lab.mentorIds ?? []}
                  disabled={busy}
                  onChange={(e) => {
                    const mentorIds = Array.from(
                      e.target.selectedOptions,
                      (o) => o.value,
                    );
                    void perform(() =>
                      backendPut(`${api}/labs/${lab.id}`, {
                        revision: lab.revision,
                        published: lab.published,
                        mentorIds,
                      }),
                    );
                  }}
                >
                  {options.mentors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="nl-actions">
              <button
                disabled={busy || !ready || !!attempt}
                onClick={() =>
                  void perform(async () =>
                    setAttempt(
                      await backendPost<Attempt>(
                        `${api}/labs/${lab.id}/start`,
                        {},
                      ),
                    ),
                  )
                }
              >
                {staff ? "معاينة كطالب على Cisco" : "بدء اللاب أو استئنافه"}
              </button>
              {staff && (
                <>
                  <button
                    disabled={busy || (!ready && !lab.published)}
                    onClick={() =>
                      void perform(() =>
                        backendPut(`${api}/labs/${lab.id}`, {
                          revision: lab.revision,
                          published: !lab.published,
                        }),
                      )
                    }
                  >
                    {lab.published ? "إلغاء النشر" : "نشر للمشتركين"}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void perform(async () =>
                        setReviews(
                          await backendGet<Attempt[]>(
                            `${api}/labs/${lab.id}/attempts`,
                          ),
                        ),
                      )
                    }
                  >
                    نتائج الطلاب
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {!loading && !filtered.length && (
        <p className="nl-empty">
          {staff
            ? "لا توجد لابات مسندة إليك حاليًا. تُنشئ الإدارة التمرين وتحدد المعسكر أو مسار الإرشاد والمرشدين."
            : "لا توجد لابات Cisco منشورة ضمن اشتراكاتك الحالية."}
        </p>
      )}
      {busy && (
        <p role="status">
          جارٍ تنفيذ الطلب؛ تشغيل الأجهزة قد يستغرق نحو دقيقة…
        </p>
      )}
      {reviews && (
        <section>
          <h2>نتائج الطلاب</h2>
          {!reviews.length ? (
            <p>لم يبدأ أي طالب هذا التمرين بعد.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>معرّف الطالب</th>
                  <th>الحالة</th>
                  <th>الدرجة</th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <bdi>{r.userId}</bdi>
                    </td>
                    <td>{r.state}</td>
                    <td>{r.score ?? "لم يسلّم"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {attempt && (
        <Console
          key={attempt.id}
          attempt={attempt}
          onClose={() => setAttempt(undefined)}
        />
      )}
    </main>
  );
}
export const StudentNetworkLiveLabs = () => <NetworkLiveLabs />;
export const MentorNetworkLiveLabs = () => <NetworkLiveLabs staff />;
export const AdminNetworkLiveLabs = () => <NetworkLiveLabs staff admin />;
