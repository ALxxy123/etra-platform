import { NATIONAL_DAY_ENABLED } from "./national-day";

export function NationalDayBadge() {
  if (!NATIONAL_DAY_ENABLED) return null;
  return (
    <span className="national-day-badge">
      <img
        className="national-day-flag"
        src="/illustrations/national-day-flag.svg"
        alt=""
        width={24}
        height={16}
      />{" "}
      همّة تقنية لوطن طموح
    </span>
  );
}
