# حزمة تعريفات لابات إترا

مدخل المتصفح الآمن هو `@etra/guidance-labs/browser`، ويصدر schema وأمثلة التدريب العامة ومحرك الطرفية فقط. المدخل الجذري `@etra/guidance-labs` للخادم/أدوات البناء، لأنه يصدر سجل القوالب وحلولها الخاصة. لا تستورده في prototype. اختبارات الفصل وفحص حزم الإنتاج يراقبان هذا الحد؛ القوالب العامة التي تُنشر في مستودع مفتوح ليست أسرارًا ضد من يملك المصدر، بينما حلول المرشد المخصصة تحفظ في DB.

حزمة TypeScript مشتركة بين واجهة الطالب واستوديو المرشد وخادم المنصة. تعريفات Zod صارمة، قوالب البداية العشرة، تنظيف Notebook، حجب المرجع الخاص، وروابط Colab/Figma ومعايير المراجعة.

```ts
import { LAB_TEMPLATES, definitionSchema, publicDefinition } from '@etra/guidance-labs';
const definition = definitionSchema.parse(LAB_TEMPLATES[0]!.definition);
const studentCopy = publicDefinition(definition);
```

`pnpm --filter @etra/guidance-labs build` ينتج CommonJS وtypes في dist. الحزمة ليست سلطة منح درجة أو تحقق مستخدم؛ API الرسمي يقوم بذلك ولا يسمح بأن يرسل العميل score/passed. لا تنفيذ Python/Backend فيها. تعديل القوالب يؤثر فقط في إنشاء لاب جديد، لا المنشور ولا محاولات قائمة.

التشغيل وعقد API والصلاحيات والحدود بالعربية في [دليل لابات الإرشاد](../../docs/GUIDANCE_LABS.md).
