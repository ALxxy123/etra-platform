# محاكي شبكات إترا

أُضيف إلى فرع `rayan-KSA` من `ALxxy123/etra-platform` كوحدة متكاملة مع مصادقة NestJS الحالية. مسار الطالب `/student/network-labs`، ورابطه في قائمة التعلّم. يتوفر أيضًا تطبيق مستقل للتجربة المحلية، ويستخدم نفس المحرك والواجهة. لا يحتاج المحاكي أجهزة Cisco أو صور IOS أو VMs.

## التشغيل السريع المستقل

من جذر المستودع، مع Node.js 22.19 أو أحدث وpnpm 10.33.2:

```powershell
corepack enable
corepack prepare pnpm@10.33.2 --activate
pnpm install --frozen-lockfile
pnpm dev:network-lab
```

افتح `http://127.0.0.1:5174`. الخادم المحلي على `127.0.0.1:4100`، ويتحقق من الجلسات والملكية والمدخلات. يحتفظ SQLite بالحالة وسجل الأوامر في `apps/network-lab/.local/network-lab.sqlite`. يُحفظ رمز الجلسة التجريبية في `sessionStorage`، فلا تضيع محاولاتك عند تحديث الصفحة في التبويب نفسه. تنتهي الجلسة بعد 8 ساعات؛ هذه هوية تدريب محلية لا حساب إترا. فتح تبويب جديد أو انتهاء الجلسة يبدأ هوية جديدة. لا تُمنح شهادات أو درجات LMS من النسخة التجريبية.

للبناء والتشغيل دون Vite:

```powershell
pnpm --filter @etra/network-core build
pnpm --filter @etra/network-lab build
pnpm --filter @etra/network-lab start
```

افتح `http://127.0.0.1:4100`. هذا الخادم يرفض التشغيل مع `NODE_ENV=production` ويستمع إلى loopback فقط. انشر وحدة NestJS داخل المنصة للإنتاج.

## التشغيل داخل المنصة

اتبَع `RUN.md` لإعداد PostgreSQL محليًا. استعمل `.env.example` بقيم محلية؛ لا توجّه الاختبارات إلى قاعدة الإنتاج. بعد إعداد القاعدة:

```powershell
pnpm --filter "./packages/*" build
pnpm --filter @etra/api db:generate
pnpm --filter @etra/api db:deploy
pnpm dev
```

سجّل الدخول بحساب `STUDENT` فعّال وافتح `http://localhost:3000/student/network-labs`. لكل طلب تحقق الجلسة الحالية وحالة المستخدم و`sessionVersion` عبر حارس المنصة الموجود، دون مسار تسجيل دخول بديل للمحاكي. تطبّق هجرة `20261014090000_network_labs` جدولًا جديدًا فقط. في 1.38.0 أُضيف [استوديو مرشد الشبكات](NETWORK_LAB_STUDIO.md) بهجرة إضافية وإسناد وتحرير ونشر للمشتركين. لا تعدّل هذه الإضافات درجات الدروس أو شهادات المعسكر تلقائيًا.

## البنية

- `packages/network-core`: أنواع الحالة، parser، محرك الاتصال، ثلاثة سيناريوهات، تقييم، إعادة تشغيل سجل المحاولة، SDK. لا ينفذ shell ولا يتصل بأجهزة أو IPs خارج المحاكاة.
- `packages/network-ui`: واجهة React/TypeScript قابلة للتضمين، React Flow للأجهزة والروابط، وxterm.js للطرفية، ومحرر `LabEditor` للمرشد. تحريك الجهاز في محاولة الطالب يغيّر العرض فقط؛ المرشد يعدل الكابلات والأجهزة في تعريف المسودة قبل النشر. كابلات كل محاولة مقيمة ثابتة وفق نسختها.
- `apps/api/src/modules/network-labs`: وحدة المنصة، مصادقة الأدوار الحالية، ملكية المحاولات، حفظ PostgreSQL، صلاحية المعسكر عند الربط.
- `apps/network-lab`: تشغيل مستقل محلي مع SQLite وجلسات تجريبية، لا يعتمد على باقي المنصة.

كل جهاز له `running-config` و`startup-config`، منافذ وحالة إدارية وVLANs وإعداد Trunk وعناوين IP عند انطباقها وجدول MAC ومعدادات محاكاة. جلسة CLI منفصلة لكل جهاز: user EXEC، privileged EXEC، global config، interface، VLAN. `reload` يعيد إعدادات الحفظ؛ `reset` يعيد السيناريو الأولي ويزيد generation دون حذف تاريخ الأوامر. التسليم يغلق المحاولة؛ التدريب التالي يبدأ محاولة جديدة.

الاتصال يتحقق من كابلات حقيقية داخل النموذج، منافذ طرفي الرابط، VLAN ingress/egress، وجود VLAN، allowed VLANs وnative VLAN، الشبكة الفرعية ومسار العودة. السويتشات تعبر الإطارات بين المنافذ؛ الراوتر يربط شبكتين متصلتين مباشرة عند ضبط بوابة الحاسبين. لا يرسل `ping` حزمًا إلى الشبكة الخارجية. جدول MAC يتعلم مصادر المسار الناجح؛ لا يمثل توقيت ARP/STP أو كل آليات flooding في IOS.

## الأوامر المدعومة

| الوضع | الأوامر |
|---|---|
| user/privileged EXEC | `enable`, `disable`, `ping <IPv4>`, `show interfaces`, `show interfaces status`, `show interfaces trunk`, `show interfaces <interface>`, `show ip interface brief`, `show vlan brief`, `show mac address-table` |
| privileged EXEC | `configure terminal`, `show running-config`, `show startup-config`, `copy running-config startup-config`, `write memory`, `reload`, `clear mac address-table dynamic` |
| global config | `hostname <name>`, `interface <name>`, `vlan <id>`, `no vlan <id>` |
| interface | `shutdown`, `no shutdown`, `description <text>`, `switchport mode access/trunk`, `switchport access vlan <id>`, `switchport trunk native vlan <id>`, `switchport trunk allowed vlan <list/all/none>`, `... add <list>`, `... remove <list>` |
| VLAN | `name <name>` |
| Router interface | `ip address <IPv4> <mask>`, `no ip address` |
| PC EXEC | `ipconfig`, `ip address <IPv4> <mask>`, `ip default-gateway <IPv4>` |
| المشترك | `?`, `help`, `exit`, `end`, `do <show/ping/save command>` في أوضاع config |

تدعم أسماء المنافذ الكاملة و`Gi0/1` أو `g0/1`. الاختصارات المحددة `en`, `conf t`, `int`, `sh`, `run`, `start`, `shut`, `wr mem`، وليست خوارزمية اختصار شاملة لكل IOS. `copy run start` غير مدعوم؛ استخدم الصيغة الكاملة. أوامر السويتش لا تعمل على الراوتر والعكس. إنشاء VLAN 1 ممكن وحذفها مرفوض. تعيين access VLAN غير موجودة مسموح كإعداد لكن يمنع المرور حتى إنشائها. Terminal يحفظ حالات الأوضاع على الخادم؛ نص الشاشة مؤقت عند الانتقال بين الأجهزة. يدعم اللصق المتعدد، ↑↓ للسجل، Backspace، Ctrl+C وCtrl+Z. لا يدعم تحرير السطر بالأسهم الجانبية أو autocomplete؛ `?` يعرض المساعدة.

ليست نسخة IOS كاملة: لا DHCP/DNS/NAT/ACL/STP/OSPF/EIGRP/BGP، ولا SSH/Telnet/console passwords، ولا SVI أو subinterfaces أو multi-router/static routes، ولا IPv6 أو `/31` و`/32`. المنفذ `connected` يعكس وصلة مادية فعالة في النموذج، لا نجاح VLAN أو IP. التوصيل مصمم للسيناريوهات الحالية؛ تغيير topology عبر العميل ليس مدعومًا في المحاولات المقيمة.

## السيناريوهات والتقييم

1. `vlan`: VLAN 10 باسم TRAINING و20 باسم GUEST، تخصيص منافذ PC1/PC2/PC3، وصول الحاسبين وعزل الضيف، مع بقاء عناوين IP الأصلية والمنفذ نشطًا، ثم حفظ SW1.
2. `trunk`: إصلاح Gi0/4 في طرفي SW1/SW2، السماح بـ10 و20، Native VLAN 1، وصول PC1/PC2 وحفظ السويتشين. السماح بكل VLANs صالح لكنه ليس ممارسة least privilege.
3. `shutdown`: اكتشاف منفذ Gi0/2 المتوقف وتفعيله مع بقاء العناوين، التحقق من الاتصال والحفظ.

الدرجة نسبة اختبارات الحالة الناجحة، و`passed` يتطلب نجاح جميع الاختبارات، وليس فقط وصول ping. لا يعتمد التقييم على مطابقة تسلسل أوامر الحل. التلميحات تدريجية ولا تخصم نقاطًا في هذا الإصدار. لكل محاولة حد 5000 حدث ولكل مستخدم حد 20 محاولة مفتوحة داخل المنصة؛ يحمي حد معدل المنصة API أيضًا.

## الأمان والتحقق

الخادم يقبل الأوامر ومعرّف الجهاز وrevision فقط؛ لا يقبل state أو score أو passed أو userId. تُرفض الحقول الإضافية والأوامر الأطول من 256 محرفًا أو المحارف غير ASCII/التحكم. لا يوجد eval أو تنفيذ نظام. تحقق ملكية المحاولة مطلوب للقراءة والأوامر والتسليم والتحقق وسجل الأحداث. حفظ الحالة والدرجة والأحداث يتم بعملية compare-and-swap ذرية على revision/status/userId؛ الطلب المتكرر أو المتزامن يعيد 409، دون فقد تغييرات محفوظة.

قبل التسليم يعيد الخادم تشغيل أحداثه ليتأكد أن حالة الأجهزة والأوضاع متسقة مع السجل. `GET .../verify` يعيد `verified` والنتيجة فقط إذا كان السجل والحالة والدرجة متطابقين. هذا فحص اتساق وحماية من نتائج العميل، وليس دليلًا مشفرًا على مهارة بشرية: يستطيع المتعلم الاستعانة بحلول أو كتابة أوامر عبر API، والأحداث ليست مقاومة لمدير قاعدة بيانات يملك تعديلها معًا. لا تعتمد على event في المتصفح أو screenshot لمنح درجة أو شهادة. الجهة المانحة تقرأ النتيجة المحفوظة من الخدمة الموثوقة تحت صلاحيات الخادم المناسبة؛ لا يوجد رابط مشاركة درجات عام.

عند الربط بمعسكر، تُفحص ملكية تسجيل ACTIVE/COMPLETED وعدم انتهاء الوصول وحذف المعسكر وحالته المنشورة عند إنشاء المحاولة وقراءتها وكل تغيير. صفحة سجل المحاولات تعرض النتائج التاريخية التي تخص المستخدم حتى بعد انتهاء المعسكر؛ فتح محاولة مرتبطة يتطلب وصولًا ساريًا. المختبرات المجانية عامة لكل طالب مصادق. جدول `network_lab_attempts` له معرّفات user/course منفصلة بلا cascade حتى لا يمس حذف محتوى آخر سجلات التدريب؛ تنظيف/إخفاء بيانات الحسابات المحذوفة يتبع سياسة الاحتفاظ التي تحددها المنصة.

## الاختبارات

```powershell
pnpm --filter "./packages/*" build
pnpm --filter @etra/api db:generate
pnpm test:network-lab
pnpm typecheck
pnpm build:all
```

اختبارات الوحدة والخادم تغطي حلول السيناريوهات، VLAN/trunk/native mismatch، فصل الكابل، الإغلاق، التوجيه المتصل، العناوين غير الصالحة، الحفظ/reload/reset، MAC، رفض تزوير الدرجة، IDOR، stale revision، عدم تعديل التسليم وإعادة تشغيل السجل. اختبارات SQLite تفتح HTTP محليًا وقاعدة مؤقتة؛ قد تحتاج صلاحية loopback في البيئات المعزولة.

لاختبار وحدة NestJS عبر قاعدة PostgreSQL المحلية وحسابي طالب موجودين:

```powershell
$env:NETWORK_LAB_QA_BASE_URL='http://127.0.0.1:4000/api'
$env:NETWORK_LAB_QA_EMAIL='your-first-local-student@example.test'
$env:NETWORK_LAB_QA_OTHER_EMAIL='your-second-local-student@example.test'
$env:NETWORK_LAB_QA_PASSWORD='your-local-test-password'
node scripts/verify-network-lab.mjs
```

يتطلب الحسابان إكمال OTP أو إعفاء اختبار محلي مضبوط. يكتب محاولات تدريب فقط ويرفض عناوين قواعد/خوادم خارج localhost. لا يطبع رموز الدخول.

## الدمج وإكمال الربط

اقرأ `packages/network-core/README.md` لعقد SDK. `StudentNetworkLabs` يستخدم `backendGet/backendPost` الموجودين وتجديد جلسة المنصة تلقائيًا. افتح `/student/network-labs?courseId=<UUID>` لربط كل محاولة جديدة بمعسكر فعلي. `onEvent` في المكون إشعار للواجهة فقط، يتضمن نوع الحدث ومعرف المحاولة ولا يعتبر مصدر درجة.

قبل احتساب المختبر ضمن إكمال درس/معسكر أو شهادة يلزم تحديد: (1) معرفات المعسكر/الدرس المرتبطة بكل scenario، (2) وزن الدرجة وسياسة المحاولات واحتساب أفضل/آخر نتيجة، (3) صلاحية المرشد والأدمن للاطلاع، (4) هل المختبر شرط إتمام وشهادة أم نشاط اختياري، (5) مدة الاحتفاظ بالأوامر والنتائج. هذه السياسات غير موجودة في الكود الحالي، لذلك لم يُغيّر `LessonProgress` أو `Enrollment.progressPercent` أو يفتح طريقًا عامًا لكتابة درجاتها. الربط التالي يتم داخل Nest service موثوقة تقرأ محاولة submitted/verified تخص التسجيل، وبمعاملة قاعدة بيانات idempotent keyed by attemptId. لا تُرفع نتيجة من المتصفح إلى مسار progress عام.

إضافة LMS آخر: حزمة المحرك منفصلة عن Prisma وNest، والواجهة تستقبل `SimulatorClient` بأي transport مصادق. يلزم خادم موثوق يثبت الهوية والصلاحية ويخزن المحاولات ويطبق نفس revision/ownership والتحقق. النسخة المحلية لا توفر مصادقة إنتاج عامة أو webhook درجات؛ لا تنشرها خلف proxy باعتبارها خدمة LMS.
