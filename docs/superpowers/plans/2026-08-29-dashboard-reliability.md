# Dashboard Reliability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every student, mentor, ambassador, and admin dashboard route distinguish real empty data from failures, remove invented facts, and expose only controls backed by working API actions.

**Architecture:** Replace the lossy `useBackendData` hook with a typed resource-state contract rendered through shared dashboard state components. Add static dashboard contracts that fail on fixture imports and inert controls, then migrate each role surface and add the missing mentor/admin read models needed by existing routes. Verify role behavior through the real Nest application and an isolated PostgreSQL test database.

**Tech Stack:** React 19, React Router 7, TypeScript 5.7, NestJS 11, Prisma 7, PostgreSQL 18, Vitest 3, Supertest.

## Global Constraints

- Production data is authoritative; request errors must never render as empty data.
- Subscriptions remain discontinued and must not reappear in dashboard copy or navigation.
- Ambassador commission must not be promised for one-time purchases until the backend records it.
- No production test accounts or production seed data.
- Preserve existing unrelated working-tree changes; commit only files touched by the current task.
- Use Arabic RTL copy, keyboard-accessible controls, and explicit loading, empty, error, unauthorized, and forbidden states.

---

## File Structure

- `apps/web/prototype/lib/backendResource.ts`: resource-state domain model.
- `apps/web/prototype/lib/useBackendResource.ts`: stable React data hook with retry.
- `apps/web/prototype/components/ResourceState/ResourceState.tsx`: shared dashboard loading/error/empty presentation.
- `apps/web/prototype/components/ResourceState/ResourceState.css`: state presentation styles.
- `apps/web/prototype/dashboard-contracts.ts`: route, API, role, and action inventory.
- `apps/web/prototype/dashboard-contracts.spec.ts`: static guards against fixture data and inert controls.
- `apps/web/prototype/pages/{student,mentor,ambassador,admin}*.tsx`: role migrations and working actions.
- `apps/api/src/modules/users/users.{controller,service}.ts`: mentor-authorized student detail read model.
- `apps/api/src/modules/reports/reports.{controller,service}.ts`: mentor-owned earnings read model.
- `apps/api/test/dashboard-flows.e2e.spec.ts`: role and dashboard API coverage on a disposable database.

---

### Task 1: Complete the resource-state contract

**Files:**
- Modify: `apps/web/prototype/lib/backendResource.ts`
- Modify: `apps/web/prototype/lib/backendResource.spec.ts`
- Modify: `apps/web/prototype/lib/useBackendResource.ts`
- Create: `apps/web/prototype/lib/useBackendResource.spec.ts`

**Interfaces:**
- Produces: `ResourceState<T>` with `loading | success | empty | error | unauthorized | forbidden`.
- Produces: `useBackendResource<T>(params): ResourceState<T> & { retry(): void }`.

- [ ] **Step 1: Write failing resource-state tests**

Add these cases to `backendResource.spec.ts`:

```ts
it('maps 401 and 403 to states that are not empty', () => {
  expect(resourceFailure([], 'انتهت الجلسة', 401).status).toBe('unauthorized')
  expect(resourceFailure([], 'لا تملك صلاحية', 403).status).toBe('forbidden')
})

it('keeps other failures retryable errors', () => {
  expect(resourceFailure([], 'تعذر الاتصال', 503)).toEqual({
    status: 'error',
    data: [],
    error: 'تعذر الاتصال',
    errorStatus: 503,
  })
})
```

Create `useBackendResource.spec.ts` with a source-level regression test for stable callbacks:

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./useBackendResource.ts', import.meta.url), 'utf8')

describe('useBackendResource', () => {
  it('does not put inline isEmpty or errorMessage callbacks in effect dependencies', () => {
    expect(source).toContain('const isEmptyRef = useRef(isEmpty)')
    expect(source).toContain('const errorMessageRef = useRef(errorMessage)')
    expect(source).not.toMatch(/\[[^\]]*isEmpty[^\]]*\]/)
    expect(source).not.toMatch(/\[[^\]]*errorMessage[^\]]*\]/)
  })
})
```

- [ ] **Step 2: Run the tests and verify RED**

Run:

```powershell
pnpm exec vitest run apps/web/prototype/lib/backendResource.spec.ts apps/web/prototype/lib/useBackendResource.spec.ts
```

Expected: FAIL because 401/403 are still returned as `error` and the hook has no refs.

- [ ] **Step 3: Implement status mapping and stable hook dependencies**

Use this domain model in `backendResource.ts`:

```ts
export type ResourceState<T> =
  | { status: 'loading'; data: T; error: null; errorStatus: null }
  | { status: 'success'; data: T; error: null; errorStatus: null }
  | { status: 'empty'; data: T; error: null; errorStatus: null }
  | { status: 'error'; data: T; error: string; errorStatus: number | null }
  | { status: 'unauthorized'; data: T; error: string; errorStatus: 401 }
  | { status: 'forbidden'; data: T; error: string; errorStatus: 403 }

export function resourceFailure<T>(data: T, error: string, status: number | null = null): ResourceState<T> {
  if (status === 401) return { status: 'unauthorized', data, error, errorStatus: 401 }
  if (status === 403) return { status: 'forbidden', data, error, errorStatus: 403 }
  return { status: 'error', data, error, errorStatus: status }
}
```

In `useBackendResource.ts`, import `useRef` and stabilize function/text inputs:

```ts
const isEmptyRef = useRef(isEmpty)
const errorMessageRef = useRef(errorMessage)
isEmptyRef.current = isEmpty
errorMessageRef.current = errorMessage

// inside the promise handlers
setState(resourceSuccess(data, isEmptyRef.current))
setState(resourceFailure(
  initial,
  backendErrorMessage(error, errorMessageRef.current),
  error instanceof BackendError ? error.status : null,
))

// effect dependencies
}, [auth, initial, path, retryKey])
```

- [ ] **Step 4: Run the focused tests and all existing backend-resource consumers**

Run:

```powershell
pnpm exec vitest run apps/web/prototype/lib/backendResource.spec.ts apps/web/prototype/lib/useBackendResource.spec.ts apps/web/prototype/pages/editorial/landing-derived-state.spec.ts apps/web/prototype/lib/bootcamps.spec.ts
```

Expected: PASS.

- [ ] **Step 5: Commit the resource contract**

```powershell
git add apps/web/prototype/lib/backendResource.ts apps/web/prototype/lib/backendResource.spec.ts apps/web/prototype/lib/useBackendResource.ts apps/web/prototype/lib/useBackendResource.spec.ts
git commit -m "fix(web): preserve dashboard request failures"
```

---

### Task 2: Add shared dashboard state UI

**Files:**
- Create: `apps/web/prototype/components/ResourceState/ResourceState.tsx`
- Create: `apps/web/prototype/components/ResourceState/ResourceState.css`
- Create: `apps/web/prototype/components/ResourceState/ResourceState.spec.ts`
- Modify: `apps/web/app/layout.tsx`

**Interfaces:**
- Consumes: `ResourceState<T>` and `retry()` from Task 1.
- Produces: `DashboardResourceState({ state, emptyTitle, emptyDescription, onRetry, children })`.

- [ ] **Step 1: Write a failing component contract test**

Create `ResourceState.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./ResourceState.tsx', import.meta.url), 'utf8')

describe('DashboardResourceState', () => {
  it('has distinct accessible states and a retry action', () => {
    expect(source).toContain("state.status === 'loading'")
    expect(source).toContain("state.status === 'empty'")
    expect(source).toContain("state.status === 'error'")
    expect(source).toContain("state.status === 'forbidden'")
    expect(source).toContain('aria-live="polite"')
    expect(source).toContain('onClick={onRetry}')
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/components/ResourceState/ResourceState.spec.ts
```

Expected: FAIL because the component does not exist.

- [ ] **Step 3: Implement the shared component**

Create `ResourceState.tsx`:

```tsx
import type { ReactNode } from 'react'
import { AlertTriangle, LockKeyhole, RotateCcw } from 'lucide-react'
import type { ResourceState } from '../../lib/backendResource'
import { Button } from '../Button/Button'
import { EmptyState } from '../EmptyState/EmptyState'
import { Skeleton } from '../Skeleton/Skeleton'
import './ResourceState.css'

type Props<T> = {
  state: ResourceState<T>
  emptyTitle: string
  emptyDescription?: string
  onRetry: () => void
  children: (data: T) => ReactNode
}

export function DashboardResourceState<T>({ state, emptyTitle, emptyDescription, onRetry, children }: Props<T>) {
  if (state.status === 'loading') {
    return <div className="dashboard-resource dashboard-resource--loading" aria-live="polite" aria-label="جارٍ تحميل البيانات"><Skeleton variant="title" /><Skeleton /><Skeleton /></div>
  }
  if (state.status === 'empty') {
    return <EmptyState title={emptyTitle} description={emptyDescription} />
  }
  if (state.status === 'forbidden') {
    return <EmptyState icon={<LockKeyhole aria-hidden />} title="لا تملك صلاحية لعرض هذه البيانات" description={state.error} />
  }
  if (state.status === 'unauthorized') return null
  if (state.status === 'error') {
    return <div className="dashboard-resource dashboard-resource--error" role="alert"><AlertTriangle aria-hidden /><p>{state.error}</p><Button variant="secondary" onClick={onRetry}><RotateCcw size={16} aria-hidden /> إعادة المحاولة</Button></div>
  }
  return <>{children(state.data)}</>
}
```

Add the stylesheet import to `apps/web/app/layout.tsx`:

```ts
import '../prototype/components/ResourceState/ResourceState.css';
```

- [ ] **Step 4: Add focused styles and verify**

Create `ResourceState.css` with existing tokens only:

```css
.dashboard-resource { min-height: 10rem; display: grid; place-items: center; gap: 12px; padding: 24px; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); }
.dashboard-resource--loading { align-content: center; }
.dashboard-resource--loading .etra-skeleton { width: min(100%, 34rem); }
.dashboard-resource--error { color: var(--color-danger, #8a1c1c); text-align: center; }
```

Run:

```powershell
pnpm exec vitest run apps/web/prototype/components/ResourceState/ResourceState.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/prototype/components/ResourceState apps/web/app/layout.tsx
git commit -m "feat(web): add explicit dashboard resource states"
```

---

### Task 3: Add enforceable dashboard contracts

**Files:**
- Create: `apps/web/prototype/dashboard-contracts.ts`
- Create: `apps/web/prototype/dashboard-contracts.spec.ts`
- Modify: `apps/web/prototype/AppRoutes.tsx`

**Interfaces:**
- Produces: `DASHBOARD_CONTRACTS: DashboardContract[]` where every route names its role and read/write API paths.

- [ ] **Step 1: Write a failing static contract test**

Create `dashboard-contracts.spec.ts` using TypeScript's parser:

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { DASHBOARD_CONTRACTS } from './dashboard-contracts'

const root = resolve(__dirname, '..', '..', '..')
const sources = Array.from(new Set(DASHBOARD_CONTRACTS.map((item) => item.source)))

function inertControls(path: string): number[] {
  const text = readFileSync(resolve(root, path), 'utf8')
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const failures: number[] = []
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = node.tagName.getText(file)
      if (name === 'Button' || name === 'button') {
        const attrs = new Set(node.attributes.properties.filter(ts.isJsxAttribute).map((attr) => attr.name.getText(file)))
        const actionable = attrs.has('onClick') || attrs.has('to') || attrs.has('formAction') || (attrs.has('type') && node.getText(file).includes('submit'))
        if (!actionable) failures.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return failures
}

describe('dashboard contracts', () => {
  it('covers every routed dashboard page', () => {
    const routes = DASHBOARD_CONTRACTS.map((item) => item.route)
    expect(new Set(routes).size).toBe(routes.length)
    expect(routes).toContain('/student')
    expect(routes).toContain('/mentor')
    expect(routes).toContain('/ambassador')
    expect(routes).toContain('/admin')
  })

  it('does not import demo fixtures', () => {
    for (const path of sources) {
      const source = readFileSync(resolve(root, path), 'utf8')
      expect(source).not.toMatch(/from\s+['"][^'"]*fixtures\//)
      expect(source).not.toMatch(/\b(?:mock|fake|dummy)(?:Data|Rows|Users|Courses)\b/i)
    }
  })

  it('has no visible inert control', () => {
    expect(Object.fromEntries(sources.map((path) => [path, inertControls(path)]).filter(([, lines]) => (lines as number[]).length))).toEqual({})
  })
})
```

- [ ] **Step 2: Create the initial contract inventory and verify RED on inert controls**

Create `dashboard-contracts.ts` with every dashboard route from `AppRoutes.tsx`. Use this complete inventory before running the test:

```ts
export type DashboardRole = 'STUDENT' | 'MENTOR' | 'AMBASSADOR' | 'ADMIN'
export type DashboardContract = { route: string; role: DashboardRole; source: string; reads: string[]; writes: string[] }

export const DASHBOARD_CONTRACTS: DashboardContract[] = [
  { route: '/student', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/enrollments/my-courses', '/assignments/mine', '/notifications'], writes: [] },
  { route: '/student/courses', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/enrollments/my-courses'], writes: [] },
  { route: '/student/courses/:courseId', role: 'STUDENT', source: 'apps/web/prototype/pages/learnScreens.tsx', reads: ['/courses/:courseId/structure', '/enrollments/:courseId/progress'], writes: ['/enrollments'] },
  { route: '/student/courses/:courseId/lessons/:lessonId', role: 'STUDENT', source: 'apps/web/prototype/pages/learnScreens.tsx', reads: ['/courses/:courseId/structure', '/enrollments/:courseId/progress', '/storage/video/:id/playback'], writes: ['/enrollments/progress'] },
  { route: '/student/quiz/:quizId', role: 'STUDENT', source: 'apps/web/prototype/pages/learnScreens.tsx', reads: ['/quizzes/:quizId'], writes: ['/quizzes/:quizId/attempts'] },
  { route: '/student/learn/code', role: 'STUDENT', source: 'apps/web/prototype/pages/playgroundScreen.tsx', reads: ['/playground/languages', '/playground/snippets'], writes: ['/playground/snippet'] },
  { route: '/student/live-sessions', role: 'STUDENT', source: 'apps/web/prototype/pages/collaborationScreens.tsx', reads: ['/sessions/attending', '/sessions/group-open'], writes: ['/sessions/:id/join'] },
  { route: '/student/progress-map', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/enrollments/my-courses'], writes: [] },
  { route: '/student/assignments', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/assignments/mine'], writes: [] },
  { route: '/student/assignments/:id', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/assignments/mine'], writes: ['/assignments/:id/submit'] },
  { route: '/student/sessions-calendar', role: 'STUDENT', source: 'apps/web/prototype/pages/collaborationScreens.tsx', reads: ['/sessions/mine', '/sessions/slots'], writes: ['/sessions/book'] },
  { route: '/student/sessions/:id', role: 'STUDENT', source: 'apps/web/prototype/pages/collaborationScreens.tsx', reads: ['/sessions/:id'], writes: ['/sessions/:id/leave'] },
  { route: '/student/certificates', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/certificates/mine'], writes: [] },
  { route: '/student/achievements', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/enrollments/my-courses', '/assignments/mine'], writes: [] },
  { route: '/student/community', role: 'STUDENT', source: 'apps/web/prototype/pages/collaborationScreens.tsx', reads: ['/community/categories', '/community/threads'], writes: ['/community/threads'] },
  { route: '/student/community/:id', role: 'STUDENT', source: 'apps/web/prototype/pages/collaborationScreens.tsx', reads: ['/community/threads/:id'], writes: ['/community/threads/:id/replies', '/community/replies/:id/accept'] },
  { route: '/student/chat', role: 'STUDENT', source: 'apps/web/prototype/pages/collaborationScreens.tsx', reads: ['/chat/conversations'], writes: ['/chat/conversations', '/chat/conversations/:id/messages'] },
  { route: '/student/notifications', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/notifications'], writes: ['/notifications/:id/read', '/notifications/read-all'] },
  { route: '/student/profile', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/users/me'], writes: ['/users/me'] },
  { route: '/student/support', role: 'STUDENT', source: 'apps/web/prototype/pages/studentScreens.tsx', reads: ['/support/tickets/mine'], writes: ['/support/tickets'] },
  { route: '/mentor', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorScreens.tsx', reads: ['/users/mentor/dashboard', '/assignments/submissions/pending', '/sessions/mine'], writes: [] },
  { route: '/mentor/students', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorScreens.tsx', reads: ['/users/mentor/students'], writes: [] },
  { route: '/mentor/students/:id', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorScreens.tsx', reads: ['/users/mentor/students/:id'], writes: [] },
  { route: '/mentor/content', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorAuthoring.tsx', reads: ['/courses/admin', '/courses/:courseId/structure'], writes: ['/courses', '/courses/:id', '/content/modules', '/content/lessons', '/content/resources'] },
  { route: '/mentor/quizzes', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorAuthoring.tsx', reads: ['/courses/admin', '/quizzes/course/:courseId', '/quizzes/:id/manage'], writes: ['/quizzes', '/quizzes/:id/questions', '/quizzes/questions/:questionId'] },
  { route: '/mentor/sessions', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorSessions.tsx', reads: ['/sessions/mine', '/sessions/schedule'], writes: ['/sessions', '/sessions/schedule', '/sessions/:id'] },
  { route: '/mentor/session-notes', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorSessions.tsx', reads: ['/sessions/mine', '/sessions/:id'], writes: ['/sessions/:id/complete', '/sessions/:id/action-items', '/sessions/action-items/:id'] },
  { route: '/mentor/assignments', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorScreens.tsx', reads: ['/assignments', '/assignments/submissions/pending'], writes: ['/assignments', '/assignments/submissions/:id/review'] },
  { route: '/mentor/certificates', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorScreens.tsx', reads: [], writes: [] },
  { route: '/mentor/earnings', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorScreens.tsx', reads: ['/reports/mentor/earnings'], writes: [] },
  { route: '/mentor/profile', role: 'MENTOR', source: 'apps/web/prototype/pages/mentorScreens.tsx', reads: ['/users/me'], writes: ['/users/me'] },
  { route: '/ambassador', role: 'AMBASSADOR', source: 'apps/web/prototype/pages/ambassadorScreens.tsx', reads: ['/ambassadors/dashboard', '/ambassadors/referrals'], writes: [] },
  { route: '/ambassador/links', role: 'AMBASSADOR', source: 'apps/web/prototype/pages/ambassadorScreens.tsx', reads: ['/ambassadors/dashboard'], writes: [] },
  { route: '/ambassador/analytics', role: 'AMBASSADOR', source: 'apps/web/prototype/AppRoutes.tsx', reads: [], writes: [] },
  { route: '/ambassador/earnings', role: 'AMBASSADOR', source: 'apps/web/prototype/pages/ambassadorScreens.tsx', reads: ['/ambassadors/earnings'], writes: [] },
  { route: '/ambassador/profile', role: 'AMBASSADOR', source: 'apps/web/prototype/pages/ambassadorScreens.tsx', reads: ['/users/me'], writes: ['/users/me'] },
  { route: '/admin', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/payments/admin/summary', '/users/admin/summary', '/courses/admin'], writes: [] },
  { route: '/admin/finance', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/reports/admin/mentors'], writes: [] },
  { route: '/admin/transactions', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/payments/admin'], writes: ['/payments/admin/:id/refund'] },
  { route: '/admin/payouts', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/ambassadors/admin/payouts'], writes: ['/ambassadors/admin/payouts/:id/:action'] },
  { route: '/admin/reports', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/reports/admin/overview', '/reports/admin/revenue', '/reports/admin/top-courses', '/reports/admin/coupons'], writes: [] },
  { route: '/admin/coupons', role: 'ADMIN', source: 'apps/web/prototype/pages/adminCoupons.tsx', reads: ['/coupons/admin'], writes: ['/coupons/admin', '/coupons/admin/:id'] },
  { route: '/admin/users', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/users'], writes: ['/users/:id/role', '/users/:id/status', '/users/:id'] },
  { route: '/admin/users/students/:id', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/users/:id'], writes: [] },
  { route: '/admin/users/mentors/:id', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/users/:id'], writes: [] },
  { route: '/admin/users/ambassadors/:id', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/users/:id'], writes: [] },
  { route: '/admin/community', role: 'ADMIN', source: 'apps/web/prototype/pages/adminCommunity.tsx', reads: ['/community/categories', '/community/threads'], writes: ['/community/categories', '/community/threads/:id/moderate', '/community/threads/:id'] },
  { route: '/admin/word-filters', role: 'ADMIN', source: 'apps/web/prototype/pages/adminOperations.tsx', reads: ['/moderation/admin/banned-words'], writes: ['/moderation/admin/banned-words'] },
  { route: '/admin/email', role: 'ADMIN', source: 'apps/web/prototype/pages/adminOperations.tsx', reads: ['/announcements/admin'], writes: ['/announcements/admin'] },
  { route: '/admin/announcements', role: 'ADMIN', source: 'apps/web/prototype/pages/adminOperations.tsx', reads: ['/announcements/admin'], writes: ['/announcements/admin', '/announcements/admin/:id', '/announcements/admin/:id/publish'] },
  { route: '/admin/support', role: 'ADMIN', source: 'apps/web/prototype/pages/adminOperations.tsx', reads: ['/support/admin/tickets'], writes: ['/support/tickets/:id/messages', '/support/admin/tickets/:id'] },
  { route: '/admin/settings', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/settings/admin'], writes: ['/settings/admin'] },
  { route: '/admin/tracks', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/courses/admin'], writes: ['/courses', '/courses/:id'] },
  { route: '/admin/bootcamps', role: 'ADMIN', source: 'apps/web/prototype/pages/adminBootcamps.tsx', reads: ['/courses/bootcamps/admin/list', '/users'], writes: ['/courses', '/courses/:id'] },
  { route: '/admin/categories', role: 'ADMIN', source: 'apps/web/prototype/pages/adminCategories.tsx', reads: ['/categories'], writes: ['/categories/admin', '/categories/admin/:id'] },
  { route: '/admin/mentor-requests', role: 'ADMIN', source: 'apps/web/prototype/pages/adminMentorRequests.tsx', reads: ['/mentor-applications/admin'], writes: ['/mentor-applications/admin/:id'] },
  { route: '/admin/blog', role: 'ADMIN', source: 'apps/web/prototype/pages/adminScreens.tsx', reads: ['/blog/admin/posts'], writes: ['/blog/posts', '/blog/posts/:id'] },
]
```

Run:

```powershell
pnpm exec vitest run apps/web/prototype/dashboard-contracts.spec.ts
```

Expected: FAIL and print current inert-control line numbers in mentor, student, and admin sources.

- [ ] **Step 3: Attach route metadata without adding DOM wrappers**

Do not generate React elements from strings and do not wrap dashboard screens in extra DOM. Add React Router `handle` metadata to each dashboard leaf route so every full route literal is statically visible in `AppRoutes.tsx`:

```tsx
<Route index handle={{ dashboardRoute: '/student' }} element={<StudentHome />} />
<Route path="courses" handle={{ dashboardRoute: '/student/courses' }} element={<StudentCourses />} />
```

Add this source assertion to `dashboard-contracts.spec.ts`:

```ts
const routesSource = readFileSync(resolve(root, 'apps/web/prototype/AppRoutes.tsx'), 'utf8')
for (const contract of DASHBOARD_CONTRACTS) {
  expect(routesSource).toContain(`dashboardRoute: '${contract.route}'`)
}
```

For `/ambassador/analytics`, keep the existing `<Navigate to="/ambassador/earnings" replace />` and attach the same metadata; its empty `reads` and `writes` arrays document that it is an intentional redirect rather than a data screen.

- [ ] **Step 4: Leave the inert-control assertion RED for Tasks 4–7**

Do not weaken or whitelist the test. Commit the contract inventory and the intentionally failing test only on a temporary implementation branch; the final task series must make it green.

---

### Task 4: Migrate and correct student dashboards

**Files:**
- Modify: `apps/web/prototype/pages/studentScreens.tsx`
- Modify: `apps/web/prototype/pages/learnScreens.tsx`
- Modify: `apps/web/prototype/pages/collaborationScreens.tsx`
- Modify: `apps/web/prototype/dashboard-contracts.ts`
- Create: `apps/web/prototype/pages/student-dashboard-data.spec.ts`

**Interfaces:**
- Consumes: `useBackendResource`, `DashboardResourceState`.
- Produces: student routes that never render request failures as empty data.

- [ ] **Step 1: Write failing student integrity tests**

Create `student-dashboard-data.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const student = readFileSync(new URL('./studentScreens.tsx', import.meta.url), 'utf8')

describe('student dashboard truth', () => {
  it('uses resource states instead of lossy data fallback', () => {
    expect(student).not.toContain('useBackendData(')
    expect(student).toContain('useBackendResource')
    expect(student).toContain('DashboardResourceState')
  })
  it('does not claim unsupported quiz or mentor facts', () => {
    expect(student).not.toContain('اختبارات ناجحة')
    expect(student).not.toContain("mentor: 'منصة إترا'")
  })
  it('makes assignment tabs real controls', () => {
    expect(student).toContain('setAssignmentTab')
    expect(student).toContain('filteredAssignments')
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/pages/student-dashboard-data.spec.ts
```

Expected: FAIL on `useBackendData`, the unsupported quiz card, and assignment filters.

- [ ] **Step 3: Replace the shared student data hook**

Use stable empty predicates outside React components:

```ts
const noRows = <T,>(rows: T[]) => rows.length === 0

function useStudentResources() {
  return {
    user: useBackendUser(),
    enrollments: useBackendResource({ path: '/enrollments/my-courses', initial: EMPTY_ENROLLMENTS, isEmpty: noRows, errorMessage: 'تعذّر تحميل دوراتك' }),
    assignments: useBackendResource({ path: '/assignments/mine', initial: EMPTY_ASSIGNMENTS, isEmpty: noRows, errorMessage: 'تعذّر تحميل واجباتك' }),
    notifications: useBackendResource({ path: '/notifications', initial: EMPTY_NOTIFICATIONS, isEmpty: noRows, errorMessage: 'تعذّر تحميل إشعاراتك' }),
  }
}
```

Wrap each table/list in `DashboardResourceState`. Do not show zeroed stat cards until the underlying resource is `success` or `empty`.

- [ ] **Step 4: Make assignment filtering functional and remove unsupported metrics**

Add:

```ts
const ASSIGNMENT_TABS = ['الكل', 'معلق', 'مُقدَّم', 'مُقيَّم', 'مُعاد'] as const
type AssignmentTab = (typeof ASSIGNMENT_TABS)[number]
const [assignmentTab, setAssignmentTab] = useState<AssignmentTab>('الكل')
const filteredAssignments = assignmentTab === 'الكل' ? assignments : assignments.filter((item) => assignmentView(item).status === assignmentTab)
```

Render each tab with `onClick={() => setAssignmentTab(tab)}` and `aria-pressed`. Remove the `اختبارات ناجحة` card until an endpoint provides aggregate quiz outcomes.

- [ ] **Step 5: Apply the same state contract to learning and collaboration requests**

Replace ad-hoc `loading/error/data` branches in `learnScreens.tsx` and `collaborationScreens.tsx` with `ResourceState` construction and `DashboardResourceState`. Preserve existing working submit/join/chat handlers. For every write, keep the current data visible and show a local action error; do not reset the page to empty.

- [ ] **Step 6: Verify student tests**

```powershell
pnpm exec vitest run apps/web/prototype/pages/student-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.spec.ts apps/api/test/learning-flow.e2e.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: student integrity PASS; dashboard contract may still fail only on later-role files; E2E runs when `TEST_DATABASE_URL` exists and otherwise reports skipped.

- [ ] **Step 7: Commit**

```powershell
git add apps/web/prototype/pages/studentScreens.tsx apps/web/prototype/pages/learnScreens.tsx apps/web/prototype/pages/collaborationScreens.tsx apps/web/prototype/pages/student-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.ts
git commit -m "fix(web): make student dashboard states truthful"
```

---

### Task 5: Add real mentor detail and earnings read models

**Files:**
- Modify: `apps/api/src/modules/users/users.controller.ts`
- Modify: `apps/api/src/modules/users/users.service.ts`
- Modify: `apps/api/src/modules/reports/reports.controller.ts`
- Modify: `apps/api/src/modules/reports/reports.service.ts`
- Modify: `apps/api/src/modules/reports/reports.module.ts`
- Create: `apps/api/src/modules/users/mentor-dashboard.service.spec.ts`
- Modify: `apps/web/prototype/pages/mentorScreens.tsx`
- Modify: `apps/web/prototype/dashboard-contracts.ts`
- Create: `apps/web/prototype/pages/mentor-dashboard-data.spec.ts`

**Interfaces:**
- Produces: `GET /users/mentor/students/:id` scoped to the current mentor.
- Produces: `GET /reports/mentor/earnings` scoped to the current mentor.

- [ ] **Step 1: Write failing service tests for ownership and real earnings**

Create `mentor-dashboard.service.spec.ts` with repository fakes proving:

```ts
it('returns an assigned student and rejects an unrelated student', async () => {
  prisma.mentorStudent.findFirst
    .mockResolvedValueOnce({ student: { id: 'student-1', fullName: 'سارة', enrollments: [], assignmentSubmissions: [] } })
    .mockResolvedValueOnce(null)
  await expect(service.mentorStudentDetail('mentor-1', 'student-1')).resolves.toMatchObject({ id: 'student-1' })
  await expect(service.mentorStudentDetail('mentor-1', 'student-2')).rejects.toThrow('الطالب غير مرتبط بهذا المرشد')
})
```

Add a report test whose mocked payment aggregation yields exact totals and a six-month series; assert no fixed zero is returned.

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/api/src/modules/users/mentor-dashboard.service.spec.ts
```

Expected: FAIL because the methods/routes do not exist.

- [ ] **Step 3: Implement mentor-owned student detail**

Add to `UsersController` before `@Get(':id')`:

```ts
@Roles(ROLES.MENTOR)
@Get('mentor/students/:id')
mentorStudentDetail(@CurrentUser('id') mentorId: string, @Param('id', ParseUUIDPipe) id: string) {
  return this.usersService.mentorStudentDetail(mentorId, id)
}
```

Implement the service query with `mentorId`, `studentId`, and `deletedAt: null` in the same `where`; select only safe profile fields, active enrollments with course/progress, submissions, and sessions involving that mentor. Throw `NotFoundException('الطالب غير مرتبط بهذا المرشد')` when absent.

- [ ] **Step 4: Implement mentor-owned earnings**

Add a mentor controller method outside the admin controller prefix or add `@Controller('reports')` companion `MentorReportsController`:

```ts
@ApiBearerAuth()
@Roles(ROLES.MENTOR)
@Controller('reports/mentor')
export class MentorReportsController {
  constructor(private readonly reports: ReportsService) {}
  @Get('earnings')
  earnings(@CurrentUser('id') mentorId: string) { return this.reports.mentorEarnings(mentorId) }
}
```

Register `MentorReportsController` beside `ReportsController` in `reports.module.ts`; keep all existing admin report routes unchanged.

Return this exact DTO shape:

```ts
type MentorEarningsDto = {
  monthAmount: number
  totalAmount: number
  upcomingAmount: number
  sharePct: number
  series: Array<{ month: string; value: number }>
  rows: Array<{ id: string; studentName: string; courseTitle: string; grossAmount: number; shareAmount: number; paidAt: string | null }>
}
```

Derive `sharePct` from `finance.mentorSharePct`; never hardcode 40.

- [ ] **Step 5: Replace mentor placeholders and inert controls**

In `mentorScreens.tsx`:

- use `useBackendResource` for dashboard, students, submissions, student detail, profile, and earnings;
- fetch `/users/mentor/students/:id` using `useParams()`;
- wire «إرسال رسالة» to `POST /chat/conversations` and navigate to a new mentor chat route only after adding that route; if mentor chat UI is not added in this task, remove the button rather than disabling it;
- wire assignment review to `PATCH /assignments/submissions/:id/review` with `{ score, feedback, status: 'GRADED' }`;
- remove batch grading because no batch API exists;
- remove mentor certificate approval because certificates are issued by the completion service/admin and the controller exposes no mentor action;
- replace the mentor certificate route with a truthful informational empty state explaining that certificates are issued automatically/admin-side; do not display candidate rows because no mentor-scoped certificate read endpoint exists;
- wire list and earnings exports using `downloadCsv` and `datedFileName`;
- wire profile save to `PATCH /users/me` for `fullName`, `phone`, and `bio` only;
- remove the fixed earnings zero cards and empty chart in favor of `/reports/mentor/earnings`.

Add the source test:

```ts
expect(source).not.toContain('useBackendData(')
expect(source).not.toContain('EMPTY_EARNINGS')
expect(source).not.toContain('formatArCurrency(0)')
expect(source).not.toContain('تقييم جماعي')
expect(source).not.toContain('اعتماد الشهادة')
expect(source).toContain("backendPatch(`/assignments/submissions/${selected.id}/review`")
expect(source).toContain("backendPatch<ProfileData>('/users/me'")
```

- [ ] **Step 6: Verify mentor behavior**

```powershell
pnpm exec vitest run apps/api/src/modules/users/mentor-dashboard.service.spec.ts apps/web/prototype/pages/mentor-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.spec.ts
pnpm --filter @etra/api typecheck
pnpm --filter @etra/web typecheck
```

Expected: mentor tests PASS; contract failures, if any, only name later admin files.

- [ ] **Step 7: Commit**

```powershell
git add apps/api/src/modules/users apps/api/src/modules/reports apps/web/prototype/pages/mentorScreens.tsx apps/web/prototype/pages/mentor-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.ts
git commit -m "feat: back mentor dashboards with owned data"
```

---

### Task 6: Migrate ambassador dashboards without restoring discontinued promises

**Files:**
- Modify: `apps/web/prototype/pages/ambassadorScreens.tsx`
- Modify: `apps/web/prototype/dashboard-contracts.ts`
- Create: `apps/web/prototype/pages/ambassador-dashboard-data.spec.ts`

**Interfaces:**
- Consumes: `/ambassadors/dashboard`, `/ambassadors/referrals`, `/ambassadors/earnings`.

- [ ] **Step 1: Write failing integrity tests**

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const source = readFileSync(new URL('./ambassadorScreens.tsx', import.meta.url), 'utf8')

describe('ambassador dashboard truth', () => {
  it('preserves backend failures and discontinued-program notice', () => {
    expect(source).not.toContain('useBackendData(')
    expect(source).toContain('useBackendResource')
    expect(source).toContain('ProgramNotice')
    expect(source).not.toMatch(/٥٪|5%|طلب سحب/)
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/pages/ambassador-dashboard-data.spec.ts
```

- [ ] **Step 3: Migrate all three resources**

Use:

```ts
function useAmbassadorResources() {
  return {
    user: useBackendUser(),
    dashboard: useBackendResource({ path: '/ambassadors/dashboard', initial: EMPTY_DASHBOARD, isEmpty: (value) => !value.code && value.totalReferrals === 0, errorMessage: 'تعذّر تحميل ملخص السفير' }),
    referrals: useBackendResource({ path: '/ambassadors/referrals', initial: EMPTY_REFERRALS, isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل الإحالات' }),
    payouts: useBackendResource({ path: '/ambassadors/earnings', initial: EMPTY_PAYOUTS, isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل سجل الصرف' }),
  }
}
```

Render stats only after the dashboard request succeeds; render `empty` for real zero records and `error` for failures. Keep `ProgramNotice` stating the current one-time purchase limitation.

- [ ] **Step 4: Verify and commit**

```powershell
pnpm exec vitest run apps/web/prototype/pages/ambassador-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.spec.ts
pnpm --filter @etra/web typecheck
git add apps/web/prototype/pages/ambassadorScreens.tsx apps/web/prototype/pages/ambassador-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.ts
git commit -m "fix(web): preserve ambassador dashboard failures"
```

---

### Task 7: Migrate admin dashboards and eliminate placeholder detail screens

**Files:**
- Modify: `apps/web/prototype/pages/adminScreens.tsx`
- Modify: `apps/web/prototype/pages/adminOperations.tsx`
- Modify: `apps/web/prototype/pages/adminMentorRequests.tsx`
- Modify: `apps/web/prototype/pages/adminCoupons.tsx`
- Modify: `apps/web/prototype/pages/adminCommunity.tsx`
- Modify: `apps/web/prototype/pages/adminCategories.tsx`
- Modify: `apps/web/prototype/pages/adminBootcamps.tsx`
- Modify: `apps/web/prototype/dashboard-contracts.ts`
- Create: `apps/web/prototype/pages/admin-dashboard-data.spec.ts`

**Interfaces:**
- Consumes existing admin endpoints listed in `dashboard-contracts.ts`.

- [ ] **Step 1: Write failing admin integrity tests**

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const files = ['adminScreens.tsx','adminOperations.tsx','adminMentorRequests.tsx','adminCoupons.tsx','adminCommunity.tsx','adminCategories.tsx','adminBootcamps.tsx']
const source = files.map((name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')).join('\n')

describe('admin dashboard truth', () => {
  it('does not use the lossy hook or placeholder identity pages', () => {
    expect(source).not.toContain('useBackendData(')
    expect(source).not.toMatch(/طالب #\$\{|مرشد #\$\{|سفير #\$\{/)
  })
  it('does not offer subscription reporting as a current product', () => {
    expect(source).not.toContain('/reports/admin/subscriptions')
    expect(source).not.toContain('الاشتراكات النشطة')
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/pages/admin-dashboard-data.spec.ts
```

- [ ] **Step 3: Convert all admin reads to `useBackendResource`**

For paginated resources, use `(page) => page.items.length === 0`; for summaries use a predicate based on absence of records, not all numeric fields being zero. Every screen must wrap its content in `DashboardResourceState` and preserve the current working mutation handlers.

For combined home data, render independent cards only when their corresponding request has completed; do not block payments because courses failed or vice versa.

- [ ] **Step 4: Replace placeholder user detail routes**

Create a shared `AdminUserDetail` inside `adminScreens.tsx`:

```tsx
function AdminUserDetail({ expectedRole }: { expectedRole: 'STUDENT' | 'MENTOR' | 'AMBASSADOR' }) {
  const { id } = useParams()
  const resource = useBackendResource<AdminUser | null>({ path: id ? `/users/${id}` : null, initial: null, isEmpty: (user) => user === null, errorMessage: 'تعذّر تحميل المستخدم' })
  return <Container><DashboardResourceState state={resource} onRetry={resource.retry} emptyTitle="المستخدم غير موجود">{(user) => <><PageHeader title={user.fullName} /><Card><dl><div><dt>البريد</dt><dd dir="ltr">{user.email}</dd></div><div><dt>الدور</dt><dd>{roleLabel(user.role)}</dd></div><div><dt>الحالة</dt><dd>{statusLabel(user.status)}</dd></div></dl></Card></>}</DashboardResourceState></Container>
}
```

Export the three existing route components as wrappers that pass the expected role and show a mismatch error when the fetched role differs.

- [ ] **Step 5: Remove discontinued subscription report calls and wire exports**

Remove `EMPTY_SUBSCRIPTIONS`, `/reports/admin/subscriptions`, and current-subscription cards. Keep historical payment rows when the payments endpoint returns them. Wire each visible «تصدير» button to `downloadCsv(datedFileName(...), headers, rows)`; remove export buttons on screens whose currently loaded dataset lacks the advertised columns.

- [ ] **Step 6: Verify all dashboard contracts are green**

```powershell
pnpm exec vitest run apps/web/prototype/pages/admin-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: PASS with no fixture import, placeholder detail, discontinued report, or inert button.

- [ ] **Step 7: Commit**

```powershell
git add apps/web/prototype/pages/adminScreens.tsx apps/web/prototype/pages/adminOperations.tsx apps/web/prototype/pages/adminMentorRequests.tsx apps/web/prototype/pages/adminCoupons.tsx apps/web/prototype/pages/adminCommunity.tsx apps/web/prototype/pages/adminCategories.tsx apps/web/prototype/pages/adminBootcamps.tsx apps/web/prototype/pages/admin-dashboard-data.spec.ts apps/web/prototype/dashboard-contracts.ts
git commit -m "fix(web): make admin dashboard actions and states real"
```

---

### Task 8: Add role-level E2E coverage

**Files:**
- Create: `apps/api/test/dashboard-flows.e2e.spec.ts`
- Modify: `apps/api/test/README.md`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: role endpoints declared by dashboard contracts.

- [ ] **Step 1: Write the failing E2E suite**

Use `applyTestEnv`, `resetTestSchema`, `createTestApp`, `registerAndVerify`, and `captureOtpCodes`. Seed deterministic users and role data only in the disposable database. Include these assertions:

```ts
it('enforces role boundaries and returns real empty collections', async () => {
  await http().get('/api/users/mentor/dashboard').set('Authorization', `Bearer ${studentToken}`).expect(403)
  await http().get('/api/ambassadors/dashboard').set('Authorization', `Bearer ${mentorToken}`).expect(403)
  await http().get('/api/payments/admin/summary').set('Authorization', `Bearer ${mentorToken}`).expect(403)
  const mine = await http().get('/api/enrollments/my-courses').set('Authorization', `Bearer ${studentToken}`).expect(200)
  expect(unwrap<unknown[]>(mine.body)).toEqual([])
})

it('prevents a mentor from reading another mentor student', async () => {
  await http().get(`/api/users/mentor/students/${studentId}`).set('Authorization', `Bearer ${otherMentorToken}`).expect(404)
})
```

Also cover one representative successful flow for each role: student assignment submission, mentor review, ambassador dashboard read, and admin user status update. Ambassador remains read-only here because the discontinued one-time-purchase program exposes no honest ambassador write action.

- [ ] **Step 2: Run against a disposable PostgreSQL database and verify RED**

```powershell
$env:TEST_DATABASE_URL='postgresql://postgres:postgres@localhost:5432/etra_test'
pnpm exec vitest run apps/api/test/dashboard-flows.e2e.spec.ts
```

Expected: FAIL until Tasks 4–7 endpoints and role behavior are implemented.

- [ ] **Step 3: Complete fixtures through Prisma, never production seeds**

Create users directly through `prisma.user.create` with hashed test passwords, create only the minimal `mentorStudent`, `course`, `enrollment`, `assignment`, and `ambassadorProfile` rows needed by the assertions, and delete them through `resetTestSchema` at suite start.

- [ ] **Step 4: Update CI and documentation**

Add `dashboard-flows.e2e.spec.ts` to the documented coverage table. Ensure the existing PostgreSQL-backed `e2e` job runs `pnpm exec vitest run apps/api/test`; do not add a second database job.

- [ ] **Step 5: Verify the full dashboard phase**

```powershell
$env:TEST_DATABASE_URL='postgresql://postgres:postgres@localhost:5432/etra_test'
pnpm exec vitest run apps/api/test apps/web/prototype/dashboard-contracts.spec.ts apps/web/prototype/pages/student-dashboard-data.spec.ts apps/web/prototype/pages/mentor-dashboard-data.spec.ts apps/web/prototype/pages/ambassador-dashboard-data.spec.ts apps/web/prototype/pages/admin-dashboard-data.spec.ts
pnpm typecheck
pnpm lint
pnpm build
```

Expected: zero failures and zero skipped E2E files.

- [ ] **Step 6: Commit**

```powershell
git add apps/api/test/dashboard-flows.e2e.spec.ts apps/api/test/README.md .github/workflows/ci.yml
git commit -m "test: cover dashboard role flows end to end"
```

---

## Phase Completion Gate

Before starting the product-image plan, re-run:

```powershell
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Record the exact pass/fail/skip counts. Do not claim dashboard completion while any dashboard contract, role E2E test, typecheck, lint, or build step fails.
