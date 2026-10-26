import { useRef, useState } from "react";
import {
  createLinux,
  linuxCommand,
  filesSchema,
  type LabFile,
} from "@etra/guidance-labs/browser";
export function LinuxTerminal({
  files,
  onChange,
}: {
  files: LabFile[];
  onChange?: (files: LabFile[]) => void;
}) {
  const [state, setState] = useState(() => createLinux(files)),
    [command, setCommand] = useState(""),
    [transcript, setTranscript] = useState(
      "ETRA Linux Teaching Shell\nاكتب help لمرجع الأوامر. الملفات والصلاحيات تتغير فعليًا داخل نظام ملفات تدريبي فقط.\n",
    ),
    [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null),
    historyIndex = useRef(-1);
  const run = (line: string) => {
    const r = linuxCommand(state, line);
    setState(r.state);
    setTranscript((old) =>
      (
        (line === "clear" ? "" : old) +
        `student@etra:${state.cwd}$ ${line}\n${r.output}${r.output ? "\n" : ""}`
      ).slice(-32000),
    );
    setCommand("");
    historyIndex.current = -1;
    setNotice("");
    input.current?.focus();
  };
  return (
    <section className="gl-runtime">
      <div className="gl-runtime-head">
        <strong>ETRA TERMINAL</strong>
        <bdi>virtual filesystem · uid 1000</bdi>
      </div>
      <p className="gl-note">
        طرفية تعليمية ذات حالة، ليست Bash أو توزيعة Linux كاملة. لا sudo أو شبكة
        أو apt أو أوامر على جهازك. حالة الجلسة مؤقتة؛ يمكنك حفظ سجلها في ملف
        التسليم.
      </p>
      <div className="gl-tools">
        {onChange && (
          <button
            onClick={() => {
              const next = Object.entries(state.files).map(([path, file]) => ({
                name: path.slice("/home/student/".length),
                content: file.content,
              }));
              const checked = filesSchema.safeParse(next);
              if (!checked.success) {
                setNotice(
                  "تعذر نقل الملفات: الحد 12 ملفًا نصيًا وامتدادات معتمدة وحجم محدود.",
                );
                return;
              }
              onChange(checked.data);
              setNotice(
                "نُقلت الملفات الحالية إلى المحرر. احفظ العمل لحفظها في الخادم؛ الصلاحيات خاصة بالجلسة فقط.",
              );
            }}
          >
            نقل ملفات الطرفية إلى المحرر
          </button>
        )}
        <button
          onClick={() => {
            setState(createLinux(files));
            setTranscript("أعيد تحميل ملفات مساحة العمل.\n");
            setNotice("");
          }}
        >
          إعادة ضبط الطرفية من الملفات
        </button>
        <button onClick={() => run("help")}>مرجع الأوامر</button>
        {onChange && (
          <button
            onClick={() => {
              const next = [
                ...files.filter((f) => f.name !== "terminal.log"),
                { name: "terminal.log", content: transcript },
              ];
              if (next.length > 12) {
                setNotice("احذف ملفًا قبل إضافة سجل الطرفية.");
                return;
              }
              onChange(next);
              setNotice(
                "نُقل السجل إلى الملفات؛ احفظ العمل لإرساله للخادم. ليس درجة موثوقة.",
              );
            }}
          >
            إضافة سجل الطرفية للتسليم
          </button>
        )}
      </div>
      <pre className="gl-output gl-terminal-log" dir="ltr" aria-live="polite">
        {transcript}
      </pre>
      <form
        className="gl-command"
        onSubmit={(e) => {
          e.preventDefault();
          if (command.trim()) run(command);
        }}
      >
        <bdi>student@etra:{state.cwd}$</bdi>
        <input
          ref={input}
          aria-label="أمر لينكس"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          value={command}
          maxLength={4096}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              historyIndex.current = Math.min(
                historyIndex.current + 1,
                state.history.length - 1,
              );
              setCommand(
                state.history[
                  state.history.length - 1 - historyIndex.current
                ] ?? "",
              );
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              historyIndex.current = Math.max(-1, historyIndex.current - 1);
              setCommand(
                historyIndex.current < 0
                  ? ""
                  : (state.history[
                      state.history.length - 1 - historyIndex.current
                    ] ?? ""),
              );
            }
          }}
        />
        <button type="submit">تنفيذ ↵</button>
      </form>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
