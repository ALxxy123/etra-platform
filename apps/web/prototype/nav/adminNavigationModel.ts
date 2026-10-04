import type { NavGroup, NavItem } from "./config";

/**
 * أطول مدخل يطابق المسار — فـ`/admin/bootcamps/performance` لا يُحدّد معه
 * `/admin/bootcamps`. الجذر (`/admin`، `/mentor`) يطابق نفسه فقط.
 */
export function activeWorkspacePath(
  pathname: string,
  groups: NavGroup[],
  root: string,
): string | undefined {
  return groups
    .flatMap((group) => group.items)
    .filter(
      (item) =>
        pathname === item.to ||
        (item.to !== root && pathname.startsWith(`${item.to}/`)),
    )
    .sort((a, b) => b.to.length - a.to.length)[0]?.to;
}

export function activeAdminPath(
  pathname: string,
  groups: NavGroup[],
): string | undefined {
  return activeWorkspacePath(pathname, groups, "/admin");
}

export type WorkspaceCrumb = { label: string; to?: string };

/**
 * مسار الصفحة بعد الجذر: القسم النشط، ثم «التفاصيل» حين تكون الصفحة أعمق منه
 * (طالب بعينه، معاينة درس…). آخر عنصر بلا رابط لأنه الصفحة الحالية.
 */
export function workspaceCrumbs(
  pathname: string,
  groups: NavGroup[],
  root: string,
): WorkspaceCrumb[] {
  const active = activeWorkspacePath(pathname, groups, root);
  const item: NavItem | undefined = groups
    .flatMap((group) => group.items)
    .find((entry) => entry.to === active);
  if (!item) return [{ label: "التفاصيل" }];
  if (item.to === root || pathname === item.to) return [{ label: item.label }];
  return [{ label: item.label, to: item.to }, { label: "التفاصيل" }];
}

export function filterAdminNavigation(
  groups: NavGroup[],
  query: string,
): NavGroup[] {
  const term = query.trim().toLocaleLowerCase("ar");
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        `${group.title} ${item.label}`.toLocaleLowerCase("ar").includes(term),
      ),
    }))
    .filter((group) => group.items.length > 0);
}
