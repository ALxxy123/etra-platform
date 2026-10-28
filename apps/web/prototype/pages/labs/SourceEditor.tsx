import { useEffect, useRef, useState } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightSpecialChars,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
} from "@codemirror/language";
import {
  closeBrackets,
  closeBracketsKeymap,
  autocompletion,
} from "@codemirror/autocomplete";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";

// Local CodeMirror only: no iframe, remote runtime, or source-code upload.
export function SourceEditor({
  name,
  content,
  onChange,
  readonly = false,
}: {
  name: string;
  content: string;
  onChange: (text: string) => void;
  readonly?: boolean;
}) {
  const [simple, setSimple] = useState(false);
  const [query, setQuery] = useState(""),
    [searchNotice, setSearchNotice] = useState("");
  const host = useRef<HTMLDivElement>(null),
    view = useRef<EditorView>(undefined),
    callback = useRef(onChange),
    lock = useRef(new Compartment()),
    contentRef = useRef(content);
  useEffect(() => {
    callback.current = onChange;
    contentRef.current = content;
  }, [onChange, content]);
  useEffect(() => {
    if (!host.current || simple) return;
    const language = /\.(tsx?|jsx?)$/.test(name)
      ? javascript({
          typescript: /\.tsx?$/.test(name),
          jsx: /\.[jt]sx$/.test(name),
        })
      : /\.css$/.test(name)
        ? css()
        : /\.(html|vue|svelte)$/.test(name)
          ? html()
          : [];
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: content,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightSpecialChars(),
          history(),
          bracketMatching(),
          closeBrackets(),
          autocompletion(),
          syntaxHighlighting(defaultHighlightStyle),
          language,
          lock.current.of(EditorState.readOnly.of(readonly)),
          // Tab retains normal focus navigation; Ctrl-] indents selected lines.
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          EditorView.contentAttributes.of({
            "aria-label": `محتوى ${name}`,
            "aria-multiline": "true",
            dir: "ltr",
            spellcheck: "false",
          }),
          EditorView.updateListener.of((update) => {
            if (
              update.docChanged &&
              update.state.doc.toString() !== contentRef.current
            )
              callback.current(update.state.doc.toString());
          }),
          EditorView.theme({
            "&": {
              height: "380px",
              fontSize: "14px",
              backgroundColor: "#fff",
              color: "#221b31",
            },
            ".cm-scroller": {
              overflow: "auto",
              fontFamily: "Consolas, monospace",
            },
            ".cm-content": { minHeight: "300px" },
            ".cm-gutters": { backgroundColor: "#f4f0fa", color: "#625273" },
            "&.cm-focused": { outline: "2px solid #5635b7" },
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = undefined;
    };
    // External changes use transactions below, preserving selection and undo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, simple]);
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== content)
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: content },
      });
  }, [content]);
  useEffect(() => {
    view.current?.dispatch({
      effects: lock.current.reconfigure(EditorState.readOnly.of(readonly)),
    });
  }, [readonly]);
  const findNext = () => {
    const v = view.current;
    if (!v || !query) return;
    const text = v.state.doc.toString(),
      from = v.state.selection.main.to;
    let index = text.indexOf(query, from);
    if (index < 0) index = text.indexOf(query);
    if (index < 0) {
      setSearchNotice("لا توجد نتيجة");
      return;
    }
    v.dispatch({
      selection: { anchor: index, head: index + query.length },
      scrollIntoView: true,
    });
    v.focus();
    setSearchNotice(`نتيجة في السطر ${v.state.doc.lineAt(index).number}`);
  };
  return (
    <section className="gl-source-editor" dir="ltr" aria-label={`محرر ${name}`}>
      <div className="gl-editor-help" dir="rtl">
        <span>
          محرر محلي · أرقام أسطر وتراجع · <bdi>Tab</bdi> للتنقل · لا إرسال للكود
        </span>
        <button aria-pressed={simple} onClick={() => setSimple(!simple)}>
          {simple ? "المحرر المتقدم" : "المحرر النصي المتاح"}
        </button>
      </div>
      {!simple && (
        <div className="gl-editor-search" dir="rtl">
          <label>
            بحث نصي في الملف
            <input
              type="search"
              value={query}
              maxLength={200}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  findNext();
                }
              }}
            />
          </label>
          <button disabled={!query} onClick={findNext}>
            النتيجة التالية
          </button>
          <span role="status">{searchNotice}</span>
        </div>
      )}
      {simple ? (
        <textarea
          className="gl-code"
          aria-label={`محتوى ${name}`}
          dir="ltr"
          rows={16}
          readOnly={readonly}
          value={content}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <div ref={host} />
      )}
    </section>
  );
}
