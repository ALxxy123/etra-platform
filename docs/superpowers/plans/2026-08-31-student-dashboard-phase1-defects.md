# المرحلة ١: أعطال داشبورد الطالب — خطة التنفيذ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** إصلاح الأعطال الأربعة المؤكَّدة في داشبورد الطالب: انهيار الإشعارات، خلط المعسكرات بالدورات، رداءة صورة الحساب، وبقاء محرّر الأكواد المطلوب حذفه.

**Architecture:** الإصلاحات كلها في كود قائم. عطل الإشعارات يُعالَج في الطبقة المشتركة (`useBackendResource`) بتحويل نقيّ اختياري، لا بتسطيح عقد الخادم — فالترقيم في الخادم سليم ومطلوب. فصل المعسكرات تصفيةٌ في طبقة العرض. حذف محرّر الأكواد يمرّ على الواجهة ثم الباكند ثم القاعدة، وينتهي بإسقاط `'unsafe-eval'` من سياسة الأمن. صورة الحساب تُشخَّص بالمتصفّح قبل أي تعديل.

**Tech Stack:** React 19 + React Router (`apps/web/prototype`)، NestJS 11 + Prisma 7 (`apps/api`)، Vitest للاختبارات، Playwright للتدقيق البصري.

**Spec:** [`docs/superpowers/specs/2026-08-31-student-dashboard-overhaul-design.md`](../specs/2026-08-31-student-dashboard-overhaul-design.md)

## Global Constraints

- **لا يُحسب سعر في المتصفّح.** كل مبلغ من `POST /payments/quote` وحده.
- **لا يُعرض ما لا يعرفه الباكند.** لا رقم ولا حالة بلا مصدر في الخادم.
- **الاختبار قبل التنفيذ (TDD).** كل مهمة: اختبار يفشل ← تنفيذ أدنى ← اختبار ينجح ← commit.
- **العربية لغة الواجهة والتعليقات**، ورسائل الـcommit بالعربية كما في تاريخ المستودع.
- **الدفع مباشرة على `main`** بلا فروع (قاعدة المستودع).
- أوامر الاختبار من جذر المستودع: `npx vitest run <path>`.
- لا تُحذف بيانات إلا في المهمة المخصَّصة لذلك (المهمة ٧)، وبعد نسخة احتياطية.

---

## بنية الملفات

| الملف | المسؤولية | الحالة |
|---|---|---|
| `apps/web/prototype/lib/pagedResource.ts` | فكّ استجابة مُرقَّمة إلى مصفوفة عناصر | **جديد** |
| `apps/web/prototype/lib/pagedResource.spec.ts` | اختبارات الفكّ | **جديد** |
| `apps/web/prototype/lib/useBackendResource.ts` | إضافة `select` اختيارية | تعديل |
| `apps/web/prototype/pages/studentScreens.tsx` | استهلاك الإشعارات بالفكّ؛ فصل المعسكرات | تعديل |
| `apps/web/prototype/pages/student-dashboard-data.spec.ts` | حراسة الفكّ والفصل | تعديل |
| `apps/web/prototype/pages/playgroundScreen.tsx` | — | **حذف** |
| `apps/web/prototype/AppRoutes.tsx` | إزالة مسار المحرّر | تعديل |
| `apps/web/prototype/nav/config.ts` | إزالة عنصر التنقّل | تعديل |
| `apps/web/prototype/dashboard-contracts.ts` | إزالة عقد شاشة المحرّر | تعديل |
| `apps/web/prototype/lib/collaborationApi.ts` | إزالة نوع `CodeSnippet` وما يخصّه | تعديل |
| `apps/api/src/modules/playground/**` | — | **حذف** |
| `apps/api/src/app.module.ts` | إزالة `PlaygroundModule` | تعديل |
| `apps/api/src/main.ts` | إزالة تقديم الصندوق الرملي | تعديل |
| `apps/api/src/config/security-headers.ts` | إزالة `buildSandboxDirectives` و`SANDBOX_HTML` | تعديل |
| `apps/api/src/config/security-headers.spec.ts` | إثبات خلوّ السياسة من `'unsafe-eval'` | تعديل |
| `apps/web/public/sandbox/playground.html` | — | **حذف** |
| `apps/api/prisma/schema.prisma` | إسقاط `CodeSnippet` وعلاقتيه | تعديل |
| `apps/api/prisma/migrations/<ts>_drop_code_snippets/migration.sql` | هجرة الإسقاط | **جديد** |

---

## المهمة ١: فكّ الاستجابة المُرقَّمة

**Files:**
- Create: `apps/web/prototype/lib/pagedResource.ts`
- Test: `apps/web/prototype/lib/pagedResource.spec.ts`

**Interfaces:**
- Consumes: لا شيء.
- Produces: `pageItems<T>(raw: unknown): T[]` — تُستعمل في المهمتين ٢ و٣.

- [ ] **الخطوة ١: اكتب الاختبار الفاشل**

`apps/web/prototype/lib/pagedResource.spec.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { pageItems } from './pagedResource'

describe('pageItems', () => {
  it('يفكّ استجابة الخادم المُرقَّمة إلى مصفوفة عناصرها', () => {
    const raw = { items: [{ id: 'a' }, { id: 'b' }], total: 2, page: 1, pageSize: 20, totalPages: 1 }
    expect(pageItems<{ id: string }>(raw)).toEqual([{ id: 'a' }, { id: 'b' }])
  })

  it('يمرّر المصفوفة المجرّدة كما هي', () => {
    expect(pageItems([{ id: 'a' }])).toEqual([{ id: 'a' }])
  })

  /*
   * الشبكة تُعيد ما لا نتوقّعه: خطأ مُغلَّف، أو `null` من استجابة ٢٠٤.
   * القائمة الفارغة تُقرأ «لا عناصر»، أما الانهيار فيُسقط الصفحة كلّها —
   * وهو بالضبط العطل الذي جاءت هذه الدالة لإصلاحه.
   */
  it('يُعيد قائمة فارغة لأي شكل آخر بدل أن ينهار', () => {
    expect(pageItems(null)).toEqual([])
    expect(pageItems(undefined)).toEqual([])
    expect(pageItems({ message: 'خطأ' })).toEqual([])
    expect(pageItems({ items: 'ليست مصفوفة' })).toEqual([])
  })
})
```

- [ ] **الخطوة ٢: شغّل الاختبار وتأكّد أنه يفشل**

```
npx vitest run apps/web/prototype/lib/pagedResource.spec.ts
```

المتوقَّع: فشل بـ `Failed to resolve import "./pagedResource"`.

- [ ] **الخطوة ٣: اكتب أدنى تنفيذ**

`apps/web/prototype/lib/pagedResource.ts`:

```ts
/**
 * فكّ استجابة مُرقَّمة إلى مصفوفة عناصرها.
 *
 * الخادم يُعيد `{ items, total, page, pageSize, totalPages }` لكل مسار قائمة
 * طويلة (`PaginatedResult`)، بينما `useBackendResource` يُسلّم الجسم كما هو.
 * فكانت شاشة الإشعارات تنادي `.map` على كائن وتنهار، و«آخر نشاط» في الرئيسية
 * يقرأ `.length` من كائن فيراه `undefined` ويظهر فارغاً أبداً.
 *
 * تقبل المصفوفة المجرّدة أيضاً، فتبقى صالحة لو أُلغي ترقيم مسار لاحقاً.
 */
export function pageItems<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[]
  if (raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)) {
    return (raw as { items: T[] }).items
  }
  return []
}
```

- [ ] **الخطوة ٤: شغّل الاختبار وتأكّد أنه ينجح**

```
npx vitest run apps/web/prototype/lib/pagedResource.spec.ts
```

المتوقَّع: نجاح ٣ اختبارات.

- [ ] **الخطوة ٥: commit**

```bash
git add apps/web/prototype/lib/pagedResource.ts apps/web/prototype/lib/pagedResource.spec.ts
git commit -m "feat(web): أضف فكّ الاستجابة المُرقَّمة إلى مصفوفة عناصرها"
```

---

## المهمة ٢: تحويل اختياري في `useBackendResource`

**Files:**
- Modify: `apps/web/prototype/lib/useBackendResource.ts`
- Test: `apps/web/prototype/lib/useBackendResource.spec.ts` (جديد)

**Interfaces:**
- Consumes: `pageItems` من المهمة ١ (في الاختبار فقط).
- Produces: معامل `select?: (raw: unknown) => T` في `useBackendResource` — تستعمله المهمة ٣.

- [ ] **الخطوة ١: اكتب الاختبار الفاشل**

`apps/web/prototype/lib/useBackendResource.spec.ts`:

```ts
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pageItems } from './pagedResource'
import { useBackendResource } from './useBackendResource'

const backendGet = vi.hoisted(() => vi.fn())
vi.mock('./backendClient', async () => ({
  ...(await vi.importActual<typeof import('./backendClient')>('./backendClient')),
  backendGet,
}))

afterEach(() => vi.resetAllMocks())

describe('useBackendResource مع select', () => {
  it('يحوّل الجسم المُرقَّم إلى مصفوفة قبل تسليمه للشاشة', async () => {
    backendGet.mockResolvedValue({ items: [{ id: 'n1' }], total: 1, page: 1, pageSize: 20, totalPages: 1 })

    const { result } = renderHook(() =>
      useBackendResource<{ id: string }[]>({
        path: '/notifications',
        initial: [],
        isEmpty: (rows) => rows.length === 0,
        select: (raw) => pageItems<{ id: string }>(raw),
        errorMessage: 'تعذّر التحميل.',
      }),
    )

    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.data).toEqual([{ id: 'n1' }])
  })

  it('يعرض الحالة فارغةً حين لا عناصر في الصفحة', async () => {
    backendGet.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 })

    const { result } = renderHook(() =>
      useBackendResource<{ id: string }[]>({
        path: '/notifications',
        initial: [],
        isEmpty: (rows) => rows.length === 0,
        select: (raw) => pageItems<{ id: string }>(raw),
        errorMessage: 'تعذّر التحميل.',
      }),
    )

    await waitFor(() => expect(result.current.status).toBe('empty'))
  })
})
```

- [ ] **الخطوة ٢: شغّل الاختبار وتأكّد أنه يفشل**

```
npx vitest run apps/web/prototype/lib/useBackendResource.spec.ts
```

المتوقَّع: فشل تصريف TypeScript — `select` غير موجود في نوع المعاملات.

إن فشل بدل ذلك على `@testing-library/react` غير مثبَّت، ثبّته أولاً:
`npm i -D @testing-library/react` في جذر المستودع، ثم أعد التشغيل.

- [ ] **الخطوة ٣: اكتب أدنى تنفيذ**

في `apps/web/prototype/lib/useBackendResource.ts` — أضف `select` إلى نوع المعاملات وفكّه، وطبّقه على الجسم الوارد:

```ts
export function useBackendResource<T>(params: {
  path: string | null
  initial: T
  auth?: boolean
  isEmpty: (value: T) => boolean
  /**
   * تحويل نقيّ للجسم الوارد قبل تسليمه للشاشة.
   *
   * وُجد لمسارات الخادم المُرقَّمة: هي تُعيد `{ items, … }` بينما تتعامل
   * الشاشة مع مصفوفة. التحويل هنا لا في كل شاشة، فلا يُنسى في واحدة.
   */
  select?: (raw: unknown) => T
  errorMessage: string
}): ResourceState<T> & { retry: () => void } {
  const { path, initial, auth = true, isEmpty, select, errorMessage } = params
  const initialRef = useRef(initial)
  const isEmptyRef = useRef(isEmpty)
  const selectRef = useRef(select)
  const errorMessageRef = useRef(errorMessage)
  initialRef.current = initial
  isEmptyRef.current = isEmpty
  selectRef.current = select
  errorMessageRef.current = errorMessage
```

وفي جسم `useEffect` استبدل سطر النجاح بـ:

```ts
    backendGet<unknown>(path, auth)
      .then((raw) => {
        if (cancelled) return
        const transform = selectRef.current
        setState(
          resourceSuccess(
            transform ? transform(raw) : (raw as T),
            isEmptyRef.current,
          ),
        )
      })
```

- [ ] **الخطوة ٤: شغّل الاختبار وتأكّد أنه ينجح**

```
npx vitest run apps/web/prototype/lib/useBackendResource.spec.ts
```

المتوقَّع: نجاح اختبارين.

- [ ] **الخطوة ٥: تأكّد أنك لم تكسر مستهلكاً قائماً**

```
npx vitest run
```

المتوقَّع: كل الاختبارات خضراء (`select` اختيارية، والسلوك بدونها كما كان).

- [ ] **الخطوة ٦: commit**

```bash
git add apps/web/prototype/lib/useBackendResource.ts apps/web/prototype/lib/useBackendResource.spec.ts
git commit -m "feat(web): أضف تحويلاً اختيارياً للجسم الوارد في useBackendResource"
```

---

## المهمة ٣: إصلاح انهيار الإشعارات

**Files:**
- Modify: `apps/web/prototype/pages/studentScreens.tsx:114-136` (`useStudentData`) و`:1095-1103` (`StudentNotifications`)
- Test: `apps/web/prototype/pages/student-dashboard-data.spec.ts`

**Interfaces:**
- Consumes: `pageItems` (المهمة ١)، معامل `select` (المهمة ٢).
- Produces: لا شيء لمهام لاحقة.

> **نتيجة مسح المستهلكين:** فُحص كل استهلاك لمسار مُرقَّم في الواجهة. شاشات
> الإدارة (`/users`، `/courses/admin`) وصفحة الهبوط (`/courses?pageSize=24`)
> تتعامل مع الشكل المُرقَّم صحيحاً عبر أنواع مثل `AdminPaginated<T>`
> و`PublicCoursePage`. **`/notifications` وحده هو المكسور** — وهو ما تُصلحه
> هذه المهمة. لا تُعدّل بقيّة المستهلكين.

- [ ] **الخطوة ١: اكتب الاختبار الفاشل**

أضف إلى `apps/web/prototype/pages/student-dashboard-data.spec.ts` داخل `describe` القائم:

```ts
  /*
   * `GET /notifications` يُعيد `{ items, total, … }` لا مصفوفة. استهلاكه
   * مصفوفةً كان ينادي `.map` على كائن فتنهار شاشة الإشعارات، ويقرأ `.length`
   * من كائن في الرئيسية فيظهر «آخر نشاط» فارغاً أبداً.
   */
  it('unwraps the paginated notifications payload', () => {
    const notificationReads = source.split('\n').filter((line) => line.includes("'/notifications'"))
    expect(notificationReads.length).toBeGreaterThan(0)
    expect(source).toContain('pageItems')
    for (const read of notificationReads) {
      const block = source.slice(source.indexOf(read), source.indexOf(read) + 400)
      expect(block, `استهلاك ${read.trim()} بلا فكّ`).toContain('select:')
    }
  })
```

- [ ] **الخطوة ٢: شغّل الاختبار وتأكّد أنه يفشل**

```
npx vitest run apps/web/prototype/pages/student-dashboard-data.spec.ts
```

المتوقَّع: فشل — `expected source to contain 'pageItems'`.

- [ ] **الخطوة ٣: اكتب أدنى تنفيذ**

في `apps/web/prototype/pages/studentScreens.tsx` أضف الاستيراد:

```ts
import { pageItems } from '../lib/pagedResource'
```

وفي `useStudentData` غيّر مورد الإشعارات إلى:

```ts
    notifications: useBackendResource<StudentNotification[]>({
      path: '/notifications',
      initial: EMPTY_NOTIFICATIONS,
      isEmpty: noRows,
      // الخادم يُرقّم هذه القائمة — تُفكّ هنا لا في كل موضع يقرأها.
      select: (raw) => pageItems<StudentNotification>(raw),
      errorMessage: 'تعذّر تحميل إشعاراتك.',
    }),
```

وفي `StudentNotifications` غيّر المورد إلى:

```ts
  const notifications = useBackendResource<StudentNotification[]>({
    path: '/notifications',
    initial: EMPTY_NOTIFICATIONS,
    isEmpty: noRows,
    select: (raw) => pageItems<StudentNotification>(raw),
    errorMessage: 'تعذّر تحميل الإشعارات.',
  })
```

- [ ] **الخطوة ٤: شغّل الاختبارات وتأكّد أنها تنجح**

```
npx vitest run apps/web/prototype/pages/student-dashboard-data.spec.ts
```

المتوقَّع: نجاح كل الاختبارات في الملف.

- [ ] **الخطوة ٥: commit**

```bash
git add apps/web/prototype/pages/studentScreens.tsx apps/web/prototype/pages/student-dashboard-data.spec.ts
git commit -m "fix(web): فُكّ ترقيم الإشعارات فتوقّف انهيار شاشتها"
```

---

## المهمة ٤: فصل المعسكرات عن الدورات

**Files:**
- Modify: `apps/web/prototype/pages/studentScreens.tsx` — `StudentHome` (`:338-377`) و`StudentCourses` (`:515-521`)
- Test: `apps/web/prototype/pages/student-dashboard-data.spec.ts`

**Interfaces:**
- Consumes: `courseView` و`StudentCourseView.isBootcamp` القائمين.
- Produces: لا شيء لمهام لاحقة.

- [ ] **الخطوة ١: اكتب الاختبار الفاشل**

أضف إلى `apps/web/prototype/pages/student-dashboard-data.spec.ts`:

```ts
  /*
   * المعسكر ليس دورة: لا دروس فيه ولا نسبة إنجاز. عرضه في «دوراتي» كان
   * يكرّره في شاشتين، وإدخاله في متوسط التقدّم كان يخفض المتوسط بصفرٍ
   * لا معنى له.
   */
  it('keeps bootcamps out of the courses screen and the progress average', () => {
    expect(source).toContain('const teachingCourses')
    expect(source).toContain('(course) => !course.isBootcamp')
  })
```

- [ ] **الخطوة ٢: شغّل الاختبار وتأكّد أنه يفشل**

```
npx vitest run apps/web/prototype/pages/student-dashboard-data.spec.ts
```

المتوقَّع: فشل — `expected source to contain 'const teachingCourses'`.

- [ ] **الخطوة ٣: اكتب أدنى تنفيذ**

في `StudentHome` بعد `const courseCards = enrollments.data.map(courseView)`:

```ts
  /*
   * الدورات وحدها تُقاس بنسبة إنجاز. المعسكر يظهر في «معسكراتي» بجدوله
   * وجلساته، ودخوله هنا كان يكرّره ويخفض المتوسط بصفرٍ لا يعني تعثّراً.
   */
  const teachingCourses = courseCards.filter((course) => !course.isBootcamp)
```

ثم بدّل `courseCards` بـ`teachingCourses` في: `completedCount`، وقيمة «الدورات المكتملة» وتلميحها، وحساب «متوسط التقدّم». و`currentCourse` تُفضّل دورة غير مكتملة ثم تقع على أي تسجيل:

```ts
  const currentCourse =
    teachingCourses.find((course) => course.progress < 100) ??
    teachingCourses[0] ??
    courseCards[0]
```

وفي `StudentCourses`:

```ts
  const courses = useMemo(
    () =>
      enrollments.data
        .map(courseView)
        .filter((course) => !course.isBootcamp),
    [enrollments.data],
  )
```

- [ ] **الخطوة ٤: شغّل الاختبارات وتأكّد أنها تنجح**

```
npx vitest run apps/web/prototype/pages/student-dashboard-data.spec.ts
```

المتوقَّع: نجاح كل الاختبارات في الملف.

- [ ] **الخطوة ٥: commit**

```bash
git add apps/web/prototype/pages/studentScreens.tsx apps/web/prototype/pages/student-dashboard-data.spec.ts
git commit -m "fix(web): افصل المعسكرات عن «دوراتي» وعن متوسط التقدّم"
```

---

## المهمة ٥: حذف محرّر الأكواد من الواجهة

**Files:**
- Delete: `apps/web/prototype/pages/playgroundScreen.tsx`، `apps/web/public/sandbox/playground.html`
- Modify: `apps/web/prototype/AppRoutes.tsx:95,186`، `apps/web/prototype/nav/config.ts:85`، `apps/web/prototype/dashboard-contracts.ts:71-75`، `apps/web/prototype/lib/collaborationApi.ts:120`
- Test: `apps/web/prototype/dashboard-contracts.spec.ts`

**Interfaces:**
- Consumes: لا شيء.
- Produces: غياب المسار — تعتمد عليه المهمة ٦.

- [ ] **الخطوة ١: اكتب الاختبار الفاشل**

أضف إلى `apps/web/prototype/dashboard-contracts.spec.ts` في نهاية الملف:

```ts
import { readFileSync } from 'node:fs'

describe('محرّر الأكواد محذوف', () => {
  const files = [
    '../prototype/AppRoutes.tsx',
    '../prototype/nav/config.ts',
    '../prototype/dashboard-contracts.ts',
    '../prototype/lib/collaborationApi.ts',
  ]

  /*
   * الحذف الجزئي أسوأ من عدمه: رابط تنقّل باقٍ إلى مسار محذوف يعطي الطالب
   * صفحة بيضاء، وعقد شاشة باقٍ يجعل التوثيق يَعِد بما لا وجود له.
   */
  it('لا يبقى أثر للمحرّر في التنقّل ولا المسارات ولا العقود', () => {
    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      expect(source, file).not.toContain('learn/code')
      expect(source, file).not.toContain('playground')
      expect(source, file).not.toContain('Playground')
      expect(source, file).not.toContain('CodeSnippet')
    }
  })
})
```

> ملاحظة: عدّل المسارات النسبية إن كان `dashboard-contracts.spec.ts` في `apps/web/prototype/` مباشرة — عندها تصير `'./AppRoutes.tsx'` وأخواتها.

- [ ] **الخطوة ٢: شغّل الاختبار وتأكّد أنه يفشل**

```
npx vitest run apps/web/prototype/dashboard-contracts.spec.ts
```

المتوقَّع: فشل يذكر `AppRoutes.tsx` ووجود `learn/code`.

- [ ] **الخطوة ٣: نفّذ الحذف**

```bash
git rm apps/web/prototype/pages/playgroundScreen.tsx apps/web/public/sandbox/playground.html
```

ثم يدوياً:
- `AppRoutes.tsx`: احذف سطر الاستيراد `import { StudentCodePlayground } …` وسطر `<Route path="learn/code" …/>`.
- `nav/config.ts`: احذف عنصر `{ to: "/student/learn/code", … }`، واحذف `Code2` من استيراد الأيقونات إن لم يُستعمل غيره.
- `dashboard-contracts.ts`: احذف كائن عقد شاشة المحرّر بكامله (`route: "/student/learn/code"` وما يتبعه).
- `lib/collaborationApi.ts`: احذف `export type CodeSnippet` وأي دالة لا تُستعمل بعده.

- [ ] **الخطوة ٤: شغّل الاختبارات والبناء**

```
npx vitest run apps/web/prototype
npm run build --workspace apps/web
```

المتوقَّع: الاختبارات خضراء، والبناء ينجح بلا استيراد معلَّق.

- [ ] **الخطوة ٥: commit**

```bash
git add -A apps/web
git commit -m "feat(web)!: احذف محرّر الأكواد من داشبورد الطالب"
```

---

## المهمة ٦: حذف محرّر الأكواد من الباكند وإسقاط `unsafe-eval`

**Files:**
- Delete: `apps/api/src/modules/playground/` بكاملها
- Modify: `apps/api/src/app.module.ts:48,102`، `apps/api/src/main.ts:148-151,189-190`، `apps/api/src/config/security-headers.ts`
- Test: `apps/api/src/config/security-headers.spec.ts`

**Interfaces:**
- Consumes: غياب صفحة الصندوق الرملي (المهمة ٥).
- Produces: غياب `buildSandboxDirectives` — لا تعتمد عليه مهمة لاحقة.

- [ ] **الخطوة ١: اكتب الاختبار الفاشل**

في `apps/api/src/config/security-headers.spec.ts` احذف كتلة `describe('سياسة الصندوق الرملي', …)` بكاملها وضع مكانها:

```ts
describe('لا صندوق رملي بعد حذف محرّر الأكواد', () => {
  /*
   * كان `'unsafe-eval'` محصوراً في صفحة المحرّر لتشغيل كود الطالب. وقد حُذف
   * المحرّر، فبقاء الاستثناء يعني سطح هجوم بلا ميزة تبرّره.
   */
  it('لا تصدّر الوحدة باني سياسة صندوق رملي', async () => {
    const module = await import('./security-headers')
    expect(module).not.toHaveProperty('buildSandboxDirectives')
  })

  it('لا يظهر unsafe-eval في أي سياسة', () => {
    const html = buildHtmlDirectives(PROD_ENV, {
      scripts: [sourceHash('boot()')],
      styles: [sourceHash('a{}')],
    })
    expect(serializeCsp(html)).not.toContain('unsafe-eval')
    expect(serializeCsp(buildBaseDirectives(PROD_ENV))).not.toContain('unsafe-eval')
  })
})
```

واحذف `buildSandboxDirectives` من كتلة الاستيراد أعلى الملف.

- [ ] **الخطوة ٢: شغّل الاختبار وتأكّد أنه يفشل**

```
npx vitest run apps/api/src/config/security-headers.spec.ts
```

المتوقَّع: فشل — الوحدة ما زالت تصدّر `buildSandboxDirectives`.

- [ ] **الخطوة ٣: نفّذ الحذف**

```bash
git rm -r apps/api/src/modules/playground
```

ثم يدوياً:
- `app.module.ts`: احذف سطر استيراد `PlaygroundModule` وذكره في `imports`.
- `security-headers.ts`: احذف `buildSandboxDirectives` وثابت `SANDBOX_HTML`، وأزل شرط الاستثناء `if (file…endsWith(SANDBOX_HTML)) continue;` من `collectInlineHashes` (لم تعد هناك صفحة تُستثنى)، وحدّث تعليق الوحدة.
- `main.ts`: احذف `sandboxPath` و`sandboxCsp` وفرع `path.endsWith('/sandbox/playground.html')`، وأزل ما صار غير مستعمل من استيرادات `node:fs`.

- [ ] **الخطوة ٤: شغّل الاختبارات والبناء**

```
npx vitest run apps/api/src/config/security-headers.spec.ts
npm run build --workspace apps/api
```

المتوقَّع: الاختبارات خضراء، والبناء ينجح.

- [ ] **الخطوة ٥: commit**

```bash
git add -A apps/api
git commit -m "feat(api)!: احذف موديول المحرّر وأسقط unsafe-eval من سياسة الأمن"
```

---

## المهمة ٧: إسقاط جدول `code_snippets`

**Files:**
- Modify: `apps/api/prisma/schema.prisma:1596-1618` (نموذج `CodeSnippet`)، وعلاقتاه في `User` و`Lesson`
- Create: `apps/api/prisma/migrations/<timestamp>_drop_code_snippets/migration.sql`

**Interfaces:**
- Consumes: غياب كل قارئ للجدول (المهمة ٦).
- Produces: لا شيء.

> ⚠️ **هذه المهمة تُتلف بيانات ولا رجعة فيها.** لا تبدأها قبل تنفيذ الخطوة ١.

- [ ] **الخطوة ١: خذ نسخة احتياطية من الإنتاج**

استعمل أمر `pg_dump` الموثَّق لقاعدة الإنتاج (اسم القاعدة يحوي مسافة بادئة — راجع `docs/operations/`)، واحفظ الناتج خارج المستودع. تأكّد من حجم الملف قبل المتابعة.

- [ ] **الخطوة ٢: احذف النموذج والعلاقتين من المخطَّط**

في `apps/api/prisma/schema.prisma`:
- احذف كتلة `model CodeSnippet { … }` بكاملها.
- في `model User` احذف سطر العلاقة `snippets CodeSnippet[] @relation("SnippetAuthor")` (ابحث عن `SnippetAuthor`).
- في `model Lesson` احذف سطر العلاقة إلى `CodeSnippet`.

- [ ] **الخطوة ٣: ولّد الهجرة**

```
npx prisma migrate dev --name drop_code_snippets --schema apps/api/prisma/schema.prisma
```

توليد الهجرة في هذا المستودع يتطلّب موافقة صريحة عند السؤال — وافق، وتأكّد أن `migration.sql` الناتج يحوي `DROP TABLE "code_snippets"` ولا شيء غيره.

- [ ] **الخطوة ٤: تأكّد أن الباكند يبني ويعمل**

```
npx prisma generate --schema apps/api/prisma/schema.prisma
npm run build --workspace apps/api
npx vitest run apps/api
```

المتوقَّع: الثلاثة تنجح.

- [ ] **الخطوة ٥: commit**

```bash
git add apps/api/prisma
git commit -m "feat(api)!: أسقط جدول code_snippets بعد حذف المحرّر"
```

---

## المهمة ٨: تشخيص صورة الحساب وإصلاحها

**Files:**
- Test: `apps/web/prototype/components/Avatar/Avatar.spec.tsx` (جديد — يُكتب **بعد** التشخيص)
- Modify: يُحدَّد بعد التشخيص (`Avatar.css` أو `Avatar.tsx` أو `IMAGE_SPECS.avatar`)

**Interfaces:**
- Consumes: لا شيء.
- Produces: لا شيء.

> لا يُكتب إصلاح قبل دليل. مسار الرفع فُحص وهو سليم (قصّ، 800×800، WebP q0.9، تنعيم `high`)، فالعيب في العرض.

- [ ] **الخطوة ١: شغّل التطبيق**

شغّل الـAPI على قاعدة التطوير المحلية (منفذ 55432) والواجهة، وسجّل الدخول بحساب طالب له صورة.

- [ ] **الخطوة ٢: اجمع الدليل**

بـPlaywright على `/student/profile` و`/student/achievements`، اقرأ لكل عنصر صورة:

```js
const el = document.querySelector('.etra-avatar img')
console.log({
  natural: [el.naturalWidth, el.naturalHeight],
  rendered: [el.clientWidth, el.clientHeight],
  dpr: window.devicePixelRatio,
  fit: getComputedStyle(el).objectFit,
  src: el.currentSrc,
})
```

- [ ] **الخطوة ٣: اكتب الاستنتاج قبل أي تعديل**

سجّل في وصف الـcommit أيّ الأسباب ثبت: تكبيرٌ فوق الدقّة الطبيعية، أو `object-fit` مفقود يمطّط الصورة، أو مقاس CSS يتجاوز `SIZE_PX`، أو مصدر آخر. **إن لم يثبت عيب، قل ذلك ولا تعدّل شيئاً.**

- [ ] **الخطوة ٤: اكتب اختباراً يثبّت السبب المُثبت**

مثال إن كان السبب `object-fit` مفقوداً:

```tsx
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Avatar } from './Avatar'

describe('Avatar', () => {
  it('يقصّ الصورة بدل تمطيطها', () => {
    const { container } = render(<Avatar name="أحمد" src="/a.webp" size="xl" />)
    const img = container.querySelector('img')!
    expect(getComputedStyle(img).objectFit).toBe('cover')
  })
})
```

- [ ] **الخطوة ٥: شغّل الاختبار وتأكّد أنه يفشل، ثم أصلح السبب، ثم تأكّد أنه ينجح**

```
npx vitest run apps/web/prototype/components/Avatar
```

- [ ] **الخطوة ٦: commit**

```bash
git add apps/web/prototype/components/Avatar
git commit -m "fix(web): أصلح عرض صورة الحساب — <السبب المُثبت>"
```

---

## المهمة ٩: تدقيق المرحلة بالمتصفّح

**Files:**
- Create: `docs/superpowers/plans/2026-08-31-student-dashboard-phase1-audit.md` (تقرير)

- [ ] **الخطوة ١: شغّل المنصة كاملة محلياً**

الـAPI على قاعدة التطوير (منفذ 55432) والواجهة، بحساب طالب له تسجيل في دورة ومعسكر معاً.

- [ ] **الخطوة ٢: مُرّ على كل مسارات `/student`**

`/student`، `/courses`، `/bootcamps`، `/progress-map`، `/assignments`، `/sessions-calendar`، `/live-sessions`، `/certificates`، `/invoices`، `/achievements`، `/verification`، `/community`، `/chat`، `/notifications`، `/profile`، `/support`.

لكل مسار سجّل: أخطاء الكونسول، نداءات API الفاشلة (الحالة والمسار)، الروابط المكسورة، وحالات الفراغ/الخطأ التي تظهر بلا داعٍ.

- [ ] **الخطوة ٣: تأكّد صراحةً من إصلاحات هذه المرحلة**

- `/student/notifications` يعرض قائمة ولا ينهار.
- «آخر نشاط» في `/student` يعرض إشعارات حقيقية.
- `/student/courses` لا يعرض المعسكر، و`/student/bootcamps` يعرضه.
- `/student/learn/code` يُعيد «غير موجود» ولا رابط له في القائمة الجانبية.

- [ ] **الخطوة ٤: اكتب التقرير وسلّمه**

اكتب كل عيب وجدته — بما لم يكن في نطاق هذه المرحلة — بمساره وسببه المرجَّح، **قبل** إصلاح أي شيء منه. العيوب خارج النطاق تدخل خطة المرحلة التالية.

- [ ] **الخطوة ٥: commit**

```bash
git add docs/superpowers/plans/2026-08-31-student-dashboard-phase1-audit.md
git commit -m "docs: تقرير تدقيق المرحلة الأولى لداشبورد الطالب"
```

---

## ما بعد هذه الخطة

- **المرحلة ٢** (خصم الطالب وإشهاره قبل الدفع) — خطة مستقلّة تُكتب بعد اعتماد نتيجة هذه المرحلة.
- **المرحلة ٣** (مجتمع المعسكرات والتجميل) — خطة مستقلّة، وتعتمد على إصلاح الإشعارات هنا.
