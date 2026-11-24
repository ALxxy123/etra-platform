import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Clock3, Cpu, History, Network, Play, RotateCcw, Send, Square, Terminal, Users } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Logo } from "../components/Logo/Logo";
import { backendGet, backendPost, backendPut } from "../lib/backendClient";
import "./network-live.css";

type Template = {
  id: string;
  version: string;
  digest: string;
  title: string;
  description: string;
  objectives: string[];
  hints?: string[];
  nodes: { id: string; role: "L2" | "L3" }[];
  links: [string, string][];
};
type Lab = {
  id: string;
  title: string;
  description: string;
  courseId?: string | null;
  trackId?: string | null;
  scopeTitle?: string;
  mentorIds?: string[];
  published?: boolean;
  revision?: number;
  template?: Template;
};
type Attempt = {
  id: string;
  labId?: string;
  state: string;
  expiresAt: string;
  score?: number | null;
  passed?: boolean | null;
  createdAt?: string;
  template?: Template;
};
type Review = {
  id: string;
  studentName: string;
  state: string;
  score: number | null;
  passed: boolean | null;
  createdAt: string;
  commandCount: number;
};
type CommandRow = { node: string; command: string; outcome: string; createdAt: string };
type Options = {
  courses: { id: string; title: string; status: string; mentorId: string | null }[];
  tracks: { id: string; title: string }[];
  mentors: { id: string; fullName: string }[];
  templates: Template[];
  catalogError?: string;
};

const api = "/network-labs/live";
const POLL_MS = 4000;
const START_BUDGET_MS = 8 * 60_000;
const errorText = (error: unknown) => (error instanceof Error ? error.message : "تعذّر إتمام الطلب");
const key = (t: Pick<Template, "id" | "version">) => `${t.id}@${t.version}`;
const STATE: Record<string, { label: string; tone: "brand" | "success" | "warning" | "error" | "gray" | "info" }> = {
  starting: { label: "قيد التجهيز", tone: "info" },
  running: { label: "جارية", tone: "success" },
  error: { label: "تعذّر التشغيل", tone: "error" },
  stopped: { label: "منتهية", tone: "gray" },
  expired: { label: "انتهت المدة", tone: "gray" },
};
const stateOf = (state: string) => STATE[state] ?? { label: state, tone: "gray" as const };
const COURSE_STATUS: Record<string, string> = { DRAFT: "مسودة", PUBLISHED: "منشور", ARCHIVED: "مؤرشف" };
const dateText = (value: string) =>
  new Date(value).toLocaleString("ar-SA", { dateStyle: "medium", timeStyle: "short" });

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}
function countdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- topology

function Topology({ template, node, onSelect }: { template: Template; node: string; onSelect: (id: string) => void }) {
  const ordered = useMemo(() => {
    const nodes = [...template.nodes];
    // Classic router — switch — router line for the three-node exercises.
    if (nodes.length === 3 && nodes.filter((n) => n.role === "L2").length === 1) {
      const first = nodes.find((n) => n.role === "L3")?.id;
      const rank = (n: Template["nodes"][number]) => (n.role === "L2" ? 1 : n.id === first ? 0 : 2);
      nodes.sort((a, b) => rank(a) - rank(b));
    }
    return nodes;
  }, [template]);
  const at = (i: number) => ({ x: 90 + (i % 3) * 180, y: 60 + Math.floor(i / 3) * 130 });
  return (
    <svg
      className="nl-topology"
      viewBox={`0 0 540 ${Math.ceil(ordered.length / 3) * 130}`}
      role="group"
      aria-label="خريطة أجهزة التمرين"
      direction="ltr"
    >
      {template.links.map(([a, b], i) => {
        const x = ordered.findIndex((n) => n.id === a.split(":")[0]);
        const y = ordered.findIndex((n) => n.id === b.split(":")[0]);
        if (x < 0 || y < 0) return null;
        const [p, q] = [at(x), at(y)];
        return (
          <g key={i}>
            <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="nl-topology__link" />
            <text x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 + 20} className="nl-topology__port">
              {a.split(":")[1]?.replace("Ethernet", "e")} ↔ {b.split(":")[1]?.replace("Ethernet", "e")}
            </text>
          </g>
        );
      })}
      {ordered.map((item, i) => {
        const { x, y } = at(i);
        const active = item.id === node;
        return (
          <g
            key={item.id}
            transform={`translate(${x - 50},${y - 34})`}
            className={`nl-topology__node${active ? " is-active" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={`فتح طرفية ${item.id}`}
            aria-pressed={active}
            onClick={() => onSelect(item.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(item.id);
              }
            }}
          >
            <rect width="100" height="68" rx="16" />
            <text x="50" y="31" className="nl-topology__name">
              {item.id.toUpperCase()}
            </text>
            <text x="50" y="52" className="nl-topology__role">
              {item.role === "L2" ? "Switch · IOL L2" : "Router · IOL"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// --------------------------------------------------------------- workspace

function Workspace({ initial, onExit }: { initial: Attempt; onExit: () => void }) {
  const [attempt, setAttempt] = useState(initial);
  const template = attempt.template;
  const [node, setNode] = useState(
    () => template?.nodes.find((n) => n.role === "L2")?.id ?? template?.nodes[0]?.id ?? "",
  );
  const [command, setCommand] = useState("");
  const [outputs, setOutputs] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<string[]>([]);
  const [cursor, setCursor] = useState(-1);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ passed: boolean; text: string }>();
  const startedPolling = useRef(Date.now());
  const terminal = useRef<HTMLPreElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const live = attempt.state === "running" || attempt.state === "starting";
  const now = useNow(live);
  const remaining = new Date(attempt.expiresAt).getTime() - now;
  const expired = live && remaining <= 0;

  useEffect(() => {
    if (attempt.state !== "starting") return;
    startedPolling.current = Date.now();
    let alive = true;
    const timer = window.setInterval(() => {
      if (Date.now() - startedPolling.current > START_BUDGET_MS) {
        window.clearInterval(timer);
        setError("استغرق تجهيز الأجهزة وقتًا أطول من المعتاد. أنهِ الجلسة وابدأ من جديد.");
        return;
      }
      backendGet<Attempt>(`${api}/attempts/${attempt.id}`)
        .then((next) => {
          if (alive) setAttempt((prev) => ({ ...prev, ...next, template: next.template ?? prev.template }));
        })
        .catch((e) => {
          if (alive) setError(errorText(e));
        });
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [attempt.id, attempt.state]);
  useEffect(() => {
    if (terminal.current) terminal.current.scrollTop = terminal.current.scrollHeight;
  }, [outputs, node]);
  useEffect(() => {
    if (attempt.state === "running") input.current?.focus();
  }, [attempt.state, node]);

  async function run(action: "command" | "submit" | "reset" | "stop") {
    setBusy(action);
    setError("");
    try {
      if (action === "command") {
        const text = command.trim();
        const value = await backendPost<{ output?: string }>(`${api}/attempts/${attempt.id}/action`, {
          action,
          node,
          command: text,
        });
        setOutputs((prev) => ({ ...prev, [node]: ((prev[node] ?? "") + (value.output ?? "")).slice(-64000) }));
        setHistory((prev) => [...prev.filter((h) => h !== text), text].slice(-50));
        setCursor(-1);
        setCommand("");
      } else if (action === "submit") {
        const value = await backendPost<{ passed: boolean; score: number; output: string }>(
          `${api}/attempts/${attempt.id}/action`,
          { action },
        );
        setResult({ passed: value.passed, text: `${value.score}/100 — ${value.output}` });
      } else if (action === "reset") {
        const value = await backendPost<Attempt>(`${api}/attempts/${attempt.id}/action`, { action });
        setAttempt((prev) => ({ ...prev, ...value, template: prev.template }));
        setOutputs({});
        setResult(undefined);
      } else {
        await backendPost(`${api}/attempts/${attempt.id}/action`, { action });
        onExit();
      }
    } catch (e) {
      setError(errorText(e));
      if (action === "command") input.current?.focus();
    } finally {
      setBusy(undefined);
    }
  }
  function submitCommand(event: FormEvent) {
    event.preventDefault();
    if (command.trim() && !busy && attempt.state === "running" && !expired) void run("command");
  }

  if (!template)
    return (
      <section className="nl-workspace">
        <p role="alert" className="nl-alert is-error">تعذّر قراءة تعريف هذه المحاولة. أنهِها وابدأ من جديد.</p>
        <Button variant="secondary" onClick={() => void run("stop")}>إنهاء الجلسة</Button>
      </section>
    );

  const state = expired ? stateOf("expired") : stateOf(attempt.state);
  return (
    <section className="nl-workspace" aria-label="مساحة عمل لاب Cisco">
      <header className="nl-workspace__head">
        <div>
          <span className="nl-eyebrow">
            <Terminal size={14} aria-hidden /> مساحة العمل · v{template.version}
          </span>
          <h2>{template.title}</h2>
        </div>
        <div className="nl-workspace__status">
          <Badge tone={state.tone}>{state.label}</Badge>
          {live && !expired && (
            <span className={`nl-timer${remaining < 5 * 60_000 ? " is-low" : ""}`} aria-live="off">
              <Clock3 size={15} aria-hidden /> <bdi>{countdown(remaining)}</bdi>
              <span className="nl-sr">دقيقة متبقية</span>
            </span>
          )}
        </div>
      </header>

      {attempt.state === "starting" && !expired && (
        <div className="nl-boot" role="status">
          <div className="nl-boot__spinner" aria-hidden />
          <div>
            <strong>نجهّز أجهزة Cisco الخاصة بمحاولتك…</strong>
            <p>تُشغَّل {template.nodes.length} أجهزة على شبكة معزولة وتُؤمَّن بكلمة دخول خاصة. يستغرق ذلك عادة من دقيقة إلى ثلاث دقائق، ويمكنك ترك الصفحة والعودة.</p>
            <ol className="nl-boot__steps">
              <li>حجز الأجهزة</li>
              <li>تشغيل Cisco IOL</li>
              <li>تأمين الدخول</li>
              <li>جاهز للأوامر</li>
            </ol>
          </div>
        </div>
      )}
      {(attempt.state === "error" || attempt.state === "stopped" || expired || attempt.state === "expired") && (
        <p className="nl-alert is-error" role="alert">
          {attempt.state === "error"
            ? "تعذّر تشغيل الأجهزة لهذه المحاولة. أغلقها وابدأ محاولة جديدة؛ لن يُحتسب ذلك عليك."
            : "انتهت هذه الجلسة وحُرّرت أجهزتها. ابدأ محاولة جديدة للمتابعة."}
        </p>
      )}

      <div className="nl-workspace__grid">
        <aside className="nl-brief">
          <h3>المطلوب</h3>
          <p>{template.description}</p>
          {!!template.objectives.length && (
            <ol className="nl-brief__objectives">
              {template.objectives.map((objective, i) => (
                <li key={i}>{objective}</li>
              ))}
            </ol>
          )}
          <Topology template={template} node={node} onSelect={setNode} />
          {!!template.hints?.length && (
            <div className="nl-hints">
              <h3>أوامر مفيدة</h3>
              <div className="nl-hints__list" dir="ltr">
                {template.hints.map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    className="nl-chip"
                    onClick={() => {
                      setCommand(hint);
                      input.current?.focus();
                    }}
                  >
                    {hint}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        <div className="nl-console">
          <div className="nl-console__tabs" role="tablist" aria-label="أجهزة التمرين">
            {template.nodes.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={node === item.id}
                className={node === item.id ? "is-active" : ""}
                onClick={() => setNode(item.id)}
              >
                <Cpu size={14} aria-hidden /> {item.id.toUpperCase()}
                <small>{item.role === "L2" ? "Switch" : "Router"}</small>
              </button>
            ))}
          </div>
          <pre ref={terminal} className="nl-terminal" dir="ltr" aria-label={`مخرجات ${node}`} aria-live="polite">
            {outputs[node] || `ETRA Network Labs — ${node.toUpperCase()}\nاكتب show ip interface brief لفحص منافذ الجهاز، أو اختر أمرًا من القائمة.`}
          </pre>
          <form className="nl-prompt" onSubmit={submitCommand}>
            <label htmlFor="cisco-command" className="nl-sr">
              أمر على {node}
            </label>
            <span className="nl-prompt__host" dir="ltr" aria-hidden>
              {node}#
            </span>
            <input
              ref={input}
              id="cisco-command"
              aria-label={`أمر على ${node}`}
              dir="ltr"
              value={command}
              maxLength={180}
              autoComplete="off"
              spellCheck={false}
              placeholder="show vlan brief"
              disabled={attempt.state !== "running" || expired || busy === "reset"}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" && history.length) {
                  e.preventDefault();
                  const next = cursor < 0 ? history.length - 1 : Math.max(0, cursor - 1);
                  setCursor(next);
                  setCommand(history[next] ?? "");
                } else if (e.key === "ArrowDown" && cursor >= 0) {
                  e.preventDefault();
                  const next = cursor + 1;
                  setCursor(next >= history.length ? -1 : next);
                  setCommand(next >= history.length ? "" : (history[next] ?? ""));
                }
              }}
            />
            <Button
              type="submit"
              size="sm"
              disabled={!!busy || !command.trim() || attempt.state !== "running" || expired}
              aria-label="إرسال الأمر"
            >
              <Send size={15} aria-hidden /> إرسال
            </Button>
          </form>
          {busy === "command" && <p className="nl-muted" role="status">ينفّذ الجهاز الأمر…</p>}
          {error && (
            <p role="alert" className="nl-alert is-error">
              {error}
            </p>
          )}
          {result && (
            <p role="status" className={`nl-alert ${result.passed ? "is-success" : "is-warning"}`}>
              {result.text}
            </p>
          )}
          <div className="nl-workspace__actions">
            <Button
              disabled={!!busy || attempt.state !== "running" || expired}
              onClick={() => void run("submit")}
            >
              {busy === "submit" ? "يُقيَّم من الأجهزة…" : "فحص الحل وتسليمه"}
            </Button>
            <Button
              variant="secondary"
              disabled={!!busy || attempt.state !== "running" || expired}
              onClick={() => {
                if (window.confirm("إعادة هذه المحاولة إلى بداية التمرين؟ ستفقد إعداداتها الحالية."))
                  void run("reset");
              }}
            >
              <RotateCcw size={15} aria-hidden /> إعادة الضبط
            </Button>
            <Button variant="ghost" disabled={!!busy} onClick={() => void run("stop")}>
              <Square size={14} aria-hidden /> {live && !expired ? "إنهاء الجلسة وتحرير الأجهزة" : "إغلاق"}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

// -------------------------------------------------------------- admin bits

function MentorPicker({
  mentors,
  value,
  onChange,
  disabled,
}: {
  mentors: Options["mentors"];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  if (!mentors.length) return <p className="nl-muted">لا يوجد مرشدون فعالون بعد.</p>;
  return (
    <div className="nl-mentors" role="group" aria-label="المرشدون">
      {mentors.map((m) => (
        <label key={m.id} className="nl-check">
          <input
            type="checkbox"
            disabled={disabled}
            checked={value.includes(m.id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, m.id] : value.filter((id) => id !== m.id))
            }
          />
          <span>{m.fullName}</span>
        </label>
      ))}
    </div>
  );
}

function TemplateSelect({
  templates,
  value,
  onChange,
  disabled,
  id,
}: {
  templates: Template[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  id: string;
}) {
  return (
    <select id={id} required value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">اختر إصدارًا من الكتالوج</option>
      {templates.map((t) => (
        <option key={key(t)} value={key(t)}>
          {t.title} · v{t.version}
        </option>
      ))}
    </select>
  );
}

function CreateLab({ options, onCreated }: { options: Options; onCreated: () => Promise<void> }) {
  const [templateKey, setTemplateKey] = useState("");
  const [scope, setScope] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [mentors, setMentors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    const template = options.templates.find((t) => key(t) === templateKey);
    const [kind, id] = scope.split(":");
    if (!template || !id) return;
    setBusy(true);
    setError("");
    setDone("");
    try {
      await backendPost(`${api}/labs`, {
        title,
        description,
        ...(kind === "course" ? { courseId: id } : { trackId: id }),
        mentorIds: mentors,
        templateId: template.id,
        templateVersion: template.version,
      });
      setDone("أُنشئت مسودة اللاب. عاينها كطالب ثم انشرها للمشتركين.");
      setScope("");
      setMentors([]);
      await onCreated();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="nl-create" onSubmit={submit}>
      {options.catalogError && <p className="nl-alert is-warning">{options.catalogError}</p>}
      <div className="nl-field">
        <label htmlFor="nl-template">التمرين وإصداره</label>
        <TemplateSelect
          id="nl-template"
          templates={options.templates}
          value={templateKey}
          onChange={(value) => {
            setTemplateKey(value);
            const template = options.templates.find((t) => key(t) === value);
            if (template) {
              setTitle(template.title);
              setDescription(template.description);
            }
          }}
        />
      </div>
      <div className="nl-field">
        <label htmlFor="nl-scope">المعسكر أو مسار الإرشاد</label>
        <select
          id="nl-scope"
          required
          value={scope}
          onChange={(e) => {
            setScope(e.target.value);
            // The bootcamp's own mentor is the sensible default assignment.
            const course = options.courses.find((c) => `course:${c.id}` === e.target.value);
            if (course?.mentorId && options.mentors.some((m) => m.id === course.mentorId))
              setMentors((prev) => (prev.includes(course.mentorId!) ? prev : [...prev, course.mentorId!]));
          }}
        >
          <option value="">اختر جهة الإتاحة</option>
          <optgroup label="المعسكرات">
            {options.courses.map((c) => (
              <option key={c.id} value={`course:${c.id}`}>
                {c.title}
                {c.status !== "PUBLISHED" ? ` (${COURSE_STATUS[c.status] ?? c.status})` : ""}
              </option>
            ))}
          </optgroup>
          {!!options.tracks.length && (
            <optgroup label="مسارات إرشاد الشبكات">
              {options.tracks.map((t) => (
                <option key={t.id} value={`track:${t.id}`}>
                  {t.title}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div className="nl-field">
        <label htmlFor="nl-title">اسم اللاب كما يراه الطالب</label>
        <input id="nl-title" value={title} minLength={3} maxLength={120} required onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="nl-field nl-field--wide">
        <label htmlFor="nl-description">وصف الطالب</label>
        <textarea
          id="nl-description"
          value={description}
          minLength={5}
          maxLength={2000}
          required
          rows={3}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="nl-field nl-field--wide">
        <span className="nl-label">المرشدون المسموح لهم بإدارة اللاب ومراجعة نتائجه</span>
        <MentorPicker mentors={options.mentors} value={mentors} onChange={setMentors} />
      </div>
      <div className="nl-create__foot">
        {error && <p role="alert" className="nl-alert is-error">{error}</p>}
        {done && <p role="status" className="nl-alert is-success">{done}</p>}
        <Button type="submit" disabled={busy || !scope || !templateKey}>
          {busy ? "جارٍ الإنشاء…" : "إنشاء مسودة اللاب"}
        </Button>
      </div>
    </form>
  );
}

function LabEditor({ lab, options, onSaved }: { lab: Lab; options: Options; onSaved: () => Promise<void> }) {
  const [title, setTitle] = useState(lab.title);
  const [description, setDescription] = useState(lab.description);
  const [templateKey, setTemplateKey] = useState(lab.template ? key(lab.template) : "");
  const [mentors, setMentors] = useState(lab.mentorIds ?? []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const templateChanged = !!templateKey && templateKey !== (lab.template ? key(lab.template) : "");
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(undefined);
    try {
      const template = options.templates.find((t) => key(t) === templateKey);
      await backendPut(`${api}/labs/${lab.id}`, {
        revision: lab.revision,
        published: lab.published,
        title,
        description,
        mentorIds: mentors,
        ...(templateChanged && template ? { templateId: template.id, templateVersion: template.version } : {}),
      });
      setMessage({ ok: true, text: "حُفظت التعديلات." });
      await onSaved();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="nl-editor" onSubmit={save}>
      <div className="nl-field">
        <label htmlFor={`title-${lab.id}`}>اسم اللاب</label>
        <input id={`title-${lab.id}`} value={title} minLength={3} maxLength={120} required onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="nl-field">
        <label htmlFor={`version-${lab.id}`}>إصدار التمرين {lab.published ? "(ألغِ النشر لتغييره)" : ""}</label>
        <TemplateSelect
          id={`version-${lab.id}`}
          templates={options.templates}
          value={templateKey}
          disabled={lab.published || !options.templates.length}
          onChange={setTemplateKey}
        />
      </div>
      <div className="nl-field nl-field--wide">
        <label htmlFor={`desc-${lab.id}`}>وصف الطالب</label>
        <textarea id={`desc-${lab.id}`} rows={3} value={description} minLength={5} maxLength={2000} required onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="nl-field nl-field--wide">
        <span className="nl-label">المرشدون</span>
        <MentorPicker mentors={options.mentors} value={mentors} onChange={setMentors} disabled={busy} />
      </div>
      <div className="nl-create__foot">
        {message && (
          <p role={message.ok ? "status" : "alert"} className={`nl-alert ${message.ok ? "is-success" : "is-error"}`}>
            {message.text}
          </p>
        )}
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "جارٍ الحفظ…" : "حفظ التعديلات"}
        </Button>
      </div>
    </form>
  );
}

function Results({ lab, onClose }: { lab: Lab; onClose: () => void }) {
  const [rows, setRows] = useState<Review[]>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string>();
  const [commands, setCommands] = useState<Record<string, CommandRow[]>>({});
  useEffect(() => {
    backendGet<Review[]>(`${api}/labs/${lab.id}/attempts`)
      .then(setRows)
      .catch((e) => setError(errorText(e)));
  }, [lab.id]);
  async function toggle(id: string) {
    if (open === id) return setOpen(undefined);
    setOpen(id);
    if (!commands[id]) {
      try {
        const list = await backendGet<CommandRow[]>(`${api}/labs/${lab.id}/attempts/${id}/commands`);
        setCommands((prev) => ({ ...prev, [id]: list }));
      } catch (e) {
        setError(errorText(e));
      }
    }
  }
  const passed = rows?.filter((r) => r.passed).length ?? 0;
  const students = new Set(rows?.map((r) => r.studentName)).size;
  return (
    <section className="nl-results" aria-labelledby={`results-${lab.id}`}>
      <header className="nl-results__head">
        <div>
          <span className="nl-eyebrow"><Users size={14} aria-hidden /> نتائج الطلاب</span>
          <h2 id={`results-${lab.id}`}>{lab.title}</h2>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>إغلاق</Button>
      </header>
      {error && <p className="nl-alert is-error" role="alert">{error}</p>}
      {!rows && !error && <p className="nl-muted" role="status">جارٍ تحميل النتائج…</p>}
      {rows && !rows.length && <p className="nl-muted">لم يبدأ أي طالب هذا اللاب بعد.</p>}
      {rows && !!rows.length && (
        <>
          <div className="nl-stats">
            <div><strong>{rows.length}</strong><span>محاولة</span></div>
            <div><strong>{students}</strong><span>طالب</span></div>
            <div><strong>{passed}</strong><span>محاولة ناجحة</span></div>
          </div>
          <div className="nl-table-wrap">
            <table className="nl-table">
              <thead>
                <tr>
                  <th>الطالب</th>
                  <th>البداية</th>
                  <th>الحالة</th>
                  <th>النتيجة</th>
                  <th>الأوامر</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <ResultRow
                    key={r.id}
                    row={r}
                    open={open === r.id}
                    commands={commands[r.id]}
                    onToggle={() => void toggle(r.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function ResultRow({ row, open, commands, onToggle }: { row: Review; open: boolean; commands?: CommandRow[]; onToggle: () => void }) {
  const state = stateOf(row.state);
  return (
    <>
      <tr>
        <td><bdi>{row.studentName}</bdi></td>
        <td>{dateText(row.createdAt)}</td>
        <td><Badge tone={state.tone}>{state.label}</Badge></td>
        <td>
          {row.passed === null ? (
            <span className="nl-muted">لم يسلّم</span>
          ) : (
            <Badge tone={row.passed ? "success" : "warning"}>{row.score}/100</Badge>
          )}
        </td>
        <td>
          <button type="button" className="nl-link" onClick={onToggle} aria-expanded={open} disabled={!row.commandCount}>
            <History size={14} aria-hidden /> {row.commandCount}
          </button>
        </td>
      </tr>
      {open && (
        <tr className="nl-table__log">
          <td colSpan={5}>
            {!commands ? (
              <span className="nl-muted">جارٍ تحميل السجل…</span>
            ) : (
              <ol dir="ltr">
                {commands.map((c, i) => (
                  <li key={i} className={`is-${c.outcome}`}>
                    <time>{new Date(c.createdAt).toLocaleTimeString("en-GB")}</time>
                    <b>{c.node}#</b> {c.command}
                    {c.outcome !== "ok" && <em>{c.outcome === "rejected" ? "مرفوض" : "فشل"}</em>}
                  </li>
                ))}
              </ol>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

// -------------------------------------------------------------------- page

export function NetworkLiveLabs({ staff = false, admin = false }: { staff?: boolean; admin?: boolean }) {
  const [params] = useSearchParams();
  const courseFilter = params.get("courseId");
  const [labs, setLabs] = useState<Lab[]>([]);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string>();
  const [attempt, setAttempt] = useState<Attempt>();
  const [openAttempts, setOpenAttempts] = useState<Attempt[]>([]);
  const [options, setOptions] = useState<Options>({ courses: [], tracks: [], mentors: [], templates: [] });
  const [reviewing, setReviewing] = useState<Lab>();
  const workspace = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const [value, active] = await Promise.all([
      backendGet<{ labs: Lab[]; ready: boolean }>(`${api}/labs`),
      backendGet<Attempt[]>(`${api}/attempts`),
    ]);
    setLabs(value.labs);
    setReady(value.ready);
    setOpenAttempts(active);
  }, []);
  useEffect(() => {
    let alive = true;
    Promise.all([refresh(), admin ? backendGet<Options>(`${api}/options`).then(setOptions) : null])
      .catch((e) => {
        if (alive) setError(errorText(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [admin, refresh]);
  useEffect(() => {
    if (attempt) workspace.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [attempt?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function perform(id: string, work: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try {
      await work();
      await refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  }
  const labTitle = (id?: string) => labs.find((l) => l.id === id)?.title;
  const visible = labs.filter((lab) => !courseFilter || lab.courseId === courseFilter);
  const published = labs.filter((l) => l.published).length;

  return (
    <main className="nl-page" dir="rtl">
      <header className="nl-hero">
        <div className="nl-hero__brand">
          <Logo height={20} className="nl-hero__logo" />
          <span>مختبرات الشبكات</span>
        </div>
        <h1>{admin ? "لابات Cisco وصلاحياتها" : staff ? "لابات Cisco ونتائج طلابك" : "مختبر Cisco للشبكات"}</h1>
        <p>
          {staff
            ? "تمارين على أجهزة Cisco حقيقية تُتاح لمعسكر أو مسار إرشاد، مع إسناد المرشدين ومراجعة المحاولات وسجل الأوامر."
            : "أجهزة Cisco حقيقية خاصة بمحاولتك على شبكة معزولة، وتقييم مباشر من حالة الأجهزة لا من إجاباتك النصية."}
        </p>
        <div className="nl-hero__meta">
          <span className={`nl-dot${ready ? " is-on" : ""}`} aria-hidden />
          {loading ? "جارٍ التحقق…" : ready ? "المختبر متصل" : "المختبر غير مفعّل في هذه البيئة"}
          <span aria-hidden>·</span> Cisco IOL
          {staff && !loading && (
            <>
              <span aria-hidden>·</span> {labs.length} لاب، {published} منشور
            </>
          )}
        </div>
      </header>

      {!loading && !ready && (
        <p role="status" className="nl-alert is-warning">
          لم يُفعَّل اتصال مختبر Cisco في هذه البيئة بعد. لن تبدأ أجهزة ولن تظهر نتائج تجريبية.
        </p>
      )}
      {error && (
        <p className="nl-alert is-error" role="alert">
          {error}
        </p>
      )}

      <div ref={workspace}>
        {attempt && (
          <Workspace
            key={attempt.id}
            initial={attempt}
            onExit={() => {
              setAttempt(undefined);
              void refresh().catch((e) => setError(errorText(e)));
            }}
          />
        )}
      </div>

      {!attempt && !!openAttempts.length && (
        <section className="nl-open" aria-label="محاولاتك المفتوحة">
          {openAttempts.map((item) => {
            const state = stateOf(item.state);
            return (
              <div key={item.id} className="nl-open__row">
                <Play size={18} aria-hidden />
                <div>
                  <strong>{item.template?.title ?? labTitle(item.labId) ?? "محاولة مفتوحة"}</strong>
                  <span>
                    <Badge tone={state.tone}>{state.label}</Badge> تنتهي{" "}
                    {new Date(item.expiresAt).toLocaleTimeString("ar-SA", { timeStyle: "short" })}
                  </span>
                </div>
                <Button size="sm" disabled={!!busy || !item.template} onClick={() => setAttempt(item)}>
                  استئناف
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() =>
                    void perform(`stop-${item.id}`, () =>
                      backendPost(`${api}/attempts/${item.id}/action`, { action: "stop" }),
                    )
                  }
                >
                  إنهاء وتحرير الأجهزة
                </Button>
              </div>
            );
          })}
        </section>
      )}

      {admin && !loading && (
        <details className="nl-panel" open={!labs.length}>
          <summary>
            <Network size={18} aria-hidden /> إنشاء لاب جديد وإتاحته لمعسكر
          </summary>
          <CreateLab options={options} onCreated={refresh} />
        </details>
      )}

      {reviewing && <Results lab={reviewing} onClose={() => setReviewing(undefined)} />}

      {courseFilter && (
        <p className="nl-filter">
          تعرض لابات معسكر واحد. <Link to="?">عرض كل اللابات</Link>
        </p>
      )}

      {loading ? (
        <div className="nl-grid" aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} className="nl-card is-skeleton" />
          ))}
        </div>
      ) : visible.length ? (
        <div className="nl-grid">
          {visible.map((lab) => {
            const template = lab.template;
            return (
              <article key={lab.id} className="nl-card">
                <div className="nl-card__badges">
                  <Badge tone="brand">{lab.courseId ? "معسكر" : "إرشاد"}</Badge>
                  {staff && <Badge tone={lab.published ? "success" : "gray"}>{lab.published ? "منشور" : "مسودة"}</Badge>}
                </div>
                <h2>{lab.title}</h2>
                {lab.scopeTitle && <p className="nl-card__scope">{lab.scopeTitle}</p>}
                <p className="nl-card__desc">{lab.description}</p>
                {template && (
                  <ul className="nl-card__facts">
                    <li><Cpu size={14} aria-hidden /> {template.nodes.length} أجهزة Cisco</li>
                    <li><Clock3 size={14} aria-hidden /> 45 دقيقة لكل محاولة</li>
                    <li dir="ltr">v{template.version}</li>
                  </ul>
                )}
                <div className="nl-card__actions">
                  <Button
                    disabled={!!busy || !ready || !!attempt || !template}
                    onClick={() =>
                      void perform(`start-${lab.id}`, async () =>
                        setAttempt(await backendPost<Attempt>(`${api}/labs/${lab.id}/start`, {})),
                      )
                    }
                  >
                    <Play size={15} aria-hidden />{" "}
                    {busy === `start-${lab.id}` ? "جارٍ الحجز…" : staff ? "معاينة كطالب" : "ابدأ اللاب"}
                  </Button>
                  {staff && (
                    <>
                      <Button
                        variant="secondary"
                        disabled={!!busy || (!ready && !lab.published)}
                        onClick={() =>
                          void perform(`publish-${lab.id}`, () =>
                            backendPut(`${api}/labs/${lab.id}`, {
                              revision: lab.revision,
                              published: !lab.published,
                            }),
                          )
                        }
                      >
                        {lab.published ? "إلغاء النشر" : "نشر للمشتركين"}
                      </Button>
                      <Button variant="ghost" onClick={() => setReviewing(lab)}>
                        <Users size={15} aria-hidden /> النتائج
                      </Button>
                    </>
                  )}
                </div>
                {admin && (
                  <details className="nl-manage">
                    <summary>تعديل اللاب والمرشدين</summary>
                    <LabEditor key={`${lab.id}-${lab.revision}`} lab={lab} options={options} onSaved={refresh} />
                  </details>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="nl-empty">
          <Network size={30} strokeWidth={1.6} aria-hidden />
          <h2>{staff ? "لا توجد لابات بعد" : "لا توجد لابات متاحة لك الآن"}</h2>
          <p>
            {admin
              ? "أنشئ أول لاب من الكتالوج وأتحه لمعسكر الشبكات، ثم عاينه وانشره."
              : staff
                ? "تُنشئ إدارة إترا اللاب وتسندك إليه، فيظهر هنا مع نتائج طلابه."
                : "تظهر هنا لابات Cisco المنشورة للمعسكرات أو مسارات الإرشاد المسجّل فيها."}
          </p>
          {!staff && (
            <Button variant="secondary" to="/student/bootcamps">
              معسكراتي
            </Button>
          )}
        </div>
      )}
    </main>
  );
}
export const StudentNetworkLiveLabs = () => <NetworkLiveLabs />;
export const MentorNetworkLiveLabs = () => <NetworkLiveLabs staff />;
export const AdminNetworkLiveLabs = () => <NetworkLiveLabs staff admin />;
