import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { backendGet, backendPost, backendPut } from "../lib/backendClient";
import "./network-live.css";

type Template = {
  id: string;
  version: string;
  digest: string;
  title: string;
  description: string;
  objectives: string[];
  nodes: { id: string; role: "L2" | "L3" }[];
  links: [string, string][];
};
type Lab = {
  id: string;
  title: string;
  description: string;
  courseId?: string;
  trackId?: string;
  mentorIds?: string[];
  published?: boolean;
  revision?: number;
  template?: Template;
};
type Attempt = {
  id: string;
  userId: string;
  state: string;
  expiresAt: string;
  score?: number | null;
  passed?: boolean | null;
  createdAt: string;
  template: Template;
};
type Options = {
  courses: { id: string; title: string }[];
  tracks: { id: string; title: string }[];
  mentors: { id: string; fullName: string }[];
  templates: Template[];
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
  const template = attempt.template;
  const graphNodes = [...template.nodes];
  if (
    graphNodes.length === 3 &&
    graphNodes.filter((n) => n.role === "L2").length === 1
  ) {
    const firstRouter = graphNodes.find((n) => n.role === "L3");
    const rank = (n: Template["nodes"][number]) =>
      n.role === "L2" ? 1 : n.id === firstRouter?.id ? 0 : 2;
    graphNodes.sort((a, b) => rank(a) - rank(b));
  }
  const [node, setNode] = useState(
    template.nodes.find((n) => n.role === "L2")?.id ??
      template.nodes[0]?.id ??
      "",
  );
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
        <h2>
          {template.title} <small>v{template.version}</small>
        </h2>
        <span>
          تنتهي الجلسة {new Date(attempt.expiresAt).toLocaleTimeString("ar-SA")}
        </span>
      </div>
      <p>{template.description}</p>
      <ul>
        {template.objectives.map((objective, i) => (
          <li key={i}>{objective}</li>
        ))}
      </ul>
      <div className="nl-graph" dir="ltr">
        <svg
          viewBox={`0 0 540 ${Math.ceil(template.nodes.length / 3) * 130 + 10}`}
          aria-label="توبولوجي اللاب"
        >
          {template.links.map(([a, b], i) => {
            const x = graphNodes.findIndex((n) => n.id === a.split(":")[0]);
            const y = graphNodes.findIndex((n) => n.id === b.split(":")[0]);
            if (x < 0 || y < 0) return null;
            return (
              <line
                key={i}
                x1={90 + (x % 3) * 180}
                y1={65 + Math.floor(x / 3) * 130}
                x2={90 + (y % 3) * 180}
                y2={65 + Math.floor(y / 3) * 130}
                stroke="#5993a7"
                strokeWidth="2"
              />
            );
          })}
          {graphNodes.map((item, i) => (
            <g
              key={item.id}
              transform={`translate(${30 + (i % 3) * 180},${25 + Math.floor(i / 3) * 130})`}
              role="button"
              tabIndex={busy ? -1 : 0}
              aria-label={`فتح طرفية ${item.id}`}
              aria-pressed={node === item.id}
              onClick={() => {
                if (!busy) setNode(item.id);
              }}
              onKeyDown={(e) => {
                if (!busy && ["Enter", " "].includes(e.key)) {
                  e.preventDefault();
                  setNode(item.id);
                }
              }}
            >
              <rect
                width="120"
                height="80"
                rx="12"
                fill={node === item.id ? "#e5f6fb" : "#fff"}
                stroke={node === item.id ? "#1686a4" : "#9eb5cc"}
                strokeWidth="2"
              />
              <text
                x="60"
                y="34"
                textAnchor="middle"
                fill="#173a54"
                fontSize="16"
                fontWeight="bold"
              >
                {item.id}
              </text>
              <text
                x="60"
                y="59"
                textAnchor="middle"
                fill="#466576"
                fontSize="12"
              >
                Cisco IOL {item.role}
              </text>
            </g>
          ))}
        </svg>
        <div className="nl-link-list">
          {template.links.map(([a, b], i) => (
            <small key={i}>
              {a} ↔ {b}
            </small>
          ))}
        </div>
      </div>
      <p className="nl-hint">
        اضغط الجهاز لفتح طرفيته. الأوامر المتاحة وشروط التقييم تتبع إصدار هذا
        التمرين.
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
  const [openAttempts, setOpenAttempts] = useState<Attempt[]>([]);
  const [options, setOptions] = useState<Options>({
    courses: [],
    tracks: [],
    mentors: [],
    templates: [],
  });
  const [scope, setScope] = useState("");
  const [templateKey, setTemplateKey] = useState("");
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
    setOpenAttempts(await backendGet<Attempt[]>(`${api}/attempts`));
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
  useEffect(() => {
    backendGet<Attempt[]>(`${api}/attempts`)
      .then(setOpenAttempts)
      .catch(() => {});
  }, []);
  const filtered = labs.filter(
    (lab) => !params.get("courseId") || lab.courseId === params.get("courseId"),
  );
  return (
    <main className="nl-page" dir="rtl">
      <header>
        <span className="nl-kicker">CISCO IOL · مختبرات الشبكات</span>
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
      {!!openAttempts.length && !attempt && (
        <section className="nl-empty">
          <h2>محاولاتك المفتوحة</h2>
          {openAttempts.map((item) => (
            <div key={item.id} className="nl-actions">
              <span>
                {item.template?.title ?? "محاولة سابقة"} · {item.state}
              </span>
              <button
                disabled={busy || item.state !== "running" || !item.template}
                onClick={() => setAttempt(item)}
              >
                استئناف المحاولة
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  void perform(() =>
                    backendPost(`${api}/attempts/${item.id}/action`, {
                      action: "stop",
                    }),
                  )
                }
              >
                إنهاء وتحرير الأجهزة
              </button>
            </div>
          ))}
        </section>
      )}
      {admin && (
        <form
          className="nl-create"
          onSubmit={(e) => {
            e.preventDefault();
            void perform(async () => {
              const [kind, id] = scope.split(":");
              const template = options.templates.find(
                (t) => `${t.id}@${t.version}` === templateKey,
              );
              if (!template) throw new Error("اختر إصدار التمرين من VPS");
              await backendPost(`${api}/labs`, {
                title,
                description,
                ...(kind === "course" ? { courseId: id } : { trackId: id }),
                mentorIds: mentors,
                templateId: template.id,
                templateVersion: template.version,
              });
            });
          }}
        >
          <h2>إتاحة التمرين وإسناد المرشد</h2>
          <label>
            التمرين وإصداره من VPS
            <select
              required
              value={templateKey}
              onChange={(e) => {
                setTemplateKey(e.target.value);
                const template = options.templates.find(
                  (t) => `${t.id}@${t.version}` === e.target.value,
                );
                if (template) {
                  setTitle(template.title);
                  setDescription(template.description);
                }
              }}
            >
              <option value="">اختر إصدارًا من الكتالوج</option>
              {options.templates.map((t) => (
                <option
                  key={`${t.id}@${t.version}`}
                  value={`${t.id}@${t.version}`}
                >
                  {t.title} · v{t.version}
                </option>
              ))}
            </select>
          </label>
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
          <button type="submit" disabled={busy || !scope || !templateKey}>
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
            {lab.template && (
              <small>
                الإصدار: v{lab.template.version}
                {staff && ` · ${lab.template.id}`}
              </small>
            )}
            {admin && (
              <label>
                تغيير إصدار التمرين (بعد إلغاء النشر)
                <select
                  value={
                    lab.template
                      ? `${lab.template.id}@${lab.template.version}`
                      : ""
                  }
                  disabled={busy || lab.published}
                  onChange={(e) => {
                    const template = options.templates.find(
                      (t) => `${t.id}@${t.version}` === e.target.value,
                    );
                    if (template)
                      void perform(() =>
                        backendPut(`${api}/labs/${lab.id}`, {
                          revision: lab.revision,
                          published: false,
                          templateId: template.id,
                          templateVersion: template.version,
                        }),
                      );
                  }}
                >
                  {!lab.template && <option value="">اختر إصدارًا</option>}
                  {options.templates.map((t) => (
                    <option
                      key={`${t.id}@${t.version}`}
                      value={`${t.id}@${t.version}`}
                    >
                      {t.title} · v{t.version}
                    </option>
                  ))}
                </select>
              </label>
            )}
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
          onClose={() => {
            setAttempt(undefined);
            void refresh().catch((e) => setError(message(e)));
          }}
        />
      )}
    </main>
  );
}
export const StudentNetworkLiveLabs = () => <NetworkLiveLabs />;
export const MentorNetworkLiveLabs = () => <NetworkLiveLabs staff />;
export const AdminNetworkLiveLabs = () => <NetworkLiveLabs staff admin />;
