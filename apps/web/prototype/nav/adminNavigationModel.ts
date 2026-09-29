import type { NavGroup } from "./config";

export function activeAdminPath(
  pathname: string,
  groups: NavGroup[],
): string | undefined {
  return groups
    .flatMap((group) => group.items)
    .filter(
      (item) =>
        pathname === item.to ||
        (item.to !== "/admin" && pathname.startsWith(`${item.to}/`)),
    )
    .sort((a, b) => b.to.length - a.to.length)[0]?.to;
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
