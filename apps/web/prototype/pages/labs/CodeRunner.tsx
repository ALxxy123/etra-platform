import { useEffect, useRef, useState } from "react";
import type { LabFile } from "@etra/guidance-labs/browser";
import { acceptedRuntimeMessage, type CodeLanguage } from "./runtimeSandbox";
export function CodeRunner({
  files,
  language = "javascript",
  code: providedCode,
}: {
  files: LabFile[];
  language?: CodeLanguage | "html";
  code?: string;
}) {
  const [entry, setEntry] = useState(""),
    [stdin, setStdin] = useState(""),
    [output, setOutput] = useState(""),
    [error, setError] = useState(""),
    [running, setRunning] = useState(false),
    [frameJob, setFrameJob] = useState<{
      nonce: string;
      code: string;
      files: LabFile[];
      stdin: string;
      language: string;
      runtimeBase: string;
      started: number;
    }>();
  const frame = useRef<HTMLIFrameElement>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    executionStarted = useRef(false);
  const ext =
    language === "python"
      ? ".py"
      : language === "typescript"
        ? ".ts"
        : language === "html"
          ? ".html"
          : ".js";
  const choices = files.filter((f) => f.name.endsWith(ext));
  const selected = choices.find((f) => f.name === entry) ?? choices[0];
  const stop = () => {
    clearTimeout(timer.current);
    setFrameJob(undefined);
    setRunning(false);
  };
  useEffect(() => {
    stop();
    setOutput("");
    setError("");
    setEntry("");
  }, [language]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!frameJob) return;
    const receive = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== "null" ||
        !acceptedRuntimeMessage(event.data, frameJob.nonce)
      )
        return;
      const data = event.data;
      if (data.type === "status") {
        setOutput(data.text ?? "جارٍ التشغيل…");
        if (data.phase === "running" && !executionStarted.current) {
          executionStarted.current = true;
          clearTimeout(timer.current);
          timer.current = setTimeout(
            () => {
              stop();
              setError(
                "أُوقف البرنامج لانتهاء مهلة التنفيذ: Python حتى 30 ثانية، وبقية اللغات حتى 5 ثوانٍ. وقت التحميل لا يُحسب منها.",
              );
            },
            frameJob.language === "python" ? 30000 : 5000,
          );
        }
        return;
      }
      clearTimeout(timer.current);
      setRunning(false);
      setOutput((data.lines ?? []).join("\n") || "اكتمل التنفيذ دون مخرجات.");
      setError(data.error ?? "");
      if (frameJob.language !== "html") setFrameJob(undefined);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [frameJob]);
  const run = () => {
    const code = providedCode ?? selected?.content ?? "";
    if (!code.trim()) {
      setError("أضف ملف مصدر واختره أولًا.");
      return;
    }
    if (
      code.length > 128000 ||
      files.length > 12 ||
      files.reduce((n, f) => n + f.content.length, 0) > 256000
    ) {
      setError("حجم الملفات يتجاوز حدود مساحة التنفيذ.");
      return;
    }
    stop();
    setError("");
    setOutput("جارٍ تجهيز البيئة المعزولة…");
    setRunning(true);
    executionStarted.current = false;
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("");
    setFrameJob({
      nonce,
      code,
      files: structuredClone(files),
      stdin,
      language,
      runtimeBase: location.origin + "/labs/runtime/",
      started: Date.now(),
    });
    timer.current = setTimeout(() => {
      stop();
      setError(
        "تعذر تجهيز البيئة خلال مهلة التحميل (3 دقائق). تحقق من اتصالك ثم أعد التشغيل؛ لم يبدأ برنامجك بعد.",
      );
      setOutput("أُوقف التنفيذ قبل اكتماله.");
    }, 180000);
  };
  return (
    <section className="gl-runtime" aria-label="تشغيل الكود داخل إترا">
      <div className="gl-runtime-head">
        <div>
          <span className="gl-runtime-dot" />
          <strong>ETRA RUN</strong>{" "}
          <bdi>
            {language === "python"
              ? "Python 3 / WASM"
              : language === "typescript"
                ? "TypeScript → JavaScript"
                : language === "html"
                  ? "HTML · CSS · JavaScript"
                  : "JavaScript / ES2022"}
          </bdi>
        </div>
        <span>معزول · داخل المتصفح</span>
      </div>
      <p className="gl-note">
        {language === "python"
          ? "Python حقيقي بمكتباته القياسية. لا pip أو pandas/sklearn مرفقة؛ استخدم Colab لهذه الحزم الثقيلة. أول تشغيل يحمّل نحو 12 MB من ملفات المنصة."
          : language === "typescript"
            ? "تحويل TypeScript ثم تشغيله؛ ليس فحص أنواع كاملًا ولا Node.js أو npm."
            : language === "html"
              ? "معاينة تفاعلية لملفاتك المحلية داخل إطار بلا صلاحية الوصول للمنصة. الروابط والمكتبات الخارجية محظورة هنا."
              : 'تشغيل فعلي لـJavaScript. استخدم console.log وinput() وfiles["name.txt"]. ليس Node.js ولا خادمًا.'}{" "}
        لا تعني المخرجات الحصول على درجة.
      </p>
      <div className="gl-tools">
        {providedCode === undefined && (
          <label>
            ملف التنفيذ
            <select
              aria-label="ملف التنفيذ"
              dir="ltr"
              value={selected?.name ?? ""}
              onChange={(e) => setEntry(e.target.value)}
              disabled={running}
            >
              {choices.map((f) => (
                <option key={f.name}>{f.name}</option>
              ))}
            </select>
          </label>
        )}
        <button className="gl-primary" onClick={run} disabled={running}>
          {running ? "جارٍ التشغيل…" : "▶ تشغيل داخل إترا"}
        </button>
        <button onClick={stop} disabled={!frameJob}>
          ■ إيقاف
        </button>
        <button
          disabled={running}
          onClick={() => {
            setOutput("");
            setError("");
          }}
        >
          مسح المخرجات
        </button>
      </div>
      {language !== "html" && (
        <label>
          المدخلات <bdi>stdin</bdi>
          <textarea
            className="gl-stdin"
            dir="ltr"
            aria-label="مدخلات البرنامج"
            maxLength={8000}
            rows={3}
            value={stdin}
            onChange={(e) => setStdin(e.target.value)}
          />
        </label>
      )}
      {frameJob && (
        <iframe
          key={frameJob.nonce}
          ref={frame}
          title={
            language === "html"
              ? "نتيجة معاينة الموقع"
              : "بيئة تنفيذ الكود المعزولة"
          }
          className={
            language === "html" ? "gl-html-result" : "gl-runtime-frame"
          }
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          src="/labs/runner.html"
          onLoad={() =>
            frame.current?.contentWindow?.postMessage(
              { nonce: frameJob.nonce, job: frameJob },
              "*",
            )
          }
        />
      )}
      <pre className="gl-output" dir="auto" role="status" aria-live="polite">
        {output || "المخرجات تظهر هنا بعد التشغيل."}
      </pre>
      {error && (
        <pre className="gl-runtime-error" dir="auto" role="alert">
          {error}
        </pre>
      )}
    </section>
  );
}
