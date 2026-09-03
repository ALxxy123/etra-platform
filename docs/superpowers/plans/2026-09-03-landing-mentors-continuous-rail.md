# Landing Mentors Continuous Rail Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the wrapping mentors grid on the public landing page with a polished, seamless horizontal rail that remains accessible and manually usable on touch and reduced-motion devices.

**Architecture:** Extract mentor card and rail rendering into a focused `MentorRail` component. Render one semantic source group plus one `aria-hidden` visual duplicate when at least two mentors exist, and use a CSS-only transform loop whose duration is provided through a custom property. Keep all loading, error, empty, and CTA behavior in `LandingPage` unchanged.

**Tech Stack:** React 19, TypeScript, CSS keyframes/media queries, Vitest, `react-dom/server`.

## Global Constraints

- Modify only the public landing page mentors section and its focused tests.
- Preserve existing mentor data, images, copy, loading/error/empty states, and the closing mentor CTA.
- Add no animation dependency.
- Use eight seconds per mentor with a minimum 32-second loop.
- Duplicate the visual group once for two or more mentors; center one mentor without animation.
- Pause on hover and keyboard focus.
- Disable autoplay for `prefers-reduced-motion` and touch/coarse-pointer layouts; preserve manual horizontal scrolling and scroll snapping.
- Keep the duplicate group hidden from assistive technology.

---

### Task 1: Accessible Mentor Rail Component

**Files:**
- Create: `apps/web/prototype/pages/editorial/MentorRail.tsx`
- Create: `apps/web/prototype/pages/editorial/mentor-rail.spec.ts`

**Interfaces:**
- Consumes: `mentors: readonly EditorialMentor[]`.
- Produces: `EditorialMentor` type and `MentorRail({ mentors }: MentorRailProps): JSX.Element`.

- [ ] **Step 1: Write the failing component tests**

Create `mentor-rail.spec.ts` using server rendering so the Node Vitest environment needs no DOM:

```ts
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MentorRail, type EditorialMentor } from "./MentorRail";

const mentors: EditorialMentor[] = [
  { id: "m-1", fullName: "سارة الغامدي", avatarUrl: null, bio: "مهندسة بيانات" },
  { id: "m-2", fullName: "أحمد علي", avatarUrl: "/mentors/ahmed.png", bio: null },
];

describe("MentorRail", () => {
  it("renders one semantic group and one hidden visual duplicate", () => {
    const markup = renderToStaticMarkup(createElement(MentorRail, { mentors }));
    expect(markup.match(/class="editorial-mentor-card"/g)).toHaveLength(4);
    expect(markup).toContain('data-mentor-copy="source"');
    expect(markup).toContain('data-mentor-copy="duplicate" aria-hidden="true"');
    expect(markup).toContain("--mentor-rail-duration:32s");
  });

  it("centers one mentor without creating a duplicate", () => {
    const markup = renderToStaticMarkup(
      createElement(MentorRail, { mentors: mentors.slice(0, 1) }),
    );
    expect(markup.match(/class="editorial-mentor-card"/g)).toHaveLength(1);
    expect(markup).toContain("editorial-mentors__viewport--static");
    expect(markup).not.toContain('data-mentor-copy="duplicate"');
  });
});
```

- [ ] **Step 2: Run the focused test and verify failure**

Run: `pnpm vitest run apps/web/prototype/pages/editorial/mentor-rail.spec.ts`

Expected: FAIL because `./MentorRail` does not exist.

- [ ] **Step 3: Implement the focused component**

Create `MentorRail.tsx` with:

```tsx
import type { CSSProperties } from "react";

export type EditorialMentor = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
};

type MentorRailProps = { mentors: readonly EditorialMentor[] };
type RailStyle = CSSProperties & { "--mentor-rail-duration": string };

function mentorInitials(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0]).join("") || "إ";
}

function MentorCard({ mentor }: { mentor: EditorialMentor }) {
  return (
    <article className="editorial-mentor-card">
      {mentor.avatarUrl ? (
        <img
          className="editorial-mentor-card__photo"
          src={mentor.avatarUrl}
          alt={mentor.fullName}
          loading="lazy"
          decoding="async"
          width={112}
          height={112}
        />
      ) : (
        <span className="editorial-mentor-card__initials" aria-hidden>
          {mentorInitials(mentor.fullName)}
        </span>
      )}
      <h3>{mentor.fullName}</h3>
      {mentor.bio ? <p className="editorial-mentor-card__bio">{mentor.bio}</p> : null}
    </article>
  );
}

export function MentorRail({ mentors }: MentorRailProps) {
  const animated = mentors.length > 1;
  const style: RailStyle = {
    "--mentor-rail-duration": `${Math.max(mentors.length * 8, 32)}s`,
  };
  const group = (copy: "source" | "duplicate") => (
    <div
      className="editorial-mentors__group"
      data-mentor-copy={copy}
      aria-hidden={copy === "duplicate" ? true : undefined}
    >
      {mentors.map((mentor) => (
        <MentorCard key={`${copy}-${mentor.id}`} mentor={mentor} />
      ))}
    </div>
  );

  return (
    <div
      className={`editorial-mentors__viewport${animated ? "" : " editorial-mentors__viewport--static"}`}
      tabIndex={animated ? 0 : undefined}
      aria-label={animated ? "مرشدو إترا — يتوقف العرض عند التركيز" : undefined}
    >
      <div className="editorial-mentors__track" style={style}>
        {group("source")}
        {animated ? group("duplicate") : null}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run the component tests**

Run: `pnpm vitest run apps/web/prototype/pages/editorial/mentor-rail.spec.ts`

Expected: 2 tests PASS.

- [ ] **Step 5: Commit the component slice**

```bash
git add apps/web/prototype/pages/editorial/MentorRail.tsx apps/web/prototype/pages/editorial/mentor-rail.spec.ts
git commit -m "feat(web): add accessible mentor rail"
```

---

### Task 2: Seamless Motion and Responsive Styling

**Files:**
- Modify: `apps/web/prototype/pages/editorial/landing-content.spec.ts`
- Modify: `apps/web/prototype/pages/editorial/landing-editorial.css:640-740`

**Interfaces:**
- Consumes: `.editorial-mentors__viewport`, `__track`, `__group`, and `--mentor-rail-duration` from Task 1.
- Produces: continuous desktop animation, hover/focus pause, touch/manual scrolling, and reduced-motion behavior.

- [ ] **Step 1: Add a failing CSS contract test**

Append a test to the existing `landing-content.spec.ts` suite:

```ts
it("makes the mentor rail continuous, pausable, and motion-safe", () => {
  const source = readFileSync(
    join(process.cwd(), "apps/web/prototype/pages/editorial/landing-editorial.css"),
    "utf8",
  );
  expect(source).toContain("@keyframes editorial-mentor-rail");
  expect(source).toMatch(/:hover[\s\S]*animation-play-state:\s*paused/);
  expect(source).toMatch(/:focus-within[\s\S]*animation-play-state:\s*paused/);
  expect(source).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*editorial-mentors__track/);
  expect(source).toContain("scroll-snap-type: inline mandatory");
});
```

- [ ] **Step 2: Run the CSS contract test and verify failure**

Run: `pnpm vitest run apps/web/prototype/pages/editorial/landing-content.spec.ts`

Expected: FAIL because the rail keyframes and motion-safe rules do not exist.

- [ ] **Step 3: Replace the wrapping grid styles with the rail system**

Replace `.editorial-mentors__grid` and adjust the card styles using this structure:

```css
.editorial-mentors__viewport {
  position: relative;
  overflow: hidden;
  padding-block: 10px 18px;
  outline: none;
  mask-image: linear-gradient(to right, transparent, #000 5%, #000 95%, transparent);
}

.editorial-mentors__track {
  display: flex;
  width: max-content;
  gap: 18px;
  direction: ltr;
  animation: editorial-mentor-rail var(--mentor-rail-duration) linear infinite;
  will-change: transform;
}

.editorial-mentors__group {
  display: flex;
  gap: 18px;
  direction: rtl;
}

.editorial-mentors__viewport:hover .editorial-mentors__track,
.editorial-mentors__viewport:focus-within .editorial-mentors__track {
  animation-play-state: paused;
}

.editorial-mentors__viewport:focus-visible {
  box-shadow: 0 0 0 3px rgba(158, 89, 205, 0.5);
}

.editorial-mentors__viewport--static {
  display: flex;
  justify-content: center;
  mask-image: none;
}

.editorial-mentors__viewport--static .editorial-mentors__track {
  animation: none;
}

.editorial-mentor-card {
  flex: 0 0 clamp(280px, 23vw, 340px);
  min-height: 286px;
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 12px;
  padding: 32px 28px 28px;
  color: #fff;
  background: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0.065),
    rgba(255, 255, 255, 0.018)
  );
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 20px;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.12);
  text-align: center;
  transition:
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms ease,
    background-color 180ms ease;
}

.editorial-mentor-card:hover {
  transform: translateY(-4px);
  border-color: rgba(158, 89, 205, 0.72);
}

.editorial-mentor-card__bio {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

@keyframes editorial-mentor-rail {
  to { transform: translate3d(calc(-50% - 9px), 0, 0); }
}

@media (hover: none), (pointer: coarse), (max-width: 720px) {
  .editorial-mentors__viewport {
    overflow-x: auto;
    mask-image: none;
    scrollbar-width: none;
    scroll-snap-type: inline mandatory;
  }
  .editorial-mentors__viewport::-webkit-scrollbar { display: none; }
  .editorial-mentors__track { animation: none; will-change: auto; }
  .editorial-mentors__group[aria-hidden="true"] { display: none; }
  .editorial-mentor-card {
    flex-basis: min(82vw, 320px);
    scroll-snap-align: start;
  }
}

@media (prefers-reduced-motion: reduce) {
  .editorial-mentors__viewport {
    overflow-x: auto;
    mask-image: none;
    scroll-snap-type: inline mandatory;
  }
  .editorial-mentors__track { animation: none; will-change: auto; }
  .editorial-mentors__group[aria-hidden="true"] { display: none; }
  .editorial-mentor-card { scroll-snap-align: start; }
}
```

Leave the existing `.editorial-mentor-card__photo`, `__initials`, heading, and CTA declarations in place; replace only the obsolete grid/card/bio declarations shown above. Replace the obsolete grid comment with: `/* مجموعة أصلية دلالية ونسخة بصرية مخفية عن قارئات الشاشة تصنعان دورة بلا فاصل. */`.

- [ ] **Step 4: Run the CSS and component tests**

Run: `pnpm vitest run apps/web/prototype/pages/editorial/landing-content.spec.ts apps/web/prototype/pages/editorial/mentor-rail.spec.ts`

Expected: all focused tests PASS.

- [ ] **Step 5: Commit the visual behavior**

```bash
git add apps/web/prototype/pages/editorial/landing-content.spec.ts apps/web/prototype/pages/editorial/landing-editorial.css
git commit -m "style(web): animate landing mentor rail"
```

---

### Task 3: Landing Page Integration and Verification

**Files:**
- Modify: `apps/web/prototype/pages/editorial/LandingPage.tsx:1-80,296-333`
- Verify: `apps/web/prototype/pages/editorial/landing-mentors.spec.ts`
- Verify: `apps/web/prototype/pages/editorial/landing-components.spec.ts`

**Interfaces:**
- Consumes: `MentorRail` and `EditorialMentor` from Task 1.
- Produces: the final landing page section using the rail while preserving derived state and CTA behavior.

- [ ] **Step 1: Add the new import and remove local presentation helpers**

Update the top of `LandingPage.tsx`:

```tsx
import { MentorRail, type EditorialMentor } from "./MentorRail";
```

Remove the local `EditorialMentor` declaration and `mentorInitials` function; keep `uniqueMentors` and `landingMentors` exported with the imported type.

- [ ] **Step 2: Replace the card map with the component**

Inside `EditorialDerivedState`, replace the entire `.editorial-mentors__grid` block with:

```tsx
<MentorRail mentors={mentors} />
```

- [ ] **Step 3: Run landing page regression tests**

Run: `pnpm vitest run apps/web/prototype/pages/editorial/landing-mentors.spec.ts apps/web/prototype/pages/editorial/landing-components.spec.ts apps/web/prototype/pages/editorial/landing-content.spec.ts apps/web/prototype/pages/editorial/mentor-rail.spec.ts`

Expected: all tests PASS; mentor selection, fallback images, state handling, copy, and rail contracts remain intact.

- [ ] **Step 4: Run static verification**

Run: `pnpm --filter @etra/web typecheck`

Expected: PASS with no TypeScript errors.

Run: `pnpm --filter @etra/web exec eslint prototype/pages/editorial/LandingPage.tsx prototype/pages/editorial/MentorRail.tsx`

Expected: PASS with no lint errors in changed files.

- [ ] **Step 5: Run the Impeccable detector once**

Run:

```powershell
node C:\Users\Gamer\.agents\skills\impeccable\scripts\detect.mjs --json apps/web/prototype/pages/editorial/LandingPage.tsx apps/web/prototype/pages/editorial/MentorRail.tsx apps/web/prototype/pages/editorial/landing-editorial.css
```

Expected: no blocking findings. Resolve all findings in one bounded edit pass, then rerun only the affected focused tests.

- [ ] **Step 6: Perform bounded visual QA**

Open the public landing page at desktop and mobile widths in one inspection pass. Verify seamless looping, four visible desktop cards, one full mobile card plus a visible next-card edge, pause on hover/focus, manual touch-width scrolling, card height consistency, and unchanged CTA/state layouts. Apply one consolidated correction pass if required, then confirm once.

- [ ] **Step 7: Commit the integrated feature**

```bash
git add apps/web/prototype/pages/editorial/LandingPage.tsx apps/web/prototype/pages/editorial/MentorRail.tsx apps/web/prototype/pages/editorial/mentor-rail.spec.ts apps/web/prototype/pages/editorial/landing-content.spec.ts apps/web/prototype/pages/editorial/landing-editorial.css
git commit -m "feat(web): ship continuous mentor showcase"
```
