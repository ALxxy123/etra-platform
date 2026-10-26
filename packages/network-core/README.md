# محرك محاكي إترا وSDK

حزمة TypeScript مستقلة عن الشبكة والواجهات وPrisma. البناء `pnpm --filter @etra/network-core build`. تحتاج الواجهة إلى `createSimulatorClient`، والخادم إلى دوال المحاولة والحالة.

```ts
import { createSimulatorClient, type LabTransport } from '@etra/network-core';
const request: LabTransport = async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> => {
  // أعِد T بعد فك مغلف {success, data} من transport المصادق الخاص بتطبيقك.
  return yourAuthenticatedTransport<T>(method, path, body);
};
const client = createSimulatorClient(request, optionalCourseId);
const attempt = await client.create('vlan');
const next = await client.command(attempt.id, 'sw1', 'enable', attempt.revision);
const checked = await client.verify(attempt.id);
```

المسارات، تحت `/api` في المنصة:

| الطلب | المدخل |
|---|---|
| GET `/network-labs/scenarios` | قائمة السيناريوهات العامة للطالب |
| GET `/network-labs/attempts` | آخر 30 محاولة تخص الطالب والتقدم المسجل |
| POST `/network-labs/attempts` | `{scenarioId, courseId?}` |
| GET `/network-labs/attempts/:id` | الحالة والأوضاع والتقييم إن سُلّمت |
| POST `/network-labs/attempts/:id/commands` | `{deviceId, command, revision}` |
| POST `/network-labs/attempts/:id/reset` | `{revision}` |
| POST `/network-labs/attempts/:id/submit` | `{revision}` |
| GET `/network-labs/attempts/:id/events` | أحداث مرتبة: sequence/type/at/deviceId/command/ok/generation |
| GET `/network-labs/attempts/:id/verify` | `{attemptId, verified, status, evaluation?}` |

الحالة في `AttemptView`: id/scenarioId/revision/generation/state/sessions/status/startedAt/evaluation?؛ بيانات owner والأحداث لا تدخل الاستجابة العادية. تعيد الأوامر `{attempt, result: {output, prompt, ok, changed}}`. النتائج التشغيلية مثل ping الفاشل أو أمر غير مدعوم تعيد `result.ok`/output؛ المدخلات الخبيثة وrevision الخاطئ تُرفض HTTP. أخطاء 401/403/404/409/429 موثقة في دليل المشروع؛ اقرأ 409 ثم حدّث الحالة، ولا تعِد أمرًا تغييريًا تلقائيًا دون التأكد من قبوله السابق.

الخادم يستدعي `newAttempt` و`commandAttempt/resetAttempt/submitAttempt` ويخزّن الحالة ذريًا. هذه دوال pure process memory وليست وحدها نظام مصادقة أو تخزين. `verifyAttempt` يعيد تشغيل الأحداث لكشف عدم اتساق البيانات، ولا يقبل receipt أو grade من العميل. عقد الـAPI الإضافي لنظام خارجي يحدده مستهلك SDK، وليس افتراضًا عن LMS مجهول. نطاق IOS والمحدوديات وسياسات الربط في `docs/NETWORK_SIMULATOR.md`.

التأليف: `labDefinitionSchema.parse(raw)` يتحقق من أجهزة/منافذ/روابط وشروط ومرجع أوامر وحل. `newAttempt(id,userId,'lab:<UUID>',definition)` يثبت نسخة تعريف داخلية؛ `publicView` يحذفها ويعيد `scenario` metadata دون الحل والشروط الداخلية. `stateFromDefinition` يولّد حالة جديدة، و`evaluateDefinition` يقيمها، و`testDefinition` يختبر الحل قبل النشر. `executeWithReference` ينفذ توسعات آمنة ذرية إلى CLI المدعوم. خادم المنصة يسمح بمعرفات مخصصة عبر `createBody(raw,true)`؛ خادم التجربة المحلية يبقى على الحالات الأساسية فقط. لا تعتمد على تحقق المتصفح وحده. عقد صلاحيات الإسناد والنشر في `docs/NETWORK_LAB_STUDIO.md`.
