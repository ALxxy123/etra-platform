import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LabEditor, NetworkSimulator } from "@etra/network-ui";
import {
  labDefinitionSchema,
  librarySchema,
  metadata,
  CLI_HELP,
  labTemplate,
  type LabDefinition,
  type ReferenceCommand,
  type SimulatorClient,
  type AttemptView,
  type CommandResponse,
  type Evaluation,
} from "@etra/network-core";
import {
  backendGet,
  backendPost,
  backendPut,
  backendErrorMessage,
} from "../lib/backendClient";

type Track = { id: string; title: string; slug: string };
type LabRow = {
  id: string;
  trackId: string;
  title: string;
  revision: number;
  version: number;
  publishedAt: string | null;
  draft?: LabDefinition;
  published?: LabDefinition | null;
};
type Library = {
  trackId: string;
  revision: number;
  commands: ReferenceCommand[];
};
type TestResult = {
  valid: boolean;
  baseline: Evaluation;
  evaluation: Evaluation;
  transcript: {
    deviceId: string;
    command: string;
    output: string;
    ok: boolean;
  }[];
};
function AssignmentPanel({ onAssigned }: { onAssigned: () => void }) {
  const [options, setOptions] = useState<{
    tracks: Track[];
    mentors: { id: string; fullName: string; email: string }[];
    assignments: { trackId: string; mentorId: string }[];
  }>({ tracks: [], mentors: [], assignments: [] });
  const [trackId, setTrackId] = useState(""),
    [mentorId, setMentorId] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const load = () =>
    backendGet<typeof options>("/network-labs/studio/assignment-options")
      .then(setOptions)
      .catch((e) => setError(backendErrorMessage(e, "تعذر تحميل الإسناد")));
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    setMentorId(
      options.assignments.find((a) => a.trackId === trackId)?.mentorId ?? "",
    );
  }, [trackId, options]);
  return (
    <section className="network-studio-card">
      <h3>إسناد مسؤولية مختبرات الشبكات</h3>
      <p className="network-studio-legend">
        لكل مسار شبكات مرشد مسؤول. استبداله أو سحب الإسناد يغيّر صلاحية التحرير
        والمعاينة فور الطلب التالي.
      </p>
      <div className="network-studio-assignment">
        <label>
          مسار إرشاد الشبكات
          <select value={trackId} onChange={(e) => setTrackId(e.target.value)}>
            <option value="">اختر المسار</option>
            {options.tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          المرشد المسؤول
          <select
            value={mentorId}
            onChange={(e) => setMentorId(e.target.value)}
          >
            <option value="">دون إسناد / سحب الإسناد</option>
            {options.mentors.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} · {m.email}
              </option>
            ))}
          </select>
        </label>
        <button
          className="network-studio-primary"
          disabled={!trackId || busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await backendPut(
                `/network-labs/studio/tracks/${trackId}/assignment`,
                { mentorId: mentorId || null },
              );
              await load();
              onAssigned();
            } catch (e) {
              setError(backendErrorMessage(e, "تعذر الإسناد"));
            } finally {
              setBusy(false);
            }
          }}
        >
          حفظ الإسناد
        </button>
      </div>
      {error && (
        <p role="alert" className="network-studio-error">
          {error}
        </p>
      )}
    </section>
  );
}
const exampleCommand = (): ReferenceCommand => ({
  id: "assignvlan",
  title: "تعيين VLAN للمنفذ",
  description: "أمر مركب ينفذ switchport access vlan على المنفذ المحدد.",
  syntax: "assign-vlan {vlan}",
  modes: ["interface"],
  devices: ["switch"],
  expansion: ["switchport access vlan {vlan}"],
});
function LibraryEditor({
  library,
  onSave,
  busy,
}: {
  library: Library;
  onSave: (commands: ReferenceCommand[]) => void;
  busy: boolean;
}) {
  const [command, setCommand] = useState<ReferenceCommand>(exampleCommand()),
    [error, setError] = useState("");
  const update = (patch: Partial<ReferenceCommand>) =>
    setCommand((c) => ({ ...c, ...patch }));
  return (
    <div className="network-studio-fields">
      <h3>مرجع أوامر مسار الشبكات</h3>
      <p>
        أضف أمرًا مركبًا أو عدّل أمرًا محفوظًا. تُنفذ التوسعة كعمليات حالة
        حقيقية؛ لا يقبل المرجع scripts أو ردودًا ثابتة.
      </p>
      {library.commands.map((c) => (
        <div className="network-studio-reference" key={c.id}>
          <strong>{c.title}</strong>
          <code dir="ltr">{c.syntax}</code>
          <p>{c.description}</p>
          <div className="network-studio-toolbar">
            <button
              onClick={() => {
                setCommand(structuredClone(c));
                setError("");
              }}
            >
              تعديل
            </button>
            <button
              disabled={busy}
              onClick={() =>
                onSave(library.commands.filter((x) => x.id !== c.id))
              }
            >
              إزالة من المرجع
            </button>
          </div>
        </div>
      ))}
      <div className="network-studio-grid">
        <label>
          معرف الأمر
          <input
            dir="ltr"
            value={command.id}
            onChange={(e) => update({ id: e.target.value })}
          />
        </label>
        <label>
          عنوان المرجع
          <input
            value={command.title}
            onChange={(e) => update({ title: e.target.value })}
          />
        </label>
      </div>
      <label>
        الصيغة · المتغيرات: vlan / interface / ip / mask / name
        <input
          dir="ltr"
          value={command.syntax}
          onChange={(e) => update({ syntax: e.target.value })}
        />
      </label>
      <label>
        الوصف
        <textarea
          value={command.description}
          onChange={(e) => update({ description: e.target.value })}
        />
      </label>
      <fieldset>
        <legend>أوضاع CLI المتاحة</legend>
        <div className="network-studio-checks">
          {(["user", "privileged", "config", "interface", "vlan"] as const).map(
            (mode) => (
              <label key={mode}>
                <input
                  type="checkbox"
                  checked={command.modes.includes(mode)}
                  onChange={(e) =>
                    update({
                      modes: e.target.checked
                        ? [...command.modes, mode]
                        : command.modes.filter((v) => v !== mode),
                    })
                  }
                />
                <bdi>{mode}</bdi>
              </label>
            ),
          )}
        </div>
      </fieldset>
      <fieldset>
        <legend>أنواع الأجهزة</legend>
        <div className="network-studio-checks">
          {(["pc", "switch", "router"] as const).map((kind) => (
            <label key={kind}>
              <input
                type="checkbox"
                checked={command.devices.includes(kind)}
                onChange={(e) =>
                  update({
                    devices: e.target.checked
                      ? [...command.devices, kind]
                      : command.devices.filter((v) => v !== kind),
                  })
                }
              />
              <bdi>{kind}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        عمليات التوسعة · أمر محرك في كل سطر
        <textarea
          dir="ltr"
          rows={6}
          className="network-studio-code"
          value={command.expansion.join("\n")}
          onChange={(e) => update({ expansion: e.target.value.split("\n") })}
        />
      </label>
      {error && (
        <p className="network-studio-error" role="alert">
          {error}
        </p>
      )}
      <div className="network-studio-toolbar">
        <button
          className="network-studio-primary"
          disabled={busy}
          onClick={() => {
            const commands = [
              ...library.commands.filter((c) => c.id !== command.id),
              command,
            ];
            const checked = librarySchema.safeParse(commands);
            if (!checked.success) {
              setError(checked.error.issues.map((i) => i.message).join("، "));
              return;
            }
            setError("");
            onSave(checked.data);
          }}
        >
          حفظ الأمر في المرجع
        </button>
        <button
          onClick={() => {
            setCommand({
              ...exampleCommand(),
              id: `command${library.commands.length + 1}`,
              syntax: "my-command {vlan}",
            });
            setError("");
          }}
        >
          أمر جديد
        </button>
      </div>
      <details>
        <summary>مرجع المحرك الأساسي ونطاق الأوامر</summary>
        <p>
          الاسم المركب لا يستبدل أمر IOS أساسيًا. المتغيرات كلمات ASCII منفصلة،
          والتوسعة محدودة إلى 12 عملية. العمليات تفشل كلها دون تغيير الحالة إذا
          فشلت عملية واحدة.
        </p>
        {Object.entries(CLI_HELP).map(([mode, commands]) => (
          <div key={mode}>
            <h4>
              <bdi>{mode}</bdi>
            </h4>
            <pre dir="ltr">{commands.join("\n")}</pre>
          </div>
        ))}
      </details>
    </div>
  );
}
function Preview({ row }: { row: LabRow & { draft: LabDefinition } }) {
  const client: SimulatorClient = useMemo(() => {
    const path = (id: string) => `/network-labs/studio/previews/${id}`;
    return {
      scenarios: async () => [metadata(row.draft, `lab:${row.id}`)],
      list: async () => [],
      create: () =>
        backendPost<AttemptView>(
          `/network-labs/studio/labs/${row.id}/preview`,
          { revision: row.revision },
        ),
      get: (id) => backendGet<AttemptView>(path(id)),
      command: (id, deviceId, command, revision) =>
        backendPost<CommandResponse>(`${path(id)}/commands`, {
          deviceId,
          command,
          revision,
        }),
      reset: (id, revision) =>
        backendPost<AttemptView>(`${path(id)}/reset`, { revision }),
      submit: (id, revision) =>
        backendPost<AttemptView>(`${path(id)}/submit`, { revision }),
      events: async () => [],
      verify: async (id) => ({
        attemptId: id,
        verified: false,
        status: "active",
      }),
    };
  }, [row]);
  return (
    <div className="network-studio-preview">
      <p className="network-studio-notice">
        معاينة خاصة بالمرشد. هذه المحاولات منفصلة عن نتائج الطلاب.
      </p>
      <NetworkSimulator client={client} />
    </div>
  );
}
export function NetworkLabStudio({ admin = false }: { admin?: boolean }) {
  const [params] = useSearchParams();
  const [tracks, setTracks] = useState<Track[]>([]),
    [trackId, setTrackId] = useState(params.get("trackId") ?? "");
  const [template, setTemplate] = useState<"vlan" | "trunk" | "shutdown">(
    "shutdown",
  );
  const [labs, setLabs] = useState<LabRow[]>([]),
    [row, setRow] = useState<LabRow>();
  const [definition, setDefinition] = useState<LabDefinition>(),
    [dirty, setDirty] = useState(false),
    [library, setLibrary] = useState<Library>({
      trackId: "",
      revision: 0,
      commands: [],
    });
  const [panel, setPanel] = useState<"labs" | "library" | "audit">("labs"),
    [audits, setAudits] = useState<
      { id: string; action: string; actorId: string; createdAt: string }[]
    >([]);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [test, setTest] = useState<TestResult>(),
    [preview, setPreview] = useState(false);
  const access = () =>
    backendGet<{ tracks: Track[] }>("/network-labs/studio/access")
      .then((a) => {
        setTracks(a.tracks);
        setTrackId((current) =>
          a.tracks.some((t) => t.id === current)
            ? current
            : (a.tracks[0]?.id ?? ""),
        );
      })
      .catch((e) =>
        setError(backendErrorMessage(e, "تعذر تحميل صلاحيات اللابات")),
      )
      .finally(() => setLoading(false));
  useEffect(() => {
    void access();
  }, []);
  const reload = async () => {
    if (!trackId) return;
    const [labs, library] = await Promise.all([
      backendGet<LabRow[]>(`/network-labs/studio/tracks/${trackId}/labs`),
      backendGet<Library>(`/network-labs/studio/tracks/${trackId}/library`),
    ]);
    setLabs(labs);
    setLibrary(library);
  };
  useEffect(() => {
    setRow(undefined);
    setDefinition(undefined);
    setPreview(false);
    setDirty(false);
    if (trackId)
      void reload().catch((e) =>
        setError(backendErrorMessage(e, "تعذر تحميل اللابات")),
      );
  }, [trackId]);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(backendErrorMessage(e, "تعذر إتمام العملية"));
    } finally {
      setBusy(false);
    }
  };
  const open = async (id: string) => {
    const next = await backendGet<LabRow & { draft: LabDefinition }>(
      `/network-labs/studio/labs/${id}`,
    );
    setRow(next);
    setDefinition(next.draft);
    setDirty(false);
    setTest(undefined);
    setPreview(false);
    setPanel("labs");
  };
  const save = async () => {
    if (!row || !definition) return;
    const parsed = labDefinitionSchema.safeParse(definition);
    if (!parsed.success)
      throw new Error(
        parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("، "),
      );
    const saved = await backendPut<LabRow & { draft: LabDefinition }>(
      `/network-labs/studio/labs/${row.id}`,
      { revision: row.revision, definition: parsed.data },
    );
    setRow(saved);
    setDefinition(saved.draft);
    setDirty(false);
    setPreview(false);
    await reload();
    setNotice(
      "حُفظت مسودة اللاب. النسخة المنشورة تبقى كما هي حتى النشر مجددًا.",
    );
  };
  return (
    <main className="network-studio" dir="rtl">
      <header className="network-studio-head">
        <div>
          <small>إترا / مساحة {admin ? "الإدارة" : "مرشد الشبكات"}</small>
          <h1>استوديو مختبرات الشبكات</h1>
          <p>صمّم تجربة تعلّم كاملة: سيناريو، توبولوجي، أوامر، وشروط نجاح.</p>
        </div>
        <div>
          <button
            aria-pressed={panel === "labs"}
            onClick={() => setPanel("labs")}
          >
            اللابات
          </button>
          <button
            aria-pressed={panel === "library"}
            disabled={!trackId}
            onClick={() => setPanel("library")}
          >
            مرجع الأوامر
          </button>
          <button
            disabled={!trackId}
            onClick={() =>
              run(async () => {
                setAudits(
                  await backendGet(
                    `/network-labs/studio/tracks/${trackId}/audit`,
                  ),
                );
                setPanel("audit");
              })
            }
          >
            سجل التعديلات
          </button>
        </div>
      </header>
      {admin && (
        <AssignmentPanel
          onAssigned={() => {
            void access();
            setNotice("حُفظ إسناد المسار.");
          }}
        />
      )}
      {error && (
        <p className="network-studio-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="network-studio-notice" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">جارٍ التحقق من إسناد إرشاد الشبكات…</p>
      ) : !tracks.length ? (
        <section className="network-studio-card network-studio-empty">
          <h2>لم يُسند إليك مسار شبكات</h2>
          <p>
            تظهر إدارة اللابات بعد أن تسند الإدارة إليك مسارًا من عائلة
            NETWORKS.
          </p>
        </section>
      ) : (
        <div className="network-studio-shell">
          <aside className="network-studio-sidebar">
            <label>
              مسار إرشاد الشبكات
              <select
                value={trackId}
                disabled={dirty || busy}
                onChange={(e) => setTrackId(e.target.value)}
              >
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <h3>مكتبة اللابات</h3>
            <label>
              نموذج البداية
              <select
                value={template}
                disabled={busy || dirty}
                onChange={(e) => setTemplate(e.target.value as typeof template)}
              >
                <option value="shutdown">استعادة منفذ · Shutdown</option>
                <option value="vlan">تقسيم الشبكة · VLAN</option>
                <option value="trunk">إصلاح الرابط · Trunk</option>
              </select>
            </label>
            <button
              className="network-studio-primary"
              disabled={busy || dirty}
              onClick={() =>
                run(async () => {
                  const draft = labTemplate(template);
                  draft.commands = structuredClone(library.commands);
                  const next = await backendPost<LabRow>(
                    `/network-labs/studio/tracks/${trackId}/labs`,
                    draft,
                  );
                  await reload();
                  await open(next.id);
                  setNotice("أُنشئت مسودة جديدة من نموذج قابل للتعديل.");
                })
              }
            >
              + إنشاء لاب
            </button>
            <div className="network-studio-lab-list">
              {labs.map((l) => (
                <button
                  className={l.id === row?.id ? "active" : ""}
                  disabled={busy || dirty}
                  key={l.id}
                  onClick={() => run(() => open(l.id))}
                >
                  <strong>{l.title}</strong>
                  <small>
                    {l.publishedAt ? `منشور · v${l.version}` : "مسودة"} ·
                    revision {l.revision}
                  </small>
                </button>
              ))}
            </div>
            <p className="network-studio-legend">
              احفظ التعديلات أو أعد فتح النسخة المحفوظة قبل الانتقال إلى لاب
              آخر.
            </p>
          </aside>
          <section className="network-studio-main">
            {panel === "library" ? (
              <LibraryEditor
                library={library}
                busy={busy}
                onSave={(commands) =>
                  run(async () => {
                    setLibrary(
                      await backendPut(
                        `/network-labs/studio/tracks/${trackId}/library`,
                        { revision: library.revision, commands },
                      ),
                    );
                    setNotice(
                      "حُفظ مرجع الأوامر. حدّث أوامر اللاب من تبويب أوامر اللاب لإدخالها في نسخته التالية.",
                    );
                  })
                }
              />
            ) : panel === "audit" ? (
              <>
                <h3>سجل التعديلات والإسناد</h3>
                {audits.map((a) => (
                  <div className="network-studio-audit" key={a.id}>
                    <bdi>{a.action}</bdi> ·{" "}
                    <bdi>{new Date(a.createdAt).toLocaleString("ar-SA")}</bdi>
                  </div>
                ))}
              </>
            ) : row && definition ? (
              <>
                <div className="network-studio-toolbar">
                  <h3>{definition.title}</h3>
                  <span className="network-studio-status">
                    {dirty ? "تعديلات غير محفوظة" : "مسودة محفوظة"} ·{" "}
                    {row.publishedAt
                      ? `نسخة منشورة v${row.version}`
                      : "غير منشور"}
                  </span>
                </div>
                <div className="network-studio-toolbar">
                  <button
                    className="network-studio-primary"
                    disabled={busy || !dirty}
                    onClick={() => run(save)}
                  >
                    حفظ المسودة
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        setTest(
                          await backendPost(
                            `/network-labs/studio/labs/${row.id}/test`,
                            { revision: row.revision },
                          ),
                        );
                      })
                    }
                  >
                    اختبار الحل المرجعي
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() => setPreview((p) => !p)}
                  >
                    معاينة الطالب
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        const published = await backendPost<
                          LabRow & { draft: LabDefinition }
                        >(`/network-labs/studio/labs/${row.id}/publish`, {
                          revision: row.revision,
                        });
                        setRow(published);
                        setDefinition(published.draft);
                        await reload();
                        setPreview(false);
                        setNotice(
                          "نُشرت نسخة جديدة للمشتركين في هذا المسار. المحاولات السابقة تحتفظ بنسخها.",
                        );
                      })
                    }
                  >
                    نشر اللاب
                  </button>
                  {row.publishedAt && (
                    <button
                      disabled={busy || dirty}
                      onClick={() =>
                        run(async () => {
                          setRow(
                            await backendPost(
                              `/network-labs/studio/labs/${row.id}/unpublish`,
                              { revision: row.revision },
                            ),
                          );
                          await reload();
                          setNotice("أُلغي النشر للمحاولات الجديدة.");
                        })
                      }
                    >
                      إلغاء النشر
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => run(() => open(row.id))}
                  >
                    إعادة فتح المحفوظ
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        const next = await backendPost<LabRow>(
                          `/network-labs/studio/tracks/${trackId}/labs`,
                          {
                            ...definition,
                            title: `نسخة من ${definition.title}`.slice(0, 100),
                          },
                        );
                        await reload();
                        await open(next.id);
                      })
                    }
                  >
                    نسخ اللاب
                  </button>
                </div>
                <LabEditor
                  key={row.id}
                  definition={definition}
                  library={library.commands}
                  onChange={(next) => {
                    setDefinition(next);
                    setDirty(true);
                    setTest(undefined);
                    setPreview(false);
                  }}
                />
                {test && (
                  <div className="network-studio-test" role="status">
                    <h3>
                      {test.valid
                        ? "الحل المرجعي صالح للنشر ✓"
                        : "الحل يحتاج تعديلًا قبل النشر"}
                    </h3>
                    <p>
                      الحالة الأولية: {test.baseline.score}% · بعد الحل:{" "}
                      {test.evaluation.score}%
                    </p>
                    <ul>
                      {test.evaluation.checks.map((c) => (
                        <li key={c.id}>
                          {c.passed ? "✓" : "○"} {c.label}
                        </li>
                      ))}
                    </ul>
                    <details>
                      <summary>سجل تنفيذ الحل</summary>
                      <pre dir="ltr">
                        {test.transcript
                          .map(
                            (t) =>
                              `${t.deviceId}> ${t.command}\n${t.output || (t.ok ? "[OK]" : "[FAILED]")}`,
                          )
                          .join("\n\n")}
                      </pre>
                    </details>
                  </div>
                )}
                {preview && <Preview row={{ ...row, draft: definition }} />}
              </>
            ) : (
              <div className="network-studio-empty">
                <h2>حوّل السيناريو إلى مختبر عملي</h2>
                <p>
                  اختر لابًا لتعديله، أو أنشئ لابًا جديدًا ثم عدّل أجهزته
                  وروابطه وشروطه.
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
export const MentorNetworkLabStudio = () => <NetworkLabStudio />;
export const AdminNetworkLabStudio = () => <NetworkLabStudio admin />;
