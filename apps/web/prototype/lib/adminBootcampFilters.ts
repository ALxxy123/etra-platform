import type { Bootcamp } from "./bootcamps";

export function filterAdminBootcamps(
  items: Bootcamp[],
  query: string,
  status: string,
  delivery: string,
): Bootcamp[] {
  const term = query.trim().toLocaleLowerCase("ar");
  return items.filter(
    (item) =>
      (status === "ALL" || (item.course.status ?? "DRAFT") === status) &&
      (delivery === "ALL" ||
        (item.course.deliveryMode ?? "LIVE") === delivery) &&
      [item.course.title, item.course.slug, item.mentor?.fullName ?? ""].some(
        (value) => value.toLocaleLowerCase("ar").includes(term),
      ),
  );
}
