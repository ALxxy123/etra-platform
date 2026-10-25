# واجهة محاكي شبكات إترا

مكون React/TypeScript قابل للتضمين. يعتمد React 19، React Flow، وxterm.js المحمّل في المتصفح فقط. يستقبل `client: SimulatorClient`؛ لا يرسل حالة أجهزة أو درجات. الأنماط معزولة تحت `.etra-lab` وأسماء CSS مخصصة، وتدعم RTL مع bdi للمصطلحات الإنجليزية، وسطحًا متجاوبًا وحالات تحميل وخطأ وتأكيد reset/submit.

```tsx
import { NetworkSimulator } from '@etra/network-ui';
<NetworkSimulator client={authenticatedClient} onEvent={e => console.log(e.type, e.attemptId)} />
```

`onEvent` للعرض والتحليلات فقط. لا تمنح درجات منه. Next.js: أضف `@etra/network-ui` و`@etra/network-core` إلى `transpilePackages` ثم حمّل صفحة المكون كسولًا داخل حد متصفح مناسب. في Vite يجب تحويل CommonJS للمحرك من مجلد dist كما في إعداد `apps/network-lab`، وتضمينه في optimizeDeps. انظر الدليل الرئيسي للتشغيل والاختبارات.

`LabEditor` محرر تعريفات للمرشد: `definition: LabDefinition`، و`onChange(next)`، و`library: ReferenceCommand[]`. يدعم السيناريو وتوبولوجي قابلة لتعديل الأجهزة والكابلات وشروط النجاح والحل والأوامر. أنماطه معزولة تحت `.network-studio`. لا يمنح صلاحيات ولا ينشر بنفسه؛ الحفظ والتحقق والنشر من خادم مصادق كما في `docs/NETWORK_LAB_STUDIO.md`. `NetworkSimulator` يعرض metadata المثبتة في AttemptView للمحاولة المخصصة، فلا تتبدل مع النشر الجديد.
