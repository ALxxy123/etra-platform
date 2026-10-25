import { useState, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import {
  CODE_EXAMPLES,
  LINUX_FILES,
  frameworkFiles,
  type LabFile,
  type LabDefinition,
} from "@etra/guidance-labs/browser";
import { FileWorkspace } from "./LabWorkspace";
import { CodeRunner } from "./CodeRunner";
import { LinuxTerminal } from "./LinuxTerminal";
import { readBackendUser } from "../../lib/cartStorage";
import { readPlayground, savePlayground } from "./playgroundStorage";
import { useProtectedLabNavigation } from "./useLabDraft";
import { useLabConfirm } from "./LabConfirm";
const WebPreview = lazy(() => import("./WebPreview"));
type Mode =
  "javascript" | "typescript" | "python" | "linux" | LabDefinition["framework"];
const MODES: [Mode, string][] = [
  ["javascript", "JavaScript"],
  ["typescript", "TypeScript"],
  ["python", "Python"],
  ["static", "HTML / CSS / JS"],
  ["linux", "Linux · تدريبي"],
  ["react-ts", "React + TS"],
  ["vue", "Vue"],
  ["angular", "Angular"],
  ["svelte", "Svelte"],
  ["solid", "Solid"],
  ["vanilla-ts", "TypeScript DOM"],
];
function initial(mode: Mode): LabFile[] {
  return structuredClone(
    mode === "linux"
      ? LINUX_FILES
      : mode === "javascript" || mode === "typescript" || mode === "python"
        ? CODE_EXAMPLES[mode]
        : frameworkFiles(mode),
  );
}
export function IntegratedPlayground() {
  const confirm = useLabConfirm();
  const [mode, setMode] = useState<Mode>("javascript"),
    [drafts, setDrafts] = useState<Partial<Record<Mode, LabFile[]>>>(() =>
      readPlayground(readBackendUser()?.id ?? ""),
    ),
    [consent, setConsent] = useState(false),
    [notice, setNotice] = useState("");
  const files = drafts[mode] ?? initial(mode);
  const [storageError, setStorageError] = useState("");
  const remember = (next: typeof drafts) => {
    setDrafts(next);
    try {
      savePlayground(readBackendUser()?.id ?? "", next);
      setStorageError("");
    } catch (e) {
      setStorageError(
        e instanceof Error ? e.message : "تعذر الحفظ المحلي؛ نزّل ملفاتك.",
      );
    }
  };
  const setFiles = (files: LabFile[]) => remember({ ...drafts, [mode]: files });
  useProtectedLabNavigation(
    !!storageError && !!Object.keys(drafts).length,
    !!Object.keys(drafts).length,
  );
  return (
    <main className="guidance-labs" dir="rtl">
      <header className="gl-hero">
        <div>
          <small>إترا / تكتب · تشغّل · تتعلّم</small>
          <h1>مساحة التنفيذ المباشر</h1>
          <p>
            الكود والنتيجة في مكان واحد. مساحة تدريب حرة لا تغيّر درجاتك أو
            محاولاتك.
          </p>
        </div>
        <Link className="gl-action" to="/student/guidance/labs">
          العودة إلى مختبراتي
        </Link>
      </header>
      <div className="gl-modebar" role="tablist" aria-label="بيئات التنفيذ">
        {MODES.map(([id, title]) => (
          <button
            key={id}
            role="tab"
            disabled={id === "svelte"}
            aria-selected={mode === id}
            onClick={() => {
              setMode(id);
              setConsent(false);
              setNotice("");
            }}
          >
            {title}
            {id === "svelte" ? " · مؤقتًا غير متاح" : ""}
          </button>
        ))}
      </div>
      <p className="gl-note">
        تُستعاد مسودات حسابك محليًا عند العودة في هذا التبويب، ولا تُرفع إلى
        الخادم ولا تمنح درجة. نزّل ملفاتك قبل إغلاق التبويب أو تسجيل الخروج.
      </p>
      <div className="gl-play-grid">
        <section className="gl-card">
          <div className="gl-tools">
            <h2>المصدر</h2>
            <button
              onClick={async () => {
                if (
                  drafts[mode] &&
                  !(await confirm(
                    "استبدال تحرير هذه البيئة بالمثال؟ نزّل الملفات إن كنت تحتاجها.",
                  ))
                )
                  return;
                setFiles(initial(mode));
                setNotice("أعيد المثال في هذه البيئة فقط.");
              }}
            >
              إعادة المثال · يستبدل التحرير الحالي
            </button>
          </div>
          <FileWorkspace files={files} onChange={setFiles} />
        </section>
        <section className="gl-card" key={mode}>
          <h2>التنفيذ والنتيجة</h2>
          {mode === "linux" ? (
            <LinuxTerminal files={files} onChange={setFiles} />
          ) : mode === "javascript" ||
            mode === "typescript" ||
            mode === "python" ? (
            <CodeRunner files={files} language={mode} />
          ) : mode === "static" ? (
            <CodeRunner files={files} language="html" />
          ) : (
            <>
              <p className="gl-note">
                معاينة الفريمورك داخل الصفحة باستخدام Sandpack خارجي؛ يُرسل
                المصدر إلى CodeSandbox عند الموافقة فقط. لا تضع أسرارًا. قوالب
                المثبت ليست أحدث إصدار لكل فريمورك؛ لا Backend أو npm عام أو
                نظام تشغيل كامل.
              </p>
              <button onClick={() => setConsent(!consent)}>
                {consent
                  ? "إغلاق معاينة الفريمورك"
                  : "أوافق على إرسال الكود وفتح المعاينة داخل إترا"}
              </button>
              {consent && (
                <Suspense fallback={<p>جارٍ تحميل معاينة الفريمورك…</p>}>
                  <WebPreview files={files} framework={mode} />
                </Suspense>
              )}
            </>
          )}
        </section>
      </div>
      {notice && <p role="status">{notice}</p>}
      {storageError && (
        <p className="gl-error" role="alert">
          {storageError}
        </p>
      )}
    </main>
  );
}
