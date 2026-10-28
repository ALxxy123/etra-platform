import { useEffect, useState, useRef, lazy, Suspense } from "react";
import { CodeRunner } from "./CodeRunner";
import { LinuxTerminal } from "./LinuxTerminal";
import { SourceEditor } from "./SourceEditor";
import { useLabConfirm } from "./LabConfirm";
import {
  normalizeNotebook,
  colabLink,
  figmaEmbed,
  KIND_LABELS,
  type LabFile,
  type PublicDefinition,
  EXTENSIONS,
  fileSchema,
  filesSchema,
  cleanFiles,
} from "@etra/guidance-labs/browser";
const WebPreview = lazy(() => import("./WebPreview"));
export function downloadFile(f: LabFile) {
  const url = URL.createObjectURL(
    new Blob([f.content], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = f.name.split("/").pop() ?? f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function NotebookEditor({
  file,
  onChange,
  readonly,
}: {
  file: LabFile;
  onChange: (f: LabFile) => void;
  readonly: boolean;
}) {
  const confirm = useLabConfirm();
  try {
    const doc = JSON.parse(normalizeNotebook(file.content)) as {
      cells: { cell_type: string; source: string }[];
    };
    const save = (cells: typeof doc.cells) =>
      onChange({
        ...file,
        content: JSON.stringify(
          { ...doc, nbformat: 4, nbformat_minor: 4, metadata: {}, cells },
          null,
          2,
        ),
      });
    return (
      <div className="gl-notebook">
        <p className="gl-note">
          حرّر الخلايا هنا وشغّل خلايا Python مجتمعة من مساحة التنفيذ أدناه، أو
          استخدم Colab/Jupyter للحزم غير المرفقة. المخرجات لا تُعتمد كدرجة.
        </p>
        {doc.cells.map((c, i) => (
          <section className="gl-cell" key={i}>
            <div className="gl-tools">
              <bdi>
                {c.cell_type === "code" ? "Python" : "Markdown"} · {i + 1}
              </bdi>
              {!readonly && (
                <button
                  onClick={async () => {
                    if (await confirm("إزالة هذه الخلية من Notebook؟"))
                      save(doc.cells.filter((_, n) => n !== i));
                  }}
                >
                  حذف الخلية
                </button>
              )}
            </div>
            <textarea
              aria-label={`مصدر الخلية ${i + 1}`}
              dir={c.cell_type === "code" ? "ltr" : "auto"}
              rows={Math.min(18, Math.max(4, c.source.split("\n").length + 1))}
              readOnly={readonly}
              value={c.source}
              onChange={(e) =>
                save(
                  doc.cells.map((v, n) =>
                    n === i ? { ...v, source: e.target.value } : v,
                  ),
                )
              }
            />
          </section>
        ))}
        {!readonly && (
          <div className="gl-tools">
            {["code", "markdown"].map((cell_type) => (
              <button
                key={cell_type}
                disabled={doc.cells.length >= 120}
                onClick={() => save([...doc.cells, { cell_type, source: "" }])}
              >
                + خلية <bdi>{cell_type}</bdi>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  } catch {
    return (
      <p role="alert">Notebook غير صالح؛ صحح JSON أو ارفع ملف ipynb v4.</p>
    );
  }
}
function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length && rows.length < 51; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" && !quoted) {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (c !== "\r") cell += c;
  }
  if (rows.length < 51 && (cell || row.length)) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
export function FileWorkspace({
  files,
  onChange,
  readonly = false,
}: {
  files: LabFile[];
  onChange: (f: LabFile[]) => void;
  readonly?: boolean;
}) {
  const confirm = useLabConfirm();
  const [selected, setSelected] = useState(files[0]?.name ?? ""),
    [name, setName] = useState("answer.md"),
    [error, setError] = useState(""),
    [raw, setRaw] = useState(false);
  useEffect(() => {
    if (!files.some((f) => f.name === selected))
      setSelected(files[0]?.name ?? "");
  }, [files, selected]);
  const f = files.find((f) => f.name === selected),
    update = (next: LabFile) =>
      onChange(files.map((v) => (v.name === selected ? next : v)));
  return (
    <div className="gl-files">
      <div className="gl-filebar">
        {files.map((f) => (
          <button
            key={f.name}
            aria-pressed={selected === f.name}
            onClick={() => {
              setSelected(f.name);
              setRaw(false);
            }}
          >
            <bdi>{f.name}</bdi>
          </button>
        ))}
      </div>
      {!readonly && (
        <div className="gl-tools">
          <input
            aria-label="اسم الملف الجديد"
            dir="ltr"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            disabled={files.length >= 12}
            onClick={() => {
              if (files.some((f) => f.name === name)) {
                setError("اسم الملف موجود");
                return;
              }
              const candidate = {
                name,
                content: name.endsWith(".ipynb")
                  ? normalizeNotebook(
                      JSON.stringify({ nbformat: 4, cells: [], metadata: {} }),
                    )
                  : "",
              };
              if (!fileSchema.safeParse(candidate).success) {
                setError(
                  "اسم ملف نسبي آمن وامتداد مدعوم مطلوب؛ لا تستخدم مسارًا مطلقًا أو ..",
                );
                return;
              }
              onChange([...files, candidate]);
              setSelected(name);
              setError("");
            }}
          >
            + ملف
          </button>
          <label className="gl-upload">
            رفع ملفات نصية
            <input
              type="file"
              multiple
              accept={EXTENSIONS.map((e) => "." + e).join(",")}
              onChange={async (e) => {
                try {
                  const additions: LabFile[] = [];
                  for (const input of Array.from(e.target.files ?? [])) {
                    if (input.size > 128000) throw new Error("حد الملف 128 KB");
                    additions.push({
                      name: input.name,
                      content: await input.text(),
                    });
                  }
                  const merged = [
                    ...files.filter(
                      (f) => !additions.some((n) => n.name === f.name),
                    ),
                    ...additions,
                  ];
                  const checked = filesSchema.safeParse(merged);
                  if (!checked.success)
                    throw Error(
                      "ملفات غير صالحة أو تجاوز حدود الأسماء والامتدادات والحجم أو عدد 12 ملفًا.",
                    );
                  onChange(cleanFiles(checked.data));
                  setSelected(additions[0]?.name ?? selected);
                  setError("");
                } catch (e) {
                  setError(e instanceof Error ? e.message : "تعذر رفع الملف");
                }
              }}
            />
          </label>
        </div>
      )}
      {error && (
        <p className="gl-error" role="alert">
          {error}
        </p>
      )}
      {f ? (
        <>
          <div className="gl-tools">
            <strong>
              <bdi>{f.name}</bdi>
            </strong>
            <button onClick={() => downloadFile(f)}>تنزيل الملف</button>
            {f.name.endsWith(".ipynb") && (
              <button onClick={() => setRaw(!raw)}>
                {raw ? "عرض الخلايا" : "عرض JSON"}
              </button>
            )}
            {!readonly && (
              <button
                onClick={async () => {
                  if (
                    await confirm(
                      `إزالة ${f.name} من مساحة العمل؟ نزّل نسخة إن كنت تحتاجه.`,
                    )
                  )
                    onChange(files.filter((v) => v.name !== f.name));
                }}
              >
                إزالة الملف
              </button>
            )}
          </div>
          {f.name.endsWith(".ipynb") && !raw ? (
            <NotebookEditor file={f} readonly={readonly} onChange={update} />
          ) : (
            <SourceEditor
              name={f.name}
              content={f.content}
              readonly={readonly}
              onChange={(content) => update({ ...f, content })}
            />
          )}{" "}
          {f.name.endsWith(".csv") && (
            <details>
              <summary>معاينة البيانات · أول 50 صفًا</summary>
              <div className="gl-table-scroll">
                <table>
                  <tbody>
                    {csvRows(f.content).map((r, i) => (
                      <tr key={i}>
                        {r
                          .slice(0, 30)
                          .map((c, n) =>
                            i === 0 ? (
                              <th key={n}>{c}</th>
                            ) : (
                              <td key={n}>{c.slice(0, 300)}</td>
                            ),
                          )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      ) : (
        <p className="gl-note">لا توجد ملفات بعد. أضف ملفًا أو ارفع تسليمك.</p>
      )}
    </div>
  );
}
function SqlPreview({ schema, query }: { schema: string; query: string }) {
  const cleanup = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cleanup.current?.(), []);
  const [result, setResult] = useState<{
      columns: string[];
      rows: unknown[][];
      truncated: boolean;
    }>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const run = () => {
    if (query.length > 8000) {
      setError("حد المعاينة 8000 محرف");
      return;
    }
    setBusy(true);
    setError("");
    setResult(undefined);
    cleanup.current?.();
    const worker = new Worker("/labs/sql-worker.js");
    const stop = () => {
      worker.terminate();
      setBusy(false);
    };
    const timer = setTimeout(() => {
      stop();
      setError("توقف الاستعلام بعد 10 ثوانٍ");
    }, 10000);
    cleanup.current = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    worker.onmessage = (e) => {
      clearTimeout(timer);
      stop();
      if (e.data.error) setError(e.data.error);
      else setResult(e.data);
    };
    worker.onerror = () => {
      clearTimeout(timer);
      stop();
      setError("تعذر تشغيل SQLite محليًا؛ ملفاتك محفوظة ويمكن تسليمها.");
    };
    worker.postMessage({ schema, query });
  };
  return (
    <section>
      <p className="gl-note">
        SQLite داخل Worker في متصفحك، قاعدة مؤقتة جديدة لكل تشغيل، واستعلام
        SELECT/WITH واحد. لا تُحتسب النتيجة درجة.
      </p>
      <button disabled={busy} onClick={run}>
        {busy ? "جارٍ التنفيذ…" : "تشغيل SQL محليًا"}
      </button>
      {error && (
        <p className="gl-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <p>
            {result.rows.length} صفًا{" "}
            {result.truncated ? "· النتائج مقتصرة على أول 200 صف" : ""}
          </p>
          <div className="gl-table-scroll">
            <table>
              <thead>
                <tr>
                  {result.columns.map((c) => (
                    <th key={c}>
                      <bdi>{c}</bdi>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, n) => (
                      <td key={n}>{String(v ?? "NULL")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
export function LabExperience({
  definition: d,
  files,
  onFilesChange,
}: {
  definition: PublicDefinition;
  files: LabFile[];
  onFilesChange?: (files: LabFile[]) => void;
}) {
  const [preview, setPreview] = useState(false);
  const launch = colabLink(d.launchUrl),
    embed = figmaEmbed(d.launchUrl);
  const notebookCode = files
    .filter((f) => f.name.endsWith(".ipynb"))
    .map((f) => {
      try {
        return (
          JSON.parse(normalizeNotebook(f.content)).cells as {
            cell_type: string;
            source: string;
          }[]
        )
          .filter((c) => c.cell_type === "code")
          .map((c) => c.source)
          .join("\n\n");
      } catch {
        return "";
      }
    })
    .join("\n\n");
  const scientificPackages =
    /(?:^|\n)\s*(?:from|import)\s+(?:pandas|numpy|sklearn|scipy|matplotlib|seaborn|torch|tensorflow)\b/.test(
      notebookCode,
    );
  return (
    <section className="gl-experience">
      <h3>مساحة التنفيذ · {KIND_LABELS[d.kind]}</h3>
      {d.kind === "notebook" ? (
        <>
          {scientificPackages ? (
            <p className="gl-note" role="status">
              هذا Notebook يستورد حزمًا علمية غير مرفقة بالمشغل المحلي. حرّره
              هنا، ثم نزّل الملفات وشغّلها في Colab/Jupyter من الروابط أدناه.
              الحفظ والتسليم والمراجعة تبقى داخل إترا.
            </p>
          ) : (
            <CodeRunner language="python" files={files} code={notebookCode} />
          )}
          <p>
            شغّل خلايا Python معًا داخل إترا بالمكتبات القياسية، أو استخدم Colab
            للحزم الثقيلة. كل تشغيل يبدأ من بيئة جديدة؛ المخرجات للمعاينة فقط.
          </p>
          {launch ? (
            <a
              className="gl-action"
              href={launch}
              target="_blank"
              rel="noopener noreferrer"
            >
              فتح القالب في Colab ↗
            </a>
          ) : (
            <>
              <p className="gl-note">
                هذا قالب محلي: نزّل ملف ipynb، افتح Colab ثم اختر Upload
                notebook. الربط المباشر متاح عندما يضيف المرشد رابط قالب منشور.
              </p>
              <a
                className="gl-action"
                href="https://colab.research.google.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                فتح Colab لرفع القالب ↗
              </a>
            </>
          )}
        </>
      ) : d.kind === "code" ? (
        <CodeRunner language={d.runtime ?? "javascript"} files={files} />
      ) : d.kind === "linux" ? (
        <LinuxTerminal files={files} onChange={onFilesChange} />
      ) : d.kind === "web" && d.framework === "static" ? (
        <CodeRunner files={files} language="html" />
      ) : d.kind === "web" ? (
        <>
          <p className="gl-note">
            المعاينة تستخدم CodeSandbox Sandpack، وترسل ملفات الكود إلى مزوّد
            المعاينة. لا تضع بيانات خاصة أو مفاتيح API. التشغيل اختياري ولا يرسل
            درجات إلى إترا.
          </p>
          <button onClick={() => setPreview(!preview)}>
            {preview
              ? "إغلاق المعاينة"
              : "أوافق على إرسال ملفات الكود وتشغيل المعاينة"}
          </button>
          {preview && (
            <Suspense fallback={<p>جارٍ تحميل مساحة المعاينة…</p>}>
              <WebPreview files={files} framework={d.framework} />
            </Suspense>
          )}
        </>
      ) : d.kind === "sql" ? (
        <SqlPreview
          schema={files.find((f) => f.name === "schema.sql")?.content ?? ""}
          query={files.find((f) => f.name === "answer.sql")?.content ?? ""}
        />
      ) : d.kind === "design" ? (
        <>
          <p>
            صمّم في حسابك على Figma، ثم سلّم رابطًا يسمح للمرشد بالعرض. النموذج
            التفاعلي ليس محرر Figma كاملًا.
          </p>
          <a
            className="gl-action"
            href={d.launchUrl || "https://www.figma.com/"}
            target="_blank"
            rel="noopener noreferrer"
          >
            فتح Figma ↗
          </a>
          {embed && (
            <>
              <button onClick={() => setPreview(!preview)}>
                {preview ? "إخفاء النموذج" : "عرض النموذج المرجعي من Figma"}
              </button>
              {preview && (
                <iframe
                  title="نموذج Figma المرجعي"
                  src={embed}
                  height={500}
                  loading="lazy"
                  allowFullScreen
                />
              )}
            </>
          )}
        </>
      ) : (
        <p className="gl-note">
          هذا مشروع ملفات دون بيئة تنفيذ مختارة. يستطيع المرشد تحويله إلى «محرر
          وتشغيل كود» أو «طرفية لينكس تدريبية» أو «مشروع واجهات». لا ينفذ خادم
          إترا الكود ولا ينشئ موارد مدفوعة.
        </p>
      )}
    </section>
  );
}
