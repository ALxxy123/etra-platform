import { useState } from "react";
import {
  EXTENSIONS,
  KIND_LABELS,
  frameworkFiles,
  CODE_EXAMPLES,
  type LabDefinition,
} from "@etra/guidance-labs/browser";
import { FileWorkspace, LabExperience } from "./LabWorkspace";
import { useLabConfirm } from "./LabConfirm";
export function DefinitionEditor({
  definition: d,
  onChange,
  busy,
}: {
  definition: LabDefinition;
  onChange: (d: LabDefinition) => void;
  busy: boolean;
}) {
  const confirm = useLabConfirm();
  const [tab, setTab] = useState("brief");
  const update = (patch: Partial<LabDefinition>) =>
    onChange({ ...d, ...patch });
  return (
    <div
      className={busy ? "gl-editor gl-pending" : "gl-editor"}
      aria-busy={busy}
    >
      <div className="gl-tabs" role="tablist">
        {(
          [
            ["brief", "السيناريو"],
            ["files", "الملفات والقالب"],
            ["rubric", "معايير التقييم"],
            ["submission", "التسليم والتكامل"],
            ["solution", "مرجع المرشد"],
            ["preview", "معاينة الطالب"],
          ] as const
        ).map(([id, label]) => (
          <button
            role="tab"
            key={id}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "brief" && (
        <div className="gl-form">
          <label>
            اسم اللاب
            <input
              value={d.title}
              maxLength={100}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label>
            وصف السيناريو
            <textarea
              rows={3}
              value={d.description}
              onChange={(e) => update({ description: e.target.value })}
            />
          </label>
          <div className="gl-grid">
            <label>
              نوع مساحة العمل
              <select
                value={d.kind}
                onChange={(e) =>
                  update({
                    kind: e.target.value as LabDefinition["kind"],
                    ...(e.target.value === "code" && !d.runtime
                      ? { runtime: "javascript" as const }
                      : {}),
                  })
                }
              >
                {Object.entries(KIND_LABELS).map(([k, label]) => (
                  <option value={k} key={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              المستوى
              <select
                value={d.difficulty}
                onChange={(e) =>
                  update({
                    difficulty: e.target.value as LabDefinition["difficulty"],
                  })
                }
              >
                {["أساسي", "متوسط", "متقدم"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              المدة بالدقائق
              <input
                type="number"
                min={5}
                max={480}
                value={d.minutes}
                onChange={(e) => update({ minutes: Number(e.target.value) })}
              />
            </label>
          </div>
          {(["objectives", "steps", "hints"] as const).map((k) => (
            <label key={k}>
              {
                {
                  objectives: "الأهداف · هدف لكل سطر",
                  steps: "المهام · مهمة لكل سطر",
                  hints: "التلميحات · تلميح لكل سطر",
                }[k]
              }
              <textarea
                rows={5}
                value={d[k].join("\n")}
                onChange={(e) =>
                  update({
                    [k]: e.target.value ? e.target.value.split("\n") : [],
                  })
                }
              />
            </label>
          ))}
          {(["prerequisites", "acceptanceCriteria", "testCases"] as const).map(
            (k) => (
              <label key={k}>
                {
                  {
                    prerequisites: "المتطلبات السابقة · عنصر لكل سطر",
                    acceptanceCriteria: "شروط القبول · شرط لكل سطر",
                    testCases:
                      "حالات الاختبار · حالة ونتيجتها المتوقعة لكل سطر",
                  }[k]
                }
                <textarea
                  rows={4}
                  value={(d[k] ?? []).join("\n")}
                  onChange={(e) =>
                    update({ [k]: e.target.value.split("\n").filter(Boolean) })
                  }
                />
              </label>
            ),
          )}
          <label>
            البيئة المطلوبة وحدود التشغيل
            <textarea
              rows={3}
              value={d.environmentNote ?? ""}
              onChange={(e) => update({ environmentNote: e.target.value })}
            />
          </label>
        </div>
      )}
      {tab === "files" && (
        <>
          <p className="gl-note">
            قالب الطالب: ملفات نصية UTF-8، بحد 128 KB للملف و256 ألف محرف
            إجماليًا. JSON Notebook يعرض أيضًا كمحرر خلايا. لا تضع الحل الخاص
            هنا.
          </p>
          <FileWorkspace
            files={d.starterFiles}
            onChange={(starterFiles) => update({ starterFiles })}
          />
        </>
      )}
      {tab === "rubric" && (
        <div className="gl-form">
          <p className="gl-note">
            الطالب يرى المعايير؛ لا يرى الحل. مجموع الأوزان:{" "}
            {d.rubric.reduce((n, c) => n + c.weight, 0)} / 100. يحتسب الخادم
            الدرجة من نقاط المرشد.
          </p>
          {d.rubric.map((c, i) => (
            <section className="gl-criterion" key={c.id}>
              <div className="gl-grid">
                <label>
                  عنوان المعيار
                  <input
                    value={c.title}
                    onChange={(e) =>
                      update({
                        rubric: d.rubric.map((v, n) =>
                          i === n ? { ...v, title: e.target.value } : v,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  الوزن
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={c.weight}
                    onChange={(e) =>
                      update({
                        rubric: d.rubric.map((v, n) =>
                          i === n
                            ? { ...v, weight: Number(e.target.value) }
                            : v,
                        ),
                      })
                    }
                  />
                </label>
              </div>
              <label>
                إرشادات المراجعة
                <textarea
                  value={c.description}
                  onChange={(e) =>
                    update({
                      rubric: d.rubric.map((v, n) =>
                        i === n ? { ...v, description: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
              <button
                disabled={d.rubric.length <= 1}
                onClick={() =>
                  update({ rubric: d.rubric.filter((_, n) => n !== i) })
                }
              >
                حذف المعيار
              </button>
            </section>
          ))}
          <button
            disabled={d.rubric.length >= 12}
            onClick={() => {
              let n = 1;
              while (d.rubric.some((c) => c.id === `criterion${n}`)) n++;
              update({
                rubric: [
                  ...d.rubric,
                  {
                    id: `criterion${n}`,
                    title: "معيار جديد",
                    description: "",
                    weight: 10,
                  },
                ],
              });
            }}
          >
            + معيار تقييم
          </button>
          <label>
            درجة الاجتياز
            <input
              type="number"
              min={1}
              max={100}
              value={d.passingScore}
              onChange={(e) => update({ passingScore: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
      {tab === "submission" && (
        <div className="gl-form">
          <p className="gl-note">
            Colab: رابط Notebook منشور في GitHub أو Colab يتيح الفتح المباشر؛
            بدونه يتوفر تنزيل القالب ورفعه يدويًا. Figma: رابط عرض/Prototype. لا
            يوجد OAuth Drive أو تشغيل Enterprise مُفعّل دون إعداد خارجي.
          </p>
          <label>
            رابط القالب الخارجي · اختياري
            <input
              dir="ltr"
              value={d.launchUrl}
              onChange={(e) => update({ launchUrl: e.target.value })}
            />
          </label>
          {d.kind === "web" && (
            <div>
              <label>
                الفريمورك
                <select
                  value={d.framework}
                  onChange={(e) =>
                    update({
                      framework: e.target.value as LabDefinition["framework"],
                    })
                  }
                >
                  <option value="react-ts">React + TypeScript</option>
                  <option value="vue">Vue</option>
                  <option value="static">HTML / CSS / JavaScript</option>
                  <option value="vanilla-ts">Vanilla TypeScript</option>
                  <option value="angular">Angular</option>
                  <option value="svelte" disabled>
                    Svelte · المعاينة موقوفة مؤقتًا
                  </option>
                  <option value="solid">Solid</option>
                </select>
              </label>
              <button
                type="button"
                onClick={async () => {
                  if (
                    await confirm(
                      "استبدال كل ملفات البداية بمثال الفريمورك؟ احفظ أو نزّل نسخة قبل المتابعة.",
                    )
                  )
                    update({ starterFiles: frameworkFiles(d.framework) });
                }}
              >
                استبدال ملفات القالب بمثال الفريمورك
              </button>
            </div>
          )}
          {d.kind === "code" && (
            <div>
              <label>
                لغة التنفيذ
                <select
                  value={d.runtime ?? "javascript"}
                  onChange={(e) =>
                    update({
                      runtime: e.target.value as LabDefinition["runtime"],
                    })
                  }
                >
                  <option value="javascript">JavaScript</option>
                  <option value="typescript">TypeScript</option>
                  <option value="python">Python</option>
                </select>
              </label>
              <button
                type="button"
                onClick={async () => {
                  if (
                    !(await confirm(
                      "استبدال ملفات البداية بمثال اللغة المختارة؟",
                    ))
                  )
                    return;
                  update({
                    starterFiles: structuredClone(
                      CODE_EXAMPLES[d.runtime ?? "javascript"],
                    ),
                  });
                }}
              >
                استبدال ملفات القالب بمثال اللغة
              </button>
            </div>
          )}
          {(["requireFile", "requireLink", "requireNotes"] as const).map(
            (k) => (
              <label className="gl-check" key={k}>
                <input
                  type="checkbox"
                  checked={d.submission[k]}
                  onChange={(e) =>
                    update({
                      submission: { ...d.submission, [k]: e.target.checked },
                    })
                  }
                />
                {
                  {
                    requireFile: "ملف مطلوب",
                    requireLink: "رابط مطلوب",
                    requireNotes: "شرح العمل مطلوب",
                  }[k]
                }
              </label>
            ),
          )}
          <fieldset>
            <legend>امتدادات ملفات التسليم المقبولة</legend>
            <div className="gl-checks">
              {EXTENSIONS.map((ext) => (
                <label className="gl-check" key={ext}>
                  <input
                    type="checkbox"
                    checked={d.submission.extensions.includes(ext)}
                    onChange={(e) =>
                      update({
                        submission: {
                          ...d.submission,
                          extensions: e.target.checked
                            ? [...d.submission.extensions, ext]
                            : d.submission.extensions.filter((v) => v !== ext),
                        },
                      })
                    }
                  />
                  <bdi>{ext}</bdi>
                </label>
              ))}
            </div>
          </fieldset>
          <h3>المراجع والروابط</h3>
          {d.resources.map((r, i) => (
            <div className="gl-grid" key={i}>
              <input
                aria-label={`عنوان مرجع ${i + 1}`}
                value={r.title}
                onChange={(e) =>
                  update({
                    resources: d.resources.map((v, n) =>
                      n === i ? { ...v, title: e.target.value } : v,
                    ),
                  })
                }
              />
              <input
                dir="ltr"
                aria-label={`رابط مرجع ${i + 1}`}
                value={r.url}
                onChange={(e) =>
                  update({
                    resources: d.resources.map((v, n) =>
                      n === i ? { ...v, url: e.target.value } : v,
                    ),
                  })
                }
              />
              <button
                onClick={() =>
                  update({ resources: d.resources.filter((_, n) => n !== i) })
                }
              >
                إزالة المرجع
              </button>
            </div>
          ))}
          <button
            disabled={d.resources.length >= 8}
            onClick={() =>
              update({
                resources: [...d.resources, { title: "مرجع إضافي", url: "" }],
              })
            }
          >
            + مرجع
          </button>
        </div>
      )}
      {tab === "solution" && (
        <div className="gl-form">
          <p className="gl-note">
            خاص بالمرشد والأدمن؛ لا يُرسل هذا القسم للطالب أو مزوّد المعاينة.
          </p>
          <label>
            الحل المرجعي وإرشادات التصحيح
            <textarea
              rows={10}
              value={d.solution}
              onChange={(e) => update({ solution: e.target.value })}
            />
          </label>
          <FileWorkspace
            files={d.solutionFiles}
            onChange={(solutionFiles) => update({ solutionFiles })}
          />
        </div>
      )}
      {tab === "preview" && (
        <>
          <p className="gl-note">
            معاينة محلية للمسودة؛ ليست محاولة طالب ولا تنتج درجة. الحفظ والنشر
            يتطلبان فحص الخادم.
          </p>
          <h2>{d.title}</h2>
          <p>{d.description}</p>
          {d.environmentNote && <p className="gl-note">{d.environmentNote}</p>}
          {d.prerequisites && (
            <>
              <h3>المتطلبات السابقة</h3>
              <ul>
                {d.prerequisites.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </>
          )}
          <ol>
            {d.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          {d.acceptanceCriteria && (
            <>
              <h3>شروط القبول</h3>
              <ul>
                {d.acceptanceCriteria.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </>
          )}
          {d.testCases && (
            <>
              <h3>اختبارات الطالب</h3>
              <ol>
                {d.testCases.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ol>
            </>
          )}
          <FileWorkspace readonly files={d.starterFiles} onChange={() => {}} />
          <LabExperience definition={d} files={d.starterFiles} />
        </>
      )}
    </div>
  );
}
