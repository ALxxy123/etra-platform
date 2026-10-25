import {
  definitionSchema,
  type LabDefinition,
  type Family,
  type LabFile,
} from "./schema";
import { EXECUTION_TEMPLATES } from "./execution-templates";
import { improveTemplate } from "./teaching-template-content";
const file = (name: string, content: string): LabFile => ({ name, content });
const notebook = (title: string, cells: string[]) =>
  file(
    "lab.ipynb",
    JSON.stringify(
      {
        nbformat: 4,
        nbformat_minor: 4,
        metadata: {},
        cells: [
          {
            cell_type: "markdown",
            metadata: {},
            source: `# ${title}\nنفّذ المهام، اشرح قراراتك، واحفظ ثم سلّم ملف ipynb في إترا.`,
          },
          ...cells.map((source) => ({
            cell_type: "code",
            metadata: {},
            source,
            outputs: [],
            execution_count: null,
          })),
        ],
      },
      null,
      2,
    ),
  );
const criteria = [
  {
    id: "correctness",
    title: "صحة الحل وتنفيذ المهام",
    description: "هل اكتملت المتطلبات مع نتائج صحيحة؟",
    weight: 50,
  },
  {
    id: "quality",
    title: "جودة العمل والمنهجية",
    description: "تنظيم العمل، معالجة الأخطاء، واختيار الحل المناسب.",
    weight: 30,
  },
  {
    id: "explanation",
    title: "تفسير القرارات والنتائج",
    description: "شرح واضح للمقايضات وما تعلمه الطالب.",
    weight: 20,
  },
];
function base(
  family: Family,
  kind: LabDefinition["kind"],
  title: string,
  description: string,
): LabDefinition {
  return {
    family,
    kind,
    title,
    description,
    difficulty: "أساسي",
    minutes: 45,
    objectives: ["تنفيذ تجربة عملية قابلة للمراجعة", "تفسير القرارات والنتائج"],
    steps: [
      "اقرأ المتطلبات وافتح الملفات الأولية.",
      "نفّذ الحل مع توثيق الخطوات والنتائج.",
      "احفظ ملفاتك وأرفق شرحًا ثم سلّم داخل إترا.",
    ],
    hints: ["ابدأ بأبسط حل ثم تحقق من النتيجة."],
    starterFiles: [],
    resources: [],
    launchUrl: "",
    framework: "react-ts",
    rubric: structuredClone(criteria),
    passingScore: 70,
    submission: {
      requireFile: true,
      extensions: ["md"],
      requireLink: false,
      requireNotes: true,
    },
    solution:
      "يقيّم المرشد العمل باستخدام المعايير؛ يجب تحقيق المتطلبات وتفسير النتائج والمقايضات.",
    solutionFiles: [],
  };
}
const iris = base(
  "AI",
  "notebook",
  "تصنيف أزهار Iris",
  "درّب نموذج تصنيف، وافصل بيانات التدريب عن الاختبار، ثم قارن أداء نموذجين دون تسريب البيانات.",
);
iris.starterFiles = [
  notebook(iris.title, [
    "from sklearn.datasets import load_iris\nfrom sklearn.model_selection import train_test_split\nfrom sklearn.metrics import accuracy_score, confusion_matrix\nfrom sklearn.linear_model import LogisticRegression\nfrom sklearn.tree import DecisionTreeClassifier\ndata = load_iris()\nX, y = data.data, data.target\n# TODO: تقسيم stratified بنسبة اختبار 25% و random_state=42",
    "# TODO: تدريب النموذجين ومقارنة accuracy و confusion matrix\n# ثم اكتب تفسيرًا للفروق في خلية Markdown",
  ]),
];
iris.submission.extensions = ["ipynb"];
iris.steps = [
  "افتح lab.ipynb في Colab أو Jupyter.",
  "قسّم البيانات قبل التدريب؛ اجعل الاختبار 25% مع stratify و random_state=42.",
  "درّب LogisticRegression وDecisionTreeClassifier، ثم قارن الدقة ومصفوفة الالتباس.",
  "اشرح لماذا لا يكفي قياس الدقة على بيانات التدريب وسلّم Notebook.",
];
iris.solution =
  "قسّم البيانات باستخدام train_test_split(test_size=.25, stratify=y, random_state=42). درّب النموذجين على التدريب فقط. قارن accuracy_score و confusion_matrix على الاختبار وفسّر الاختلاف. لا تعتمد على رقم دقة مكتوب في المخرجات دون مراجعة الكود.";
iris.solutionFiles = [
  file(
    "reference.py",
    "X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=.25, stratify=y, random_state=42)\nfor model in [LogisticRegression(max_iter=500), DecisionTreeClassifier(random_state=42)]:\n    model.fit(X_train, y_train)\n    p = model.predict(X_test)\n    print(type(model).__name__, accuracy_score(y_test, p), confusion_matrix(y_test, p))",
  ),
];
const rag = base(
  "AI",
  "notebook",
  "استرجاع معلومات دون API خارجي",
  "ابنِ استرجاعًا بسيطًا باستخدام TF-IDF وقارن النتائج؛ لا يحتاج مفاتيح نماذج أو إرسال بيانات إلى خدمة ذكاء اصطناعي.",
);
rag.starterFiles = [
  notebook(rag.title, [
    "from sklearn.feature_extraction.text import TfidfVectorizer\nfrom sklearn.metrics.pairwise import cosine_similarity\ndocs = ['Python is a programming language', 'VLAN separates network traffic', 'A design prototype tests user flows']\nqueries = ['programming with Python', 'network segmentation', 'user interface flow']\n# TODO: بناء الفهرس وإظهار أعلى مستند لكل سؤال",
  ]),
];
rag.submission.extensions = ["ipynb"];
rag.solution =
  "طبّق fit_transform على المستندات و transform على الأسئلة، ثم cosine_similarity واختيار argmax لكل سؤال. قيّم هل المستند الصحيح أول نتيجة، وناقش حدود المطابقة اللفظية. لا يحتاج اللاب LLM أو مفتاح API.";
const sales = base(
  "DATA_ANALYTICS",
  "notebook",
  "تحليل مبيعات متجر",
  "نظّف بيانات المبيعات، عالج القيم الناقصة والتكرار، ثم احسب الإيرادات حسب المنطقة واعرض رسمًا وملخصًا.",
);
const csv =
  "order_id,region,quantity,unit_price\n1,Riyadh,2,100\n2,Jeddah,1,200\n3,Riyadh,3,50\n4,Dammam,2,80\n4,Dammam,2,80\n5,Jeddah,,120\n6,Riyadh,1,90\n";
sales.starterFiles = [
  file("sales.csv", csv),
  notebook(sales.title, [
    "import pandas as pd\nimport matplotlib.pyplot as plt\n# ارفع sales.csv إلى جلسة Colab من لوحة الملفات\ndf = pd.read_csv('sales.csv')\ndf.head()",
    "# TODO: إزالة تكرار order_id ومعالجة quantity الناقصة مع تفسير القرار\n# TODO: revenue = quantity * unit_price، وتجميع حسب region ورسم النتائج",
  ]),
];
sales.submission.extensions = ["ipynb"];
sales.solution =
  "احذف الصف المكرر حسب order_id، وفسّر قرار إسقاط الكمية الناقصة بدل اختراع قيمة. الإيراد بعد الإسقاط: Riyadh=440، Jeddah=200، Dammam=160. أي سياسة أخرى مقبولة فقط بتفسير واضح ومقارنة أثرها على النتائج.";
const sql = base(
  "DATA_ANALYTICS",
  "sql",
  "مؤشرات المبيعات باستخدام SQL",
  "اكتب استعلامات التجميع والفلترة على قاعدة تدريب محلية داخل المتصفح، ثم سلّم الاستعلام وشرح النتيجة.",
);
sql.starterFiles = [
  file(
    "schema.sql",
    "CREATE TABLE sales (id INTEGER PRIMARY KEY, region TEXT, revenue INTEGER);\nINSERT INTO sales VALUES (1,'Riyadh',200),(2,'Jeddah',200),(3,'Riyadh',150),(4,'Dammam',160),(5,'Riyadh',90);",
  ),
  file(
    "answer.sql",
    "-- TODO: إيراد كل منطقة بترتيب تنازلي\nSELECT * FROM sales;",
  ),
];
sql.submission.extensions = ["sql"];
sql.solution =
  "SELECT region, SUM(revenue) AS total FROM sales GROUP BY region ORDER BY total DESC; النتيجة Riyadh=440، Jeddah=200، Dammam=160. ثم ناقش WHERE مقابل HAVING وأضف HAVING SUM(revenue)>180.";
sql.solutionFiles = [
  file(
    "answer.sql",
    "SELECT region, SUM(revenue) AS total FROM sales GROUP BY region ORDER BY total DESC;",
  ),
];
const react = base(
  "PROGRAMMING",
  "web",
  "قائمة مهام باستخدام React وTypeScript",
  "ابنِ قائمة مهام مع إضافة وتبديل حالة وحذف، ونموذج واضح يدعم لوحة المفاتيح والحالة الفارغة.",
);
react.starterFiles = [
  file(
    "App.tsx",
    "import React, { useState } from 'react';\nimport './styles.css';\nexport default function App(){\n  const [text,setText]=useState('');\n  return <main dir='rtl'><h1>مهامي</h1><form onSubmit={e=>{e.preventDefault();/* TODO: أضف المهمة */}}><label>المهمة<input value={text} onChange={e=>setText(e.target.value)}/></label><button>إضافة</button></form><p>TODO: اعرض المهام وأضف تبديل الحالة والحذف</p></main>;\n}",
  ),
  file(
    "styles.css",
    "body{font-family:system-ui;background:#f5f1fc;padding:24px}main{max-width:640px;margin:auto;background:white;padding:24px;border-radius:16px}button,input{font:inherit;padding:10px;margin:8px}",
  ),
];
react.submission.extensions = ["tsx", "ts", "css"];
react.solution =
  "استخدم مصفوفة مهام بمعرفات ثابتة وحالة completed، ورفض النص الفارغ بعد trim. حدّث الحالة immutably، واستخدم أزرارًا واضحة وlabels للمدخلات. راجع الإضافة والتبديل والحذف والتنقل بلوحة المفاتيح.";
const vue = base(
  "PROGRAMMING",
  "web",
  "بحث وتصفية منتجات باستخدام Vue",
  "نفّذ بحثًا وتصفية لقائمة منتجات مع حالة فارغة وواجهة متجاوبة.",
);
vue.framework = "vue";
vue.starterFiles = [
  file(
    "src/App.vue",
    "<script setup>\nimport { ref, computed } from 'vue';\nconst query=ref('');\nconst products=[{id:1,name:'Keyboard',price:120},{id:2,name:'Mouse',price:70}];\n// TODO: computed filter\n</script>\n<template><main dir='rtl'><h1>المنتجات</h1><label>بحث<input v-model='query'></label><ul><li v-for='p in products' :key='p.id'>{{p.name}} · {{p.price}}</li></ul></main></template>",
  ),
];
vue.submission.extensions = ["vue", "js", "css"];
vue.solution =
  "أنشئ computed تعيد products.filter بالاسم بعد lowercase و trim. اعرض رسالة لا نتائج عند فراغ القائمة. اختبر البحث الجزئي، النص الفارغ، وحالة الأحرف.";
const api = base(
  "PROGRAMMING",
  "project",
  "تصميم API والتحقق من المدخلات",
  "نفّذ خدمة مهام صغيرة على جهازك، مع التحقق من المدخلات واختبارات الأخطاء. لا ينفذ خادم إترا كود الطالب.",
);
api.starterFiles = [
  file(
    "brief.md",
    "# API Tasks\nGET /tasks\nPOST /tasks\nPATCH /tasks/:id\nالمطلوب: title غير فارغ، status صحيح، ومعرّف غير موجود يعيد 404. أرفق مصدر الخدمة واختباراتها.\n",
  ),
];
api.submission.extensions = ["ts", "js", "py"];
api.solution =
  "استعمل قائمة حقول مسموحة والتحقق من title/status، ومعالجة 404 دون كشف stack trace. اختبر الإدخال السليم والفارغ والمعرف المفقود. التشغيل المحلي أو بيئة يملكها الطالب؛ لا يشغّل إترا Backend الطالب.";
const design = base(
  "UX_UI",
  "design",
  "تحسين رحلة تسجيل مستخدم",
  "حلّل رحلة التسجيل، ارسم User Flow وWireframes، ثم أنشئ نموذج Figma تفاعليًا وفسّر قراراتك.",
);
design.submission = {
  requireFile: false,
  extensions: ["md"],
  requireLink: true,
  requireNotes: true,
};
design.starterFiles = [
  file(
    "brief.md",
    "# تحدي التسجيل\nالشخصية: مستخدم جديد على الجوال.\nالمشكلة: حقول كثيرة وأخطاء غير مفهومة.\nالمطلوب: User Flow، ثلاث شاشات Wireframe، Prototype، حالات خطأ/نجاح، وتجربة استخدام قصيرة.\n",
  ),
];
design.rubric = [
  {
    id: "flow",
    title: "وضوح الرحلة وحالاتها",
    description: "التسجيل والنجاح والخطأ وإعادة المحاولة.",
    weight: 40,
  },
  {
    id: "accessibility",
    title: "سهولة الاستخدام وإمكانية الوصول",
    description: "التباين والتسميات والتنقل وحجم الأهداف.",
    weight: 30,
  },
  {
    id: "reasoning",
    title: "تفسير القرارات واختبار المستخدم",
    description: "توضيح المشكلة وأدلة التحسين.",
    weight: 30,
  },
];
design.solution =
  "حل مقبول يختصر الحقول الضرورية، يوضح الخطأ قرب الحقل، يعرض حالات نجاح وتحميل، ويقدّم تدفقًا متماسكًا. يراجع المرشد Prototype وأدلة اختبار الاستخدام؛ لا تمنح صورة أو حدث iframe درجة تلقائية.";
const cloud = base(
  "CLOUD_INFRA",
  "project",
  "تصميم بنية سحابية لتطبيق تعلّم",
  "صمّم بنية لتطبيق ويب مع قاعدة بيانات وتخزين، وحدد حدود الشبكة والصلاحيات والنسخ الاحتياطي والتكلفة. لا يفتح اللاب موارد مدفوعة.",
);
cloud.starterFiles = [
  file(
    "architecture.md",
    "# المعمارية المقترحة\n## المكونات\nTODO\n## حدود الثقة والشبكات\nTODO\n## الصلاحيات والأسرار\nTODO\n## النسخ الاحتياطي والتعافي\nTODO\n## تقدير التكلفة والمقايضات\nTODO\n",
  ),
];
cloud.solution =
  "افصل الشبكة العامة عن قاعدة البيانات، استخدم صلاحيات خدمة دنيا وتخزين أسرار مركزي، ونسخًا احتياطية مع اختبار استعادة. وضّح التوسع والمراقبة والتكلفة. لا يلزم إنشاء حساب سحابي أو مورد مدفوع لإنجاز هذا اللاب.";
const security = base(
  "CYBERSECURITY",
  "project",
  "تحليل سجل دخول دفاعي",
  "حلّل سجلًا اصطناعيًا وحدد مؤشرات محاولة تخمين كلمات مرور، مع خطة استجابة وتوصيات دون اختبار أنظمة حقيقية.",
);
security.starterFiles = [
  file(
    "auth.csv",
    "time,user,source,result\n09:00,alice,192.0.2.10,success\n09:01,admin,192.0.2.40,failed\n09:02,admin,192.0.2.40,failed\n09:03,bob,192.0.2.40,failed\n09:04,admin,192.0.2.40,success\n",
  ),
  file(
    "report.md",
    "# تقرير الاستجابة\n## مؤشرات الاشتباه\nTODO\n## الأدلة وحدود الاستنتاج\nTODO\n## الاحتواء والتحقق\nTODO\n## توصيات المنع\nTODO\n",
  ),
];
security.solution =
  "تكرار الفشل لعدة حسابات من 192.0.2.40 ثم نجاح admin يستدعي التحقيق ولا يثبت الاختراق وحده. اقترح مراجعة MFA وسجلات الجلسات، إبطال الجلسات المشتبه بها بعد تحقق، وتنبيهات rate limits. البيانات اصطناعية ولا تفوّض هجمات أو فحص أنظمة خارجية.";
export const LAB_TEMPLATES = [
  iris,
  rag,
  sales,
  sql,
  react,
  vue,
  api,
  design,
  cloud,
  security,
  ...EXECUTION_TEMPLATES,
].map((d, i) => ({
  id: `template${i + 1}`,
  definition: definitionSchema.parse(improveTemplate(d, i)),
}));
export function templateById(id: string): LabDefinition {
  const t = LAB_TEMPLATES.find((t) => t.id === id);
  if (!t) throw new Error("Unknown template");
  return structuredClone(t.definition);
}
