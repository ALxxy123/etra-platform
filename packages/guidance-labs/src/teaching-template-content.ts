import type { LabDefinition, LabFile } from "./schema";
import { frameworkFiles } from "./playground";
const f = (name: string, content: string): LabFile => ({ name, content });
const prerequisites: Record<LabDefinition["family"], string[]> = {
  AI: [
    "أساسيات Python والقوائم والدوال",
    "مفهوم فصل التدريب عن الاختبار؛ حساب Colab أو Jupyter للحزم العلمية",
  ],
  DATA_ANALYTICS: [
    "قراءة CSV والتعامل مع القيم الناقصة",
    "أساسيات Python أو SELECT/GROUP BY بحسب نوع اللاب",
  ],
  PROGRAMMING: [
    "متغيرات ودوال ومصفوفات",
    "قراءة الأخطاء ومبادئ DOM أو مكونات الفريمورك المختار",
  ],
  CYBERSECURITY: [
    "قراءة سجل نصي وتمييز المصدر والنتيجة",
    "العمل على بيانات التدريب فقط؛ لا تفويض لاختبار أنظمة خارجية",
  ],
  UX_UI: [
    "مبادئ رحلة المستخدم وWireframes",
    "حساب Figma ورابط عرض يسمح للمرشد بالمراجعة",
  ],
  CLOUD_INFRA: [
    "أساسيات HTTP وقواعد البيانات والشبكات",
    "فهم أقل الصلاحيات والنسخ الاحتياطي؛ لا موارد سحابية مدفوعة مطلوبة",
  ],
};
const legacyCases: [string[], string[]][] = [
  [
    [
      "اختبار 25% مع stratify وrandom_state=42 قبل التدريب",
      "مقارنة النموذجين على الاختبار بمصفوفة الالتباس وتفسير عدم تسريب البيانات",
    ],
    [
      "راجع أن أي صف اختبار لم يدخل تدريب أي نموذج",
      "تحقق من عدد صفوف الاختبار ومن حساب المقاييس من y_test لا y_train",
    ],
  ],
  [
    [
      "بناء TF-IDF من المستندات وحساب التشابه دون API خارجي",
      "إظهار أفضل ثلاث نتائج مع الدرجات وشرح أثر صياغة السؤال",
    ],
    [
      "سؤال يحتوي كلمة موجودة يعيد المستند الملائم أولًا",
      "سؤال بكلمات غير موجودة يعطي درجات صفرية أو رسالة لا نتائج، دون اختلاق إجابة",
    ],
  ],
  [
    [
      "تنظيف القيم الناقصة والتكرار قبل التجميع حسب المنطقة",
      "تقديم جدول الإيراد ورسم وتفسير سياسة معالجة البيانات",
    ],
    [
      "صف مكرر لا يضاعف الإيراد بعد التنظيف",
      "كمية/سعر غير صالحين لا ينتجان إيرادًا صامتًا؛ وثق قرار المعالجة",
    ],
  ],
  [
    [
      "تجميع الإيرادات لكل منطقة بترتيب واضح في answer.sql",
      "حفظ استعلام قابل لإعادة التشغيل وشرح الفرق بين WHERE وHAVING",
    ],
    [
      "قارن التجميع اليدوي لصفين من schema.sql بالاستعلام",
      "مرشح منطقة غير موجودة يعيد صفر صفوف دون خطأ",
    ],
  ],
  [
    [
      "إضافة وتبديل وحذف مهمة بمفاتيح ثابتة",
      "منع العنوان الفارغ وإظهار حالة فارغة ودعم لوحة المفاتيح",
    ],
    [
      "إدخال مسافات فقط لا ينشئ مهمة",
      "أضف مهمتين ثم احذف الأولى: تبقى الثانية وحالتها صحيحتين",
    ],
  ],
  [
    [
      "فلترة المنتجات بالاسم والفئة دون تعديل البيانات الأصلية",
      "إظهار حالة لا نتائج وإعادة القائمة عند مسح البحث",
    ],
    [
      "البحث باسم موجود يعيد المنتج المتوقع",
      "سلسلة لا تطابق أي منتج تعرض حالة فارغة ويمكن إزالتها",
    ],
  ],
  [
    [
      "تنفيذ GET/POST/PATCH لمهام مع تحقق المدخلات في بيئة الطالب",
      "إرفاق المصدر واختبارات HTTP وحالات الخطأ دون أسرار أو حساب إنتاج",
    ],
    [
      "طلب إنشاء بلا عنوان يرجع 400 ولا يحفظ صفًا",
      "معرف غير موجود يرجع 404؛ تحديث صحيح يعاد قراءته عبر GET",
    ],
  ],
  [
    [
      "تقديم User Flow وشاشات أساسية وخطأ ونجاح في Figma",
      "شرح قرارين قابلين للربط باحتياج المستخدم ومعايير الوصول",
    ],
    [
      "راجع مسار تسجيل ناجح من البداية للنهاية",
      "راجع بريد غير صالح ولوحة مفاتيح فقط ورسالة خطأ قابلة للفهم",
    ],
  ],
  [
    [
      "مخطط يميز الشبكة العامة والخاصة وحدود الثقة وأقل الصلاحيات",
      "تقدير تكلفة بافتراضات وخطة استعادة للبيانات",
    ],
    [
      "تعطل التطبيق لا يتطلب كشف قاعدة البيانات للإنترنت",
      "وثق RPO/RTO وخطوات استعادة نسخة احتياطية افتراضية",
    ],
  ],
  [
    [
      "توثيق محاولات الفشل حسب المصدر وتتابع النجاح المشبوه",
      "التفريق بين مؤشر اشتباه وإثبات اختراق مع إجراءات احتواء متناسبة",
    ],
    [
      "استخرج محاولات 192.0.2.40 من auth.csv دون خلطها بنجاح مصدر آخر",
      "أضف تفسيرًا بديلًا للفشل وحدد ما يلزم للتحقق قبل الجزم",
    ],
  ],
];
export function improveTemplate(
  input: LabDefinition,
  index: number,
): LabDefinition {
  const d = structuredClone(input);
  d.prerequisites = prerequisites[d.family];
  const legacy = legacyCases[index];
  d.acceptanceCriteria = legacy?.[0] ?? [
    "تنفيذ السلوك المحدد في المهام على البيانات المرفقة",
    "تقديم المصدر وشرح الاختبارات وحدود البيئة دون الاعتماد على المخرجات كدرجة",
  ];
  d.testCases = legacy?.[1] ?? [
    "اختبر الحالة الأساسية واشرح النتيجة المتوقعة والملاحظة",
    "اختبر مدخلًا فارغًا أو غير صالح ووثق السلوك دون انهيار غير مفسر",
  ];
  d.environmentNote =
    d.kind === "notebook"
      ? "هذا Notebook يحتاج الحزم العلمية المحددة في استيراداته داخل Colab أو Jupyter. تشغيل Python داخل إترا قياسي فقط، ولا يثبت تشغيل الملف الاجتياز."
      : d.kind === "design"
        ? "التحرير في Figma بحسابك، والتسليم والمراجعة داخل إترا. شارك رابط عرض فقط ولا تضع بيانات حقيقية."
        : d.kind === "project"
          ? "هذا مشروع مصدر/تصميم وتسليم. خادم إترا يحفظ ويراجع العمل ولا يستضيف تطبيق الطالب أو يشغّل أدوات على أنظمة خارجية."
          : d.kind === "linux"
            ? "طرفية ملفات وصلاحيات تدريبية داخل المتصفح، لا Bash أو Kali أو شبكة. انقل ملفاتك وسجل الأوامر ثم احفظها؛ الصلاحيات مؤقتة والسجل ليس درجة موثوقة."
            : d.kind === "sql"
              ? "SQLite محلي بقاعدة جديدة من schema.sql الحالية لكل تشغيل؛ استعلام قراءة واحد، لا اتصال ببيانات الإنتاج. تعديل المخطط في ملفاتك يؤثر في المعاينة."
              : d.kind === "web"
                ? "ملفات HTML/CSS/JS محلية، أو معاينة فريمورك خارجية بعد موافقتك. الإصدارات معتمدة ومحددة وليست وعدًا بأحدث إصدار أو استضافة Backend."
                : "تشغيل JS/TS/Python قياسي داخل متصفحك، لا Node/npm أو حزم ML أو شبكة. اختباراتك ومخرجاتك للمساعدة، والمرشد يعتمد النتيجة.";
  if (d.title.startsWith("JavaScript ·")) {
    d.description =
      "نفّذ دالة summarize لحساب مجموع ومتوسط المصروفات غير السالبة، مع تجاهل المدخل غير الرقمي وإرجاع صفرين للقائمة الفارغة.";
    d.steps = [
      "أكمل summarize(values) دون تعديل أمثلة الاختبار.",
      "اقبل الأعداد المحدودة غير السالبة فقط؛ قرّب المتوسط لمنزلتين.",
      "شغّل الحالات الثلاث وأضف حالة من اختيارك ثم سلّم المصدر والشرح.",
    ];
    d.acceptanceCriteria = [
      "[8,12,20] تعطي total=40 وaverage=13.33",
      "[] تعطي صفرين؛ [-5,10,'x'] تعطي مجموعًا ومتوسطًا 10 دون احتساب المدخلات المستبعدة",
    ];
    d.testCases = [
      "summarize([8,12,20]) → {total:40,average:13.33}",
      "summarize([]) → {total:0,average:0}",
      "summarize([-5,10,'x']) → {total:10,average:10}",
    ];
    const harness =
      '\nfor (const values of [[8,12,20], [], [-5,10,"x"]]) console.log(JSON.stringify(summarize(values)));\n';
    d.starterFiles = [
      f(
        "main.js",
        "function summarize(values) {\n  // TODO: فلترة المدخلات ثم حساب المجموع والمتوسط\n  return {total:0, average:0};\n}\n" +
          harness,
      ),
    ];
    d.solutionFiles = [
      f(
        "reference.js",
        'function summarize(values) {\n  const valid=values.filter(v=>typeof v==="number" && Number.isFinite(v) && v>=0);\n  const total=valid.reduce((s,v)=>s+v,0);\n  return {total,average:valid.length ? Math.round(total/valid.length*100)/100 : 0};\n}\n' +
          harness,
      ),
    ];
    d.solution =
      "راجع استبعاد السالب والنص وNaN وInfinity قبل حساب عدد العناصر؛ لا تقسّم على طول القائمة الأصلية. نتائج الحالات العامة 40/13.33، 0/0، 10/10. اختبر إدخالًا جديدًا واقرأ المصدر قبل اعتماد النقاط.";
  } else if (d.title.startsWith("TypeScript · نمذجة")) {
    d.description =
      "نمذج Product وأكمل filterAffordable: أعد المنتجات ذات السعر المحدود وغير السالب والأقل من الميزانية أو المساوي لها، دون تعديل الأصل.";
    d.steps = [
      "عرّف نوع Product وأكمل filterAffordable(products,budget).",
      "ميزانية سالبة أو غير محدودة تعيد قائمة فارغة؛ تجاهل السعر السالب وغير المحدود.",
      "اختبر الحد المساوي للميزانية والقائمة الفارغة واشرح الفرق بين التحويل وفحص الأنواع.",
    ];
    d.acceptanceCriteria = [
      "Keyboard=120 وMouse=80 بميزانية 100 تعيدان Mouse فقط",
      "سعر 100 مقبول بميزانية 100؛ [] أو ميزانية سالبة تعيد [] ولا تتغير المصفوفة الأصلية",
    ];
    d.testCases = [
      "ميزانية 100 → Mouse فقط",
      "ميزانية -1 أو قائمة فارغة → []",
      "منتج بسعر 100 مع ميزانية 100 يبقى في النتيجة",
    ];
    const prefix = "type Product={name:string;price:number};\n",
      suffix =
        '\nconst products:Product[]=[{name:"Keyboard",price:120},{name:"Mouse",price:80}];\nconsole.log(filterAffordable(products,100));\nconsole.log(filterAffordable([],100));\nconsole.log(filterAffordable(products,-1));\n';
    d.starterFiles = [
      f(
        "main.ts",
        prefix +
          "function filterAffordable(products:Product[],budget:number):Product[]{\n  // TODO: أعد قائمة جديدة بالمنتجات المقبولة\n  return [];\n}\n" +
          suffix,
      ),
    ];
    d.solutionFiles = [
      f(
        "reference.ts",
        prefix +
          "function filterAffordable(products:Product[],budget:number):Product[]{\n  if(!Number.isFinite(budget)||budget<0)return [];\n  return products.filter(p=>Number.isFinite(p.price)&&p.price>=0&&p.price<=budget);\n}\n" +
          suffix,
      ),
    ];
    d.solution =
      "استخدم نوع Product وسلوكًا واضحًا للسعر والميزانية. filter تعيد قائمة جديدة ولا تغيّر الأصل. تحقق من Number.isFinite ومن الحد الشامل <=؛ لا تُعدّل البيانات لتطابق المثال. المحول المحلي لا يقوم بفحص أنواع دلالي كامل.";
  } else if (d.title.startsWith("Python · تحليل CSV")) {
    d.description =
      "أكمل summarize لتحليل sales.csv بالمكتبات القياسية: مجموع ومتوسط وتجميع حسب المدينة، مع تجاهل المبلغ غير الصالح والسالب.";
    d.steps = [
      "اقرأ sales.csv بـcsv.DictReader وأكمل summarize(rows).",
      "أعد total وaverage وby_city؛ القائمة الفارغة تعيد صفرين وقاموسًا فارغًا.",
      "جرّب مبلغًا فارغًا وآخر سالبًا وصفين للمدينة نفسها، ثم سلّم المصدر والشرح.",
    ];
    d.acceptanceCriteria = [
      "البيانات الأصلية تعطي total=360 وaverage=120 والمدن Riyadh=120 وJeddah=80 وDammam=160",
      "لا يُحتسب الصف غير الرقمي أو السالب في مقام المتوسط؛ تتجمع المدينة المكررة",
    ];
    d.testCases = [
      "الملف المرفق → total=360 وaverage=120",
      "[] → total=0 وaverage=0 وby_city={}",
      "Riyadh:10 وRiyadh:20 ومبلغ bad → Riyadh=30 وaverage=15",
    ];
    const tail =
      '\nimport csv, json\nwith open("sales.csv",encoding="utf-8") as source:\n    rows=list(csv.DictReader(source))\nprint(json.dumps(summarize(rows),ensure_ascii=False,sort_keys=True))\n';
    d.starterFiles = [
      f(
        "main.py",
        'def summarize(rows):\n    # TODO: تحليل المدخلات والتجميع والمتوسط دون pandas\n    return {"total": 0, "average": 0, "by_city": {}}\n' +
          tail,
      ),
      ...d.starterFiles.filter((v) => v.name === "sales.csv"),
    ];
    d.solutionFiles = [
      f(
        "reference.py",
        'import math\ndef summarize(rows):\n    values=[]\n    cities={}\n    for row in rows:\n        try:\n            amount=float(row.get("amount", ""))\n        except (ValueError, TypeError):\n            continue\n        if not math.isfinite(amount) or amount < 0:\n            continue\n        city=row.get("city", "").strip() or "Unknown"\n        values.append(amount)\n        cities[city]=cities.get(city, 0)+amount\n    total=sum(values)\n    return {"total": total, "average": round(total/len(values),2) if values else 0, "by_city": cities}\n' +
          tail,
      ),
    ];
    d.solution =
      "المجموع والمتوسط على الصفوف الصالحة فقط، والتجميع يجمع المدينة المكررة. توثيق Unknown للمدينة الفارغة قرار مقبول إن اتسق مع المصدر. المرجع يعالج NaN/Infinity والفراغ والسالب، ولا يستخدم مكتبات غير مرفقة.";
  } else if (d.title.includes("تطبيق عدّاد تفاعلي")) {
    d.description = `وسّع عدّاد ${d.framework}: أضف إنقاصًا وإعادة ضبط، وامنع القيم السالبة مع أزرار ذات أسماء واضحة قابلة للوحة المفاتيح.`;
    d.steps = [
      "المثال يحوي زيادة فقط؛ أضف زر إنقاص وزر إعادة ضبط.",
      "اجعل القيمة لا تقل عن صفر، وبيّن حالة زر الإنقاص عند الصفر.",
      "اختبر التسلسل 0 ← 2 ← 1 ← 0 وإعادة الضبط، مع تفعيل الأزرار بلوحة المفاتيح.",
    ];
    d.acceptanceCriteria = [
      "زيادة/إنقاص/إعادة ضبط تحدّث القيمة الظاهرة دون إعادة تحميل",
      "القيمة لا تصبح سالبة، ولكل زر اسم واضح وتركيز لوحة مفاتيح ظاهر",
    ];
    d.testCases = [
      "زيادة مرتين ثم إنقاص مرة → 1",
      "إنقاص عند الصفر → 0",
      "إعادة ضبط بعد زيادات → 0؛ Enter/Space يشغّلان الأزرار",
    ];
    d.starterFiles = frameworkFiles(d.framework).map((v) => ({
      ...v,
      content:
        v.content +
        (v.name.endsWith(".html") ||
        v.name.endsWith(".vue") ||
        v.name.endsWith(".svelte")
          ? "\n<!-- TODO: أضف إنقاصًا وإعادة ضبط ومنع السالب -->"
          : "\n/* TODO: أضف إنقاصًا وإعادة ضبط ومنع السالب */"),
    }));
    d.solution = `مرجع ${d.framework}: احفظ عددًا ابتدائيًا 0؛ الزيادة count+1، والإنقاص Math.max(0,count-1)، وإعادة الضبط 0. استخدم حالة الفريمورك لا متغيرًا خارج المكون. عطّل الإنقاص عند الصفر مع أسماء واضحة واختبر التسلسل والحالة الحدية بلوحة المفاتيح. قارن المصدر بالسلوك؛ مجرد ظهور الرقم ليس دليل تقييم.`;
  } else if (d.kind === "linux") {
    d.acceptanceCriteria = [
      "ls -l يظهر rw------- لـsecrets.txt بعد chmod 600",
      "grep failed auth.log | wc -l يعيد 2؛ evidence/report.txt يحوي تقريرًا مختصرًا محفوظًا في الملفات",
    ];
    d.testCases = [
      "grep failed auth.log | wc -l → 2",
      "chmod 600 secrets.txt ثم ls -l → rw-------",
      "افتح تقريرًا محفوظًا بعد إعادة ضبط الطرفية من الملفات للتحقق من نقل المحتوى؛ الصلاحيات مؤقتة",
    ];
  } else if (d.title.includes("تحليل سجل ببايثون")) {
    d.acceptanceCriteria = [
      "عدّ failed حسب عنوان المصدر فقط: 192.0.2.40=2",
      "تجاهل success وعرّف سياسة للسطر الناقص دون انهيار",
    ];
    d.testCases = [
      "الملف الأصلي → 192.0.2.40:2",
      "أضف success من المصدر نفسه: يبقى عدد الفشل 2",
      "سجل فارغ أو سطر ناقص: لا نتيجة اختراق مختلقة",
    ];
  } else if (d.title.includes("SQL Injection")) {
    d.acceptanceCriteria = [
      "اشرح لماذا يعيد OR 1=1 صفين في المثال الاصطناعي",
      "أصلح الاستعلام الثابت ليعيد صفر صفوف للبيانات الخاطئة، واشرح parameter binding في التطبيق الحقيقي",
    ];
    d.testCases = [
      "الاستعلام غير الآمن المرفق → alice وbob",
      "استعلام صحيح ببيانات خاطئة → صفر صفوف",
      "اشرح أن تغيير الأقواس وحده ليس دفاعًا عامًا عند دمج مدخلات المستخدم",
    ];
  } else if (d.title.includes("DOM XSS")) {
    d.acceptanceCriteria = [
      "استبدال innerHTML بطريقة عرض نصي للمدخل غير الموثوق",
      "المدخل <b>اسم</b> يظهر كنص حرفي، مع بقاء إدخال الاسم العادي عاملًا",
    ];
    d.testCases = [
      "الاسم طالب → نص طالب",
      "<b>اسم</b> → الأحرف كاملة لا عنصر b",
      "مدخل فارغ → ناتج فارغ دون خطأ JavaScript",
    ];
  }
  d.rubric = [
    {
      id: "requirements",
      title: "تحقيق شروط القبول",
      description: d.acceptanceCriteria.join("؛ ").slice(0, 600),
      weight: 55,
    },
    {
      id: "testing",
      title: "اختبار الحالات الأساسية والحدية",
      description: d.testCases.join("؛ ").slice(0, 600),
      weight: 30,
    },
    {
      id: "reasoning",
      title: "تفسير القرارات وحدود البيئة",
      description:
        "اربط تفسيرك بالمصدر والنتائج واشرح حدود الأداة؛ لا تُعتمد المخرجات وحدها كدرجة.",
      weight: 15,
    },
  ];
  return d;
}
