import { definitionSchema, type LabDefinition, type LabFile } from "./schema";
import { CODE_EXAMPLES, LINUX_FILES, frameworkFiles } from "./playground";
function task(
  title: string,
  family: LabDefinition["family"],
  kind: LabDefinition["kind"],
  files: LabFile[],
  extra: Partial<LabDefinition> = {},
): LabDefinition {
  return definitionSchema.parse({
    title,
    family,
    kind,
    description:
      "تجربة عملية داخل إترا: عدّل المصدر وشغّل داخل مساحة التنفيذ، تحقق من النتيجة ثم اشرح قراراتك وسلّم ملفاتك للمرشد.",
    difficulty: "أساسي",
    minutes: 30,
    objectives: [
      "تشغيل تجربة معزولة داخل المنصة",
      "تفسير النتائج وحدود التجربة",
    ],
    steps: [
      "اقرأ ملفات البداية والمطلوب في التعليقات.",
      "عدّل الحل وشغّله داخل اللاب واختبر الحالات الحدية.",
      "أضف شرحًا وملفات المصدر ثم احفظ وسلّم للمرشد.",
    ],
    hints: ["رسالة الخطأ تساعدك على تحديد موضع المشكلة."],
    starterFiles: files,
    resources: [],
    launchUrl: "",
    framework: "static",
    rubric: [
      {
        id: "correctness",
        title: "اكتمال المتطلبات وصحة الحل",
        description: "مراجعة المصدر والسلوك، لا مخرجات المتصفح وحدها.",
        weight: 60,
      },
      {
        id: "reasoning",
        title: "الشرح واختبارات الحالات الحدية",
        description: "اشرح الدليل وحدود الاستنتاج.",
        weight: 40,
      },
    ],
    passingScore: 70,
    submission: {
      requireFile: true,
      extensions: [
        "js",
        "ts",
        "py",
        "html",
        "css",
        "svelte",
        "vue",
        "sh",
        "log",
        "txt",
        "md",
        "sql",
      ],
      requireLink: false,
      requireNotes: true,
    },
    solution:
      "يراجع المرشد المصدر واختبارات الطالب يدويًا. لا تُعتمد مخرجات التشغيل كدرجة أو إثبات اجتياز. قارن النتيجة بالمطلوب واختبر الحالات الحدية.",
    solutionFiles: [],
    ...extra,
  });
}
export const EXECUTION_TEMPLATES: LabDefinition[] = [
  task(
    "JavaScript · تجميع المصروفات",
    "PROGRAMMING",
    "code",
    CODE_EXAMPLES.javascript,
    {
      runtime: "javascript",
      steps: [
        "استبدل الأرقام ببيانات مصروفات، وأضف دالة حساب مجموع ومتوسط.",
        "اختبر قائمة فارغة ومدخلات سالبة واشرح القرار.",
        "شغّل داخل إترا ثم سلّم المصدر والشرح.",
      ],
    },
  ),
  task(
    "TypeScript · نمذجة قائمة منتجات",
    "PROGRAMMING",
    "code",
    CODE_EXAMPLES.typescript,
    { runtime: "typescript" },
  ),
  task(
    "Python · تحليل CSV داخل المنصة",
    "DATA_ANALYTICS",
    "code",
    CODE_EXAMPLES.python,
    {
      runtime: "python",
      solution:
        "البيانات تعطي total=360 وaverage=120. أضف تجميعًا حسب المدينة، وتحمل القائمة الفارغة والمدخل غير الرقمي. Python داخل المتصفح قياسي فقط، ولا يلزم pandas.",
    },
  ),
  task(
    "Linux · الملفات والصلاحيات والسجلات",
    "CYBERSECURITY",
    "linux",
    LINUX_FILES,
    {
      steps: [
        "استخدم pwd وls -l واقرأ readme.txt.",
        "حوّل صلاحية secrets.txt إلى 600 ثم تحقق من ls -l.",
        "استخرج محاولات الدخول الفاشلة عبر grep وpipe واحسبها.",
        "أنشئ evidence/report.txt باستخدام mkdir وecho مع تحويل المخرجات.",
        "أضف سجل الطرفية إلى التسليم واشرح حدود الطرفية التدريبية.",
      ],
      solution:
        'chmod 600 secrets.txt يضبط rw-------؛ grep failed auth.log | wc -l يعطي 2. أنشئ evidence ثم echo "investigating" > evidence/report.txt. الجلسة مجرد VFS ولا sudo أو kernel أو شبكة حقيقية.',
    },
  ),
  task(
    "Cybersecurity · تحليل سجل ببايثون",
    "CYBERSECURITY",
    "code",
    [
      {
        name: "main.py",
        content:
          'import collections\nlines = open("auth.log", encoding="utf-8").read().splitlines()\n# TODO: اجمع المحاولات failed حسب عنوان المصدر\nprint("عدد الأحداث:", len(lines))\n',
      },
      { name: "auth.log", content: LINUX_FILES[2]!.content },
    ],
    {
      runtime: "python",
      solution:
        "اقرأ كل سطر split() واستخرج source عند الموضع 2 فقط إن كان result failed. collections.Counter يعطي 192.0.2.40:2. هذا مؤشر يستدعي التحقيق، لا إثبات اختراق وحده.",
    },
  ),
  task(
    "Cybersecurity · SQL Injection داخل SQLite",
    "CYBERSECURITY",
    "sql",
    [
      {
        name: "schema.sql",
        content:
          "CREATE TABLE users(username TEXT,password TEXT); INSERT INTO users VALUES('alice','DEMO_ONLY'),('bob','TRAINING_ONLY');",
      },
      {
        name: "answer.sql",
        content:
          "-- مختبر اصطناعي بالكامل. لاحظ تجاوز شرط المصادقة في هذا الاستعلام.\nSELECT username FROM users WHERE username='nobody' AND password='wrong' OR 1=1;\n-- TODO: اكتب الاستعلام الصحيح واشرح لماذا يجب parameter binding في التطبيق الحقيقي.\n",
      },
    ],
    {
      solution:
        "الشرط OR 1=1 يعيد alice وbob. الأقواس أو حذف OR ليست علاجًا عامًا للحقن: استخدم prepared statements وparameter binding في التطبيق الحقيقي. هنا استعلام SQLite تعليمي فقط، ولا API مصادقة فعلي أو بيانات حقيقية.",
    },
  ),
  task(
    "Cybersecurity · معالجة DOM XSS",
    "CYBERSECURITY",
    "web",
    [
      {
        name: "index.html",
        content:
          '<!doctype html><html dir="rtl"><body><h1>مختبر XSS معزول</h1><label>الاسم<input id="name" value="طالب"></label><button id="show">اعرض</button><p id="result"></p><script src="script.js"></script></body></html>',
      },
      {
        name: "script.js",
        content:
          'document.querySelector("#show").onclick=()=>{\n  // TODO: استبدل sink غير الآمن بطريقة عرض نصية.\n  document.querySelector("#result").innerHTML=document.querySelector("#name").value;\n};\n',
      },
    ],
    {
      solution:
        "استخدم textContent بدل innerHTML لعرض الاسم كنص. اختبر إدخال <b>اسم</b> ولاحظ الفرق قبل وبعد. لا تضع بيانات حقيقية؛ العرض داخل sandbox بدون وصول لجلسة المنصة أو أدوات الشبكة.",
    },
  ),
  ...(["static", "angular", "svelte", "solid", "vanilla-ts"] as const).map(
    (framework) =>
      task(
        `${framework} · تطبيق عدّاد تفاعلي`,
        "PROGRAMMING",
        "web",
        frameworkFiles(framework),
        { framework },
      ),
  ),
];
