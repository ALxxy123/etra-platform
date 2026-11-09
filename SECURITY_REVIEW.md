# Mail workspace prelaunch review — 9 November 2026

Release **1.71.1** repairs four confirmed mail reliability defects: stale draft overwrites/deletions, workspace transitions during pending writes, valid mail bodies exceeding the global JSON limit, and blank sender settings suppressing fallback. **129 tests passed**, including real HTTP security boundaries and a disposable PostgreSQL concurrency suite with a restricted runtime role. Web/API builds and targeted API lint passed.

No exploitable mail-route authorization bypass, stored XSS, SQL injection or recipient disclosure was established in this scoped review. **One low-severity deepmerge upstream dependency advisory remains without a published fixed version.** A mail-route exploit path was not established; this is not a claim of zero vulnerabilities or a reassessment of unrelated historical findings.

See [the mail audit, evidence and remaining activation checks](docs/audits/2026-11-09-mail-prelaunch.md). No platform database migration, production access, push, deployment or real email delivery was performed. The mail migration was exercised only on a synthetic loopback database. Historical findings below retain their own status.

# Wallet security and financial review — 25 October 2026

Release **1.46.3** reviews wallet implementation at `8837a85` and fixes confirmed source-recovery, deleted-owner settlement, ambiguous refund retry, review-finalization, mentor snapshot and wallet read/visual defects. New PostgreSQL regressions reproduced the defects before repair. See [the wallet audit, evidence and remaining acceptance gaps](docs/wallet/audit-1.46.3.md).

The wallet's original acceptance criteria are **not all complete**: unresolved refunded-before-settlement holds, admin/reporting surfaces, partial-refund accounting policy and provider/legal activation evidence remain explicitly open. No production access or deployment was performed by this review. Passing mocked provider tests is not proof of provider finality.

# Historical platform security review — 16 October 2026

## Current summary

Release **1.39.1** remediates account, payment, learning-access, upload and privacy defects. The baseline scan recorded **13 findings: one high and twelve medium**. Twelve have code fixes and regression coverage. The exposed sandbox credential was removed from the working tree; **provider-side revocation remains required**. Deleting it does not revoke it or erase Git history.

This risk-based review covers critical flows and repository-wide automated checks. It is not a guarantee that every defect has been found. See [the dated audit](docs/audits/2026-10-16-platform-audit.md) and [release notes](docs/releases/1.39.1.md).

## Files reviewed, vulnerabilities and fixes

Reviewed API authentication/OTP, payment providers/refunds, coupons, subscriptions, ambassadors, invoices, enrollments/certificates, quizzes, sessions, verification, storage, realtime and course authorization; web callback/analytics/socket/session refresh flows; startup/Prisma/Docker; deployment/backup scripts, workflows and dependency manifests. Live checks covered health, headers, configuration presence and backup artifacts, without publishing secret values or row contents.

| Severity | Finding | Applied fix |
| --- | --- | --- |
| High | Callback ID could change an authenticated request path | Validate UUID before requests; encode path segments; browser injection regressions. |
| Medium | Concurrent checkouts exceeded coupon limits | Lock coupon and create the reserved payment in one short transaction. |
| Medium | In-flight completion restored revoked enrollment | Conditional access transition; guard issued-certificate repair as well. |
| Medium | Recovery preserved old session generation | Password, session-version increment and refresh revocation commit together. |
| Medium | Reset token could be consumed concurrently | Conditional unused/unexpired claim; also protect OTP consumption. |
| Medium | Private socket events outlived JWT expiry | Enforce finite expiry/timers and recheck before events; refresh client safely. |
| Medium | R2 signatures did not enforce MIME | Explicitly sign approved Content-Type using the real installed SDK. |
| Medium | Declared image size did not bind upload | Sign Content-Length; retain finalize metadata checks. |
| Medium | Sandbox key appeared in repository config | Removed without reproducing value; **revocation remains open**. |
| Medium | Analytics forwarded URL credentials | Strip query/hash at common event boundary and remove sensitive DOM data. |
| Medium | Mentor attendees could read peer goals | Authorize by session host/admin relationship. |
| Medium | Quiz author could attach a foreign-course lesson | Check active lesson/module/course binding on write and filter structure. |
| Medium | Self-attendance overwrote finalized absence | Serialize mentor completion/attendance and recheck time after locking. |

Additional fixes cover quiz deadlines/rollback, seat capacity, proof-approval rollback, verified refund references, waived revenue, stale refreshes, preview isolation, containers, deployment provenance and backup failure cleanup.

## Remaining risks and manual checklist

- [ ] Revoke/rotate the exposed **Tabby sandbox** credential in its dashboard. Validity was not tested; production uses a distinct key.
- [ ] Store the backup encryption passphrase in an independently recoverable owner vault. Its current local recovery copy uses Windows CurrentUser DPAPI and depends on this profile/device. See [backup operations](docs/operations/backups.md).
- [ ] Configure the optional private off-site R2 destination. A verified encrypted GitHub backup and a durable CranL safety snapshot exist; R2 backup delivery is not configured.
- [ ] Observe the real production proxy chain through authenticated diagnostics before setting TRUST_PROXY; no hop count was guessed. Verify client rate-limit separation.
- [ ] Run provider-backed acceptance with designated accounts: Google/OTP delivery, authorized payment/refund, browser R2 upload and video playback. This audit did not charge/refund real payments or email users.
- [ ] Build/start Docker images when a daemon is available; local daemon validation was unavailable. Configure error-monitoring delivery if required; Sentry is currently disabled.

Production dependency audit: zero known advisories at this date. Whole-workspace audit retains one unpatched high **development-only** braces advisory via Next ESLint/fast-glob ([advisory](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)); do not process untrusted glob patterns with development tooling. No patched release is published at this date.

Outstanding coupon holds intentionally remain while provider settlement is possible. Operator release requires provider-finality evidence; see [coupon operations](docs/operations/coupon-reservations.md). Historical small payments are not rewritten without provider evidence. Signed MIME is not a file-content malware scan.

## Validation and recommended next tools

Release gates include lint, typecheck, API/web builds, unit tests, PostgreSQL 18 integration tests and desktop/mobile Playwright. Live verification covers health, database, strict headers, no-store and CORS. Version plus a newer build timestamp is a limited fallback when hosting omits its commit SHA.

The encrypted production backup was restored into a password-authenticated, loopback-only disposable PostgreSQL 18 instance: 132 public tables, with users/payments/enrollments checked by aggregate counts. The temporary instance was stopped and its restored data removed. Production was never a restore target.

Semgrep, Gitleaks and TruffleHog executables were unavailable locally. Codex Security source review, dependency audits, focused secret-pattern search, independent review and regressions were used; unavailable tools are not passing scans. Recommended next checks are scheduled secret scanning and designated-account provider acceptance.

---

# Historical review — 12 September 2026

The document below is retained as historical context. Its readiness statements, dependency counts, backup configuration and open-item statuses are superseded by the current review above.

# مراجعة أمنية وجاهزية الإطلاق — منصة إترا

**تاريخ المراجعة:** ٢٠٢٦-٠٩-١٢ · **الإصدار:** 1.6.0

> **لماذا أُعيدت كتابة هذه الوثيقة**
>
> النسخة السابقة مؤرّخة ٢٠٢٦-٠٧-٠٢ ولم تُحدَّث بعدها، وكانت تقول نصّاً
> *"not ready for paid production launch"* وتسرد «تحقق توقيع Moyasar» بنداً
> مؤجَّلاً. وقد تغيّر الواقع تحتها: البوابة النشطة صارت StreamPay بتحقق توقيع
> كامل، وأُغلقت Moyasar في الإنتاج، وأُنجز أكثر المؤجَّل.
>
> وثيقةٌ أمنية متقادمة أسوأ من غيابها: مَن يقرؤها يبني قراره على حالةٍ انتهت.
> كل بند أدناه مربوط بموضعه في الكود ليُراجَع لا ليُصدَّق.

## الحكم الحالي

**جاهزة لاستقبال مدفوعات إنتاجية**، بشرط استيفاء [قائمة الإطلاق](#قائمة-الإطلاق)
الخاصة بضبط البيئة.

الضوابط الحرجة مغلقة في الكود لا في التعليمات: بيئة الإنتاج **ترفض الإقلاع**
ببوابة غير StreamPay، والتوقيع يُتحقَّق منه بمقارنة ثابتة الزمن، والمبلغ
يُقارَن بالمطلوب قبل منح الوصول.

## الضوابط المُتحقَّق منها

### المدفوعات

| الضابط | الموضع |
|---|---|
| توقيع HMAC-SHA256 على الـwebhook بمقارنة ثابتة الزمن (`timingSafeEqual`) | [`streampay.provider.ts:153-159`](apps/api/src/modules/payments/providers/streampay.provider.ts#L153-L159) |
| نافذة ٣٠٠ ثانية لطابع الوقت تمنع إعادة التشغيل (replay) | [`streampay.provider.ts:21`](apps/api/src/modules/payments/providers/streampay.provider.ts#L21) |
| مطابقة المبلغ الوارد بالمطلوب قبل التسوية، وتنبيه عند الاختلاف | [`payments.service.ts:468-478`](apps/api/src/modules/payments/payments.service.ts#L468-L478) |
| الإنتاج يرفض الإقلاع ما لم تكن البوابة StreamPay | [`env.validation.ts:173-175`](apps/api/src/config/env.validation.ts#L173-L175) |
| Moyasar تُغلق نفسها في الإنتاج حتى يُطبَّق تحقق توقيعها | [`moyasar.provider.ts:92-96`](apps/api/src/modules/payments/providers/moyasar.provider.ts#L92-L96) |
| بوابة الاختبار (mock) مُغلقة في الإنتاج | [`mock.provider.ts:40-41`](apps/api/src/modules/payments/providers/mock.provider.ts#L40-L41) |
| «مال بلا سجلّ» يُنبَّه عليه بدل أن يُبتلع صامتاً | [`payments.service.ts:865-873`](apps/api/src/modules/payments/payments.service.ts#L865-L873) |

### الهوية والوصول

- التسجيل العام يُنشئ حسابات `STUDENT` فقط — لا ترقية ذاتية لمرشد أو سفير.
- التحقق من JWT يُعيد تحميل المستخدم فيرفض المحذوف وغير النشط، ويقرأ الدور
  والصلاحيات من القاعدة لا من الرمز.
- تغيير الدور أو الحالة يُبطل رموز التجديد القائمة.
- صلاحيات المال مفصولة بدرجات: `FINANCE_READ` / `FINANCE_RECORD` /
  `FINANCE_REFUND` / `FINANCE_REFUND_OVERRIDE` — ومانح الأولى لا يمنح الأخيرة
  بلا قصد ([`packages/constants/src/index.ts:38-47`](packages/constants/src/index.ts#L38-L47)).
- تقارير التعلّم محجوزة للأدمن (`@Roles(ADMIN)`) لا لصلاحية المال: المحاسب لا
  شأن له بنسب الإكمال والحضور.

### السطح والترويسات

- Swagger معطَّل في الإنتاج ([`main.ts:89`](apps/api/src/main.ts#L89)).
- Socket.io مقيّد بـ`WEB_ORIGIN`.
- سياسة CSP بالهاش ومصدر ترويسات واحد ([`security-headers.ts`](apps/api/src/config/security-headers.ts)).
- Sentry يحجب الكوكيز وعناوين IP ومحتوى الحقول (`sendDefaultPii: false`)،
  ويُسقِط الحمولة الحسّاسة عبر [`sentry-scrub.ts`](apps/api/src/sentry-scrub.ts).
- PostHog لا يُحمَّل أصلاً بلا مفتاح، ويُعرِّف بالمعرّف وحده — لا بريد ولا اسم
  ([`analytics.ts:43-51`](apps/web/lib/analytics.ts#L43-L51)).

### البيانات والاستمرارية

- نسخة يومية مشفّرة بـAES256 (`gpg --symmetric`)، ونسخة خارجية على Cloudflare R2
  ([`backup.yml`](.github/workflows/backup.yml)، [`backup-db.sh`](scripts/backup-db.sh)).
- هجرات الإنتاج تُطبَّق آلياً بعد نجاح كل الفحوص، وتفشل صراحةً بلا
  `MIGRATE_DATABASE_URL` بدل أن تُتخطّى صامتة
  ([`ci.yml:193-202`](.github/workflows/ci.yml#L193-L202)).
- رفع الملفات يمرّ بروابط موقّعة (`getUploadUrl`) لا بمفتاح مكشوف للمتصفح.

### ما يحرس هذه الضوابط

مسار CI يمنع الانحدار في كل دفعة: فحص وأنواع ووحدات وبناء، ثم اختبارات e2e
تشغّل تطبيق Nest كاملاً فوق **PostgreSQL 18 حقيقي**، ثم Playwright في متصفّح
فعلي. ووظيفة e2e تضبط `REQUIRE_E2E_DATABASE=1` فيفشل كل ملف إن ضاع رابط
القاعدة — بدل أن تمرّ مئات الحالات «خضراء» وهي لم تعمل.

## بنود مفتوحة

| البند | الحالة | الأثر |
|---|---|---|
| **تحقق توقيع Moyasar** | مؤجَّل بقرار | لا أثر إنتاجي: البوابة مُغلقة في الإنتاج، والإقلاع مرفوض بغير StreamPay. يلزم قبل أي تفعيل لها. |
| **تمرين استعادة (Restore Drill)** | لم يُجرَ | نسخةٌ لم تُستعَد مرّة ليست نسخةً مُثبَتة. راجع [`docs/operations/backups.md`](docs/operations/backups.md). |
| **`BUNNY_STREAM_TOKEN_KEY`** | معلّق | روابط الفيديو الموقّعة تعتمد عليه. |
| **تدقيق التبعيات** | بند واحد منخفض الخطورة | `pnpm audit --prod --audit-level=moderate` يمرّ. |

> **تحذير تشغيلي:** نجاح وظيفة النسخ الاحتياطي **لا يعني** أن نسخة أُخذت.
> الوظيفة تبقى خضراء عمداً عند نقص الأسرار وتكتفي بـ`::warning::` وملخّص صريح
> ([`backup.yml:52-57`](.github/workflows/backup.yml#L52-L57)). تحقّق من وجود
> الأثر ومن نسخة R2 — لا من لون الوظيفة.

## قائمة الإطلاق

- [ ] ضبط أسرار الإنتاج: مفاتيح JWT، `WEB_ORIGIN`، رابط القاعدة، أسرار
      StreamPay، ورابط تسليم إعادة تعيين كلمة المرور.
- [ ] ضبط `BACKUP_DATABASE_URL` و`BACKUP_ENCRYPTION_PASSPHRASE` ومفاتيح R2،
      ثم **التحقق من أثر التشغيل نفسه**.
- [ ] إجراء تمرين استعادة كامل على قاعدة رميّة.
- [ ] ضبط `NEXT_PUBLIC_SENTRY_DSN` و`NEXT_PUBLIC_POSTHOG_KEY` في **بيئة
      البناء** — الواجهة تُصدَّر ثابتة، فالمفتاحان يُقرآن وقت البناء لا وقت
      التشغيل، وغيابهما يعني صمتاً تاماً بلا خطأ ظاهر.
- [ ] تشغيل رحلات المتصفح على بيئة تجريبية: التسجيل، الدخول، توجيه الأدوار،
      التسجيل المجاني، تشغيل الدرس، الاختبار، الواجب، التقدّم، الشهادات،
      ولوحات الأدمن والمرشد والسفير.
