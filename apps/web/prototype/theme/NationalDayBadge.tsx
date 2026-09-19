import { NATIONAL_DAY_ENABLED } from "./national-day";

export function NationalDayBadge() {
  if (!NATIONAL_DAY_ENABLED) return null;
  return (
    <span className="national-day-badge">
      <img
        className="national-day-flag"
        src="/illustrations/national-day-flag.svg"
        alt=""
        width={28}
        height={19}
        decoding="async"
      />{" "}
      همّة تقنية لوطن طموح
    </span>
  );
}
