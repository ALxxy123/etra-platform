import { z } from "zod";
export const FAMILIES = [
  "AI",
  "DATA_ANALYTICS",
  "PROGRAMMING",
  "UX_UI",
  "CLOUD_INFRA",
  "CYBERSECURITY",
] as const;
export type Family = (typeof FAMILIES)[number];
export const FAMILY_LABELS: Record<Family, string> = {
  AI: "الذكاء الاصطناعي",
  DATA_ANALYTICS: "تحليل البيانات",
  PROGRAMMING: "البرمجة والفريموركس",
  UX_UI: "تصميم UX/UI",
  CLOUD_INFRA: "السحابة والبنية التحتية",
  CYBERSECURITY: "الأمن السيبراني",
};
export const KIND_LABELS = {
  notebook: "Notebook / Colab",
  web: "مشروع واجهات",
  sql: "مختبر SQL",
  design: "تحدي تصميم",
  project: "مشروع وملفات",
  code: "محرر وتشغيل كود",
  linux: "طرفية لينكس تدريبية",
};
export const EXTENSIONS = [
  "ipynb",
  "csv",
  "json",
  "py",
  "js",
  "jsx",
  "ts",
  "tsx",
  "html",
  "css",
  "sql",
  "md",
  "txt",
  "yaml",
  "yml",
  "vue",
  "sh",
  "log",
  "svelte",
] as const;
const ext = z.enum(EXTENSIONS),
  id = z.string().regex(/^[a-z][a-z0-9]{0,31}$/);
export function safeLink(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port)
      return false;
    return (
      (u.hostname === "colab.research.google.com" &&
        /^\/(drive|github)\/.+/.test(u.pathname)) ||
      (u.hostname === "github.com" &&
        /^\/[^/]+\/[^/]+(?:\/.*)?$/.test(u.pathname)) ||
      (["www.figma.com", "figma.com"].includes(u.hostname) &&
        /^\/(design|file|proto)\/[a-zA-Z0-9]+\//.test(u.pathname)) ||
      (u.hostname === "drive.google.com" &&
        /^\/file\/d\/[A-Za-z0-9_-]+\//.test(u.pathname))
    );
  } catch {
    return false;
  }
}
export function colabLink(raw: string): string | undefined {
  if (!safeLink(raw)) return;
  const u = new URL(raw);
  if (u.hostname === "colab.research.google.com") return u.href;
  if (
    u.hostname === "github.com" &&
    /^\/[^/]+\/[^/]+\/blob\/.+\.ipynb$/.test(u.pathname)
  )
    return `https://colab.research.google.com/github${u.pathname}`;
}
export function figmaEmbed(raw: string): string | undefined {
  if (!safeLink(raw)) return;
  const u = new URL(raw),
    m = u.pathname.match(/^\/proto\/([A-Za-z0-9]+)\//);
  if (!["www.figma.com", "figma.com"].includes(u.hostname) || !m) return;
  const p = new URLSearchParams({ "embed-host": "etra" });
  const node = u.searchParams.get("node-id");
  if (node && /^[0-9:-]+$/.test(node)) p.set("node-id", node);
  return `https://embed.figma.com/proto/${m[1]}?${p}`;
}
export const linkSchema = z
  .string()
  .max(2048)
  .refine(safeLink, "رابط HTTPS من GitHub أو Colab أو Drive أو Figma فقط");
export function normalizeNotebook(text: string): string {
  const parsed = JSON.parse(text) as Record<string, unknown>;
  if (
    parsed.nbformat !== 4 ||
    !Array.isArray(parsed.cells) ||
    parsed.cells.length > 120
  )
    throw new Error("Notebook بصيغة v4 وحد أقصى 120 خلية");
  const cells = parsed.cells.map((raw: unknown) => {
    const c = raw as Record<string, unknown>;
    if (!c || !["code", "markdown", "raw"].includes(String(c.cell_type)))
      throw new Error("نوع خلية Notebook غير صالح");
    const source =
      typeof c.source === "string"
        ? c.source
        : Array.isArray(c.source) &&
            c.source.every((s) => typeof s === "string")
          ? c.source.join("")
          : undefined;
    if (source === undefined || source.length > 64000)
      throw new Error("مصدر خلية Notebook غير صالح");
    return {
      cell_type: c.cell_type,
      metadata: {},
      source,
      ...(c.cell_type === "code" ? { outputs: [], execution_count: null } : {}),
    };
  });
  // Outputs, HTML, widgets and runtime metadata are never trusted or rendered.
  return JSON.stringify(
    {
      nbformat: 4,
      nbformat_minor: 4,
      metadata: {
        kernelspec: {
          display_name: "Python 3",
          language: "python",
          name: "python3",
        },
      },
      cells,
    },
    null,
    2,
  );
}
export const fileSchema = z
  .object({
    name: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_./-]*$/)
      .refine(
        (v) =>
          !v.includes("..") &&
          !v.includes("//") &&
          !v.startsWith("/") &&
          EXTENSIONS.some((e) => v.endsWith("." + e)),
        "اسم ملف نصي آمن وامتداد مدعوم",
      ),
    content: z
      .string()
      .max(128000)
      .refine((v) => !v.includes("\0"), "ملف نصي UTF-8 فقط"),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.name.endsWith(".ipynb"))
      try {
        normalizeNotebook(f.content);
      } catch {
        ctx.addIssue({
          code: "custom",
          message: "Notebook غير صالح؛ ارفع ملف ipynb v4 صحيحًا",
        });
      }
  });
export type LabFile = z.infer<typeof fileSchema>;
export const filesSchema = z
  .array(fileSchema)
  .max(12)
  .superRefine((files, ctx) => {
    if (new Set(files.map((f) => f.name.toLowerCase())).size !== files.length)
      ctx.addIssue({ code: "custom", message: "أسماء ملفات مكررة" });
    if (files.reduce((n, f) => n + f.content.length, 0) > 256000)
      ctx.addIssue({
        code: "custom",
        message: "إجمالي الملفات يتجاوز 256 ألف محرف",
      });
  });
export function cleanFiles(files: LabFile[]): LabFile[] {
  return filesSchema.parse(
    files.map((f) => ({
      ...f,
      content: f.name.endsWith(".ipynb")
        ? normalizeNotebook(f.content)
        : f.content,
    })),
  );
}
export const definitionSchema = z
  .object({
    title: z.string().min(3).max(100),
    description: z.string().min(10).max(2000),
    family: z.enum(FAMILIES),
    kind: z.enum([
      "notebook",
      "web",
      "sql",
      "design",
      "project",
      "code",
      "linux",
    ]),
    difficulty: z.enum(["أساسي", "متوسط", "متقدم"]),
    minutes: z.number().int().min(5).max(480),
    objectives: z.array(z.string().min(2).max(200)).min(1).max(12),
    prerequisites: z.array(z.string().min(3).max(300)).min(1).max(8).optional(),
    acceptanceCriteria: z
      .array(z.string().min(5).max(600))
      .min(2)
      .max(10)
      .optional(),
    testCases: z.array(z.string().min(5).max(600)).min(2).max(10).optional(),
    environmentNote: z.string().min(20).max(1200).optional(),
    steps: z.array(z.string().min(5).max(1000)).min(1).max(16),
    hints: z.array(z.string().min(2).max(500)).max(8),
    starterFiles: filesSchema,
    resources: z
      .array(
        z
          .object({ title: z.string().min(2).max(100), url: linkSchema })
          .strict(),
      )
      .max(8),
    launchUrl: z.union([linkSchema, z.literal("")]),
    framework: z.enum([
      "react-ts",
      "vue",
      "static",
      "angular",
      "svelte",
      "solid",
      "vanilla-ts",
    ]),
    runtime: z.enum(["javascript", "typescript", "python"]).optional(),
    rubric: z
      .array(
        z
          .object({
            id,
            title: z.string().min(2).max(120),
            description: z.string().max(600),
            weight: z.number().int().min(1).max(100),
          })
          .strict(),
      )
      .min(1)
      .max(12),
    passingScore: z.number().int().min(1).max(100),
    submission: z
      .object({
        requireFile: z.boolean(),
        extensions: z.array(ext).min(1).max(16),
        requireLink: z.boolean(),
        requireNotes: z.boolean(),
      })
      .strict(),
    solution: z.string().min(20).max(20000),
    solutionFiles: filesSchema,
  })
  .strict()
  .superRefine((d, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: "custom", message });
    if (
      d.kind === "code" &&
      (!d.runtime ||
        !d.starterFiles.some((f) =>
          f.name.endsWith(
            d.runtime === "python"
              ? ".py"
              : d.runtime === "typescript"
                ? ".ts"
                : ".js",
          ),
        ))
    )
      bad("اختر لغة التنفيذ وأضف ملف مصدر مناسبًا");
    if (
      d.rubric.reduce((n, c) => n + c.weight, 0) !== 100 ||
      new Set(d.rubric.map((c) => c.id)).size !== d.rubric.length
    )
      bad("معايير فريدة مجموع أوزانها 100");
    if (
      d.kind === "notebook" &&
      (!d.starterFiles.some((f) => f.name.endsWith(".ipynb")) ||
        !d.submission.requireFile ||
        !d.submission.extensions.includes("ipynb"))
    )
      bad("لاب Notebook يحتاج قالب ipynb وتسليم ملف");
    if (
      d.kind === "web" &&
      !d.starterFiles.some((f) =>
        /\.(tsx|jsx|html|js|ts|vue|svelte)$/.test(f.name),
      )
    )
      bad("أضف ملف واجهة أوليًا");
    if (
      d.kind === "sql" &&
      !d.starterFiles.some((f) => f.name === "schema.sql")
    )
      bad("لاب SQL يحتاج schema.sql لإنشاء قاعدة التجربة");
    if (d.kind === "design" && !d.submission.requireLink)
      bad("لاب التصميم يحتاج رابط تسليم");
    if (d.launchUrl && d.kind === "notebook" && !colabLink(d.launchUrl))
      bad("Notebook يحتاج رابط Colab أو ملف ipynb على GitHub");
    if (
      d.launchUrl &&
      d.kind === "design" &&
      !["figma.com", "www.figma.com"].includes(new URL(d.launchUrl).hostname)
    )
      bad("لاب التصميم يحتاج رابط Figma");
    if (
      !d.submission.requireFile &&
      !d.submission.requireLink &&
      !d.submission.requireNotes
    )
      bad("حدد دليل تسليم مطلوبًا");
  });
export type LabDefinition = z.infer<typeof definitionSchema>;
export function teachingChecks(d: LabDefinition) {
  return [
    { label: "متطلبات سابقة واضحة", passed: !!d.prerequisites?.length },
    {
      label: "نواتج قبول محددة للطالب",
      passed: (d.acceptanceCriteria?.length ?? 0) >= 2,
    },
    {
      label: "حالتا اختبار على الأقل",
      passed: (d.testCases?.length ?? 0) >= 2,
    },
    {
      label: "توضيح البيئة وحدودها",
      passed: (d.environmentNote?.length ?? 0) >= 20,
    },
  ];
}
export type PublicDefinition = Omit<
  LabDefinition,
  "solution" | "solutionFiles"
>;
export function publicDefinition(d: LabDefinition): PublicDefinition {
  const { solution: _s, solutionFiles: _f, ...rest } = d;
  return structuredClone(rest);
}
export const payloadSchema = z
  .object({
    files: filesSchema,
    links: z.array(linkSchema).max(5),
    notes: z.string().max(12000),
  })
  .strict();
export type SubmissionPayload = z.infer<typeof payloadSchema>;
export function submissionIssues(
  d: LabDefinition,
  p: SubmissionPayload,
): string[] {
  const issues: string[] = [];
  if (
    d.submission.requireFile &&
    !p.files.some((f) =>
      d.submission.extensions.some((e) => f.name.endsWith("." + e)),
    )
  )
    issues.push("أرفق ملف تسليم بالامتداد المطلوب");
  if (d.kind === "notebook" && !p.files.some((f) => f.name.endsWith(".ipynb")))
    issues.push("أرفق Notebook ipynb");
  if (d.submission.requireLink && !p.links.length)
    issues.push("أضف رابط التسليم");
  if (
    d.kind === "design" &&
    !p.links.some((s) =>
      ["figma.com", "www.figma.com"].includes(new URL(s).hostname),
    )
  )
    issues.push("أضف رابط تصميم Figma");
  if (d.submission.requireNotes && p.notes.trim().length < 20)
    issues.push("أضف شرحًا لعملك من 20 محرفًا على الأقل");
  return issues;
}
export const reviewSchema = z
  .object({
    revision: z.number().int().min(0),
    verdict: z.enum(["reviewed", "changes_requested"]),
    feedback: z.string().min(10).max(6000),
    criteria: z
      .array(
        z
          .object({
            id,
            points: z.number().int().min(0).max(100),
            comment: z.string().max(1000),
          })
          .strict(),
      )
      .max(12),
  })
  .strict();
export function gradeReview(d: LabDefinition, raw: unknown) {
  const r = reviewSchema.parse(raw);
  if (
    r.criteria.length !== d.rubric.length ||
    new Set(r.criteria.map((c) => c.id)).size !== r.criteria.length
  )
    throw new Error("قيّم كل معيار مرة واحدة");
  let score = 0;
  for (const c of d.rubric) {
    const entry = r.criteria.find((e) => e.id === c.id);
    if (!entry || entry.points > c.weight)
      throw new Error("نقاط المعيار تتجاوز وزنه");
    score += entry.points;
  }
  return {
    score,
    passed: r.verdict === "reviewed" && score >= d.passingScore,
    review: r,
  };
}
