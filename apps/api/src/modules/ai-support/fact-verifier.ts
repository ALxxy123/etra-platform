import {
  canon,
  dateClaims,
  declinesToAssert,
  feeContext,
  fold,
  freeClaim,
  hoursOf,
  moneyClaims,
  moneyKind,
  normalizeUrl,
  policyContext,
  policyTopicsMentioned,
  quantityClaims,
  seatClaims,
  segments,
  stateClaims,
  stripLinks,
  timeClaims,
  unlimitedSeatsClaim,
  urlClaims,
  weekdayClaims,
  weekdayOf,
  dateRole,
  type DateRole,
  type QuantityClaim,
  type StateKind,
} from './claims';
import { MAX_MODEL_REPLY_CHARS } from './openrouter.client';
import type { PolicyTopic } from './policy-tools';
import type { PublicBootcamp, PublicBootcampDetail } from './public-tools';

/**
 * Phase 3C deterministic factual-answer verification.
 *
 * The model may only state facts it read in this conversation's tool results. This module keeps those results in a
 * FactLedger and checks the claims it can recognise in the final reply against it:
 *
 *   price · date · clock time · seats · registration state · link · policy quantity (duration, percentage)
 *   · policy topic (a refund / privacy / terms statement needs that topic's approved policy)
 *
 * and, where the sentence (or its paragraph) names exactly one bootcamp, against THAT bootcamp's own facts, so a true
 * price attached to the wrong program is caught. Anything recognisable that the ledger cannot confirm is a violation and
 * the caller replaces the reply with a safe answer (fail closed).
 *
 * Source discipline: each kind of fact is vouched for only by the source that owns it. A bootcamp price, date, seat
 * count or state is vouched for only by that bootcamp's record; a policy fee, deadline, duration or percentage only by
 * an approved policy that was retrieved in this conversation. A number that happens to appear in the other source
 * never validates the claim ("Bootcamp X costs 15 SAR" is not made true by a 15 SAR refund fee).
 *
 * This is a heuristic safety net, NOT a proof. It does not read meaning: a claim worded in a way the extractors do not
 * recognise is not checked, arithmetic on listed values is refused rather than understood, and a program referred to
 * without its full official name or slug is checked against the whole ledger instead of its own record.
 * Violations are closed-vocabulary codes; the reply text is never copied into them.
 */
export type ViolationCode =
  | 'url_not_in_sources'
  | 'url_wrong_bootcamp'
  | 'price_not_in_sources'
  | 'price_wrong_bootcamp'
  | 'date_not_in_sources'
  | 'date_wrong_bootcamp'
  | 'date_role_mismatch'
  | 'time_not_in_sources'
  | 'seats_not_in_sources'
  | 'seats_wrong_bootcamp'
  | 'state_contradicts_sources'
  | 'quantity_not_in_sources'
  | 'policy_not_retrieved'
  | 'reply_too_long';

export interface Verification {
  ok: boolean;
  violations: ViolationCode[];
  /** How many recognised claims of each class were checked (numbers only). */
  claims: Record<'money' | 'dates' | 'times' | 'seats' | 'states' | 'quantities' | 'urls' | 'policies', number>;
}

/**
 * The client rejects a model reply longer than MAX_MODEL_REPLY_CHARS, and the service may append one fixed sentence
 * (the notification limit, under 300 characters). Anything longer cannot have come through the normal path and is
 * refused rather than checked.
 */
export const MAX_VERIFIED_CHARS = MAX_MODEL_REPLY_CHARS + 500;
const DAY_MS = 86_400_000;
/** The official site itself is always a legitimate destination; deeper pages must come from a tool. */
const OFFICIAL_ROOT = 'https://etra.sa';

interface Entry {
  slug: string;
  needles: string[];
  price: number | null;
  status: PublicBootcamp['enrollmentStatus'];
  seatsLeft: number | null;
  seatsLimited: boolean | null;
  url: string | null;
  dates: Set<string>; // YYYY-MM-DD, Asia/Riyadh calendar day
  /** The role of each date, for "starts on / ends on / registration closes on". */
  roleDates: Record<DateRole, string | null>;
  monthDays: Set<string>; // MM-DD
  yearMonths: Set<string>; // YYYY-MM
  months: Set<number>;
  times: Set<string>; // HH:MM, Asia/Riyadh
  weekdays: Set<number>;
  /** Durations stated in the bootcamp's own public text (description, FAQs). */
  quantities: QuantityClaim[];
  /** Durations derived from its listed schedule; they vouch only for a claim that names this bootcamp. */
  schedule: QuantityClaim[];
}

interface PolicyFacts {
  amounts: Set<number>;
  dates: Set<string>;
  monthDays: Set<string>;
  months: Set<number>;
  yearMonths: Set<string>;
  urls: Set<string>;
  quantities: QuantityClaim[];
  freeMention: boolean;
}

function localParts(value: string | null): { date: string; time: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value ?? '');
  return m ? { date: m[1] as string, time: m[2] as string } : null;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

function pushDate(
  target: Pick<Entry, 'dates' | 'monthDays' | 'yearMonths' | 'months'>,
  date: string,
) {
  target.dates.add(date);
  target.monthDays.add(date.slice(5));
  target.yearMonths.add(date.slice(0, 7));
  target.months.add(Number(date.slice(5, 7)));
}

export class FactLedger {
  private readonly entries = new Map<string, Entry>();
  private readonly policy: PolicyFacts = {
    amounts: new Set(),
    dates: new Set(),
    monthDays: new Set(),
    months: new Set(),
    yearMonths: new Set(),
    urls: new Set(),
    quantities: [],
    freeMention: false,
  };
  private policies = 0;
  /** Topics whose approved text was retrieved in this conversation (status ok). Nothing else counts as retrieved. */
  private readonly topics = new Set<PolicyTopic>();

  /** An approved, verified, fresh text for this topic was delivered to the model in this conversation. */
  hasPolicy(topic: string): boolean {
    return this.topics.has(topic as PolicyTopic);
  }

  get bootcampCount(): number {
    return this.entries.size;
  }
  /** Slugs of every bootcamp the model was shown (audit only). */
  get bootcampSlugs(): string[] {
    return [...this.entries.keys()];
  }
  get policyCount(): number {
    return this.policies;
  }
  /** Official pages of the bootcamps read in this conversation (used for the safe fallback answer). */
  get bootcampUrls(): string[] {
    return [...this.entries.values()].flatMap((entry) => (entry.url ? [entry.url] : []));
  }

  addBootcamps(list: readonly PublicBootcamp[]): void {
    for (const bootcamp of list) this.addBootcamp(bootcamp);
  }

  addBootcampDetail(detail: PublicBootcampDetail): void {
    const entry = this.addBootcamp(detail);
    // FAQ text is public content, but it can be stale next to the structured fields. It may vouch for durations and
    // percentages only; prices, dates, times and seats must come from the structured record.
    for (const faq of detail.faqs)
      entry.quantities.push(...quantityClaims(fold(`${faq.question} ${faq.answer}`)));
  }

  addPolicy(view: {
    topic: PolicyTopic;
    text: string;
    officialPageUrl: string | null;
    lastVerifiedOn: string;
  }): void {
    this.policies++;
    this.topics.add(view.topic);
    const folded = fold(view.text);
    for (const claim of moneyClaims(folded)) if (claim.currency === 'SAR') this.policy.amounts.add(claim.amount);
    for (const claim of dateClaims(folded)) {
      if (claim.month === null) continue;
      this.policy.months.add(claim.month);
      if (claim.kind === 'full' && claim.day !== null) {
        this.policy.monthDays.add(`${String(claim.month).padStart(2, '0')}-${String(claim.day).padStart(2, '0')}`);
        if (claim.year !== null)
          this.policy.dates.add(
            `${claim.year}-${String(claim.month).padStart(2, '0')}-${String(claim.day).padStart(2, '0')}`,
          );
      }
      if (claim.year !== null) this.policy.yearMonths.add(`${claim.year}-${String(claim.month).padStart(2, '0')}`);
    }
    const verified = /^(\d{4})-(\d{2})-(\d{2})$/.exec(view.lastVerifiedOn);
    if (verified) {
      this.policy.dates.add(view.lastVerifiedOn);
      this.policy.monthDays.add(view.lastVerifiedOn.slice(5));
      this.policy.months.add(Number(verified[2]));
      this.policy.yearMonths.add(view.lastVerifiedOn.slice(0, 7));
    }
    for (const link of urlClaims(canon(view.text))) if (link.normalized) this.policy.urls.add(link.normalized);
    if (view.officialPageUrl) {
      const official = normalizeUrl(view.officialPageUrl);
      if (official) this.policy.urls.add(official);
    }
    this.policy.quantities.push(...quantityClaims(folded));
    if (freeClaim(folded)) this.policy.freeMention = true;
  }

  /** Internal, read by the verifier. */
  all(): Entry[] {
    return [...this.entries.values()];
  }
  allowedUrls(): Set<string> {
    const urls = new Set<string>([OFFICIAL_ROOT, ...this.policy.urls]);
    for (const entry of this.entries.values()) if (entry.url) urls.add(entry.url);
    return urls;
  }
  policyFacts(): PolicyFacts {
    return this.policy;
  }

  private addBootcamp(bootcamp: PublicBootcamp): Entry {
    const starts = localParts(bootcamp.startsAt);
    const ends = localParts(bootcamp.endsAt);
    const closes = localParts(bootcamp.enrollmentClosesAt);
    const entry: Entry = {
      slug: bootcamp.slug,
      needles: [bootcamp.title, bootcamp.slug]
        .filter((text): text is string => typeof text === 'string')
        .map(fold)
        .filter((text) => text.length >= 4),
      price: bootcamp.priceSAR,
      status: bootcamp.enrollmentStatus,
      seatsLeft: bootcamp.seatsLeft,
      seatsLimited: bootcamp.seatsLimited,
      url: normalizeUrl(bootcamp.url),
      dates: new Set(),
      roleDates: { start: starts?.date ?? null, end: ends?.date ?? null, close: closes?.date ?? null },
      monthDays: new Set(),
      yearMonths: new Set(),
      months: new Set(),
      times: new Set(),
      weekdays: new Set(),
      quantities: [],
      schedule: [],
    };
    for (const part of [starts, ends, closes]) {
      if (!part) continue;
      pushDate(entry, part.date);
      entry.times.add(part.time);
      const [y, m, d] = part.date.split('-').map(Number) as [number, number, number];
      entry.weekdays.add(weekdayOf(y, m, d));
    }
    if (starts && ends) {
      const days = daysBetween(starts.date, ends.date);
      if (days >= 0) {
        for (const n of [days, days + 1]) {
          entry.schedule.push({ n, unit: 'day' });
          for (const weeks of new Set([Math.floor(n / 7), Math.round(n / 7), Math.ceil(n / 7)]))
            entry.schedule.push({ n: weeks, unit: 'week' });
        }
        for (const months of new Set([Math.floor(days / 30.44), Math.round(days / 30.44), Math.ceil(days / 30.44)]))
          entry.schedule.push({ n: months, unit: 'month' });
      }
    }
    if (closes && starts) {
      const days = daysBetween(closes.date, starts.date);
      if (days >= 0) entry.schedule.push({ n: days, unit: 'day' });
    }
    if (bootcamp.shortDescription)
      entry.quantities.push(...quantityClaims(fold(bootcamp.shortDescription)));
    this.entries.set(bootcamp.slug, entry);
    return entry;
  }
}

const key2 = (n: number) => String(n).padStart(2, '0');
const sameNumber = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Entries named in a segment; a name that is only part of a longer matching name does not count twice. */
function mentioned(folded: string, entries: Entry[]): Entry[] {
  const hits = entries.filter((entry) => entry.needles.some((needle) => folded.includes(needle)));
  return hits.filter(
    (entry) =>
      !hits.some(
        (other) =>
          other !== entry &&
          entry.needles.every((needle) =>
            other.needles.some((longer) => longer.length > needle.length && longer.includes(needle)),
          ),
      ),
  );
}

export function verifyReply(reply: string, ledger: FactLedger): Verification {
  const violations = new Set<ViolationCode>();
  const claims: Verification['claims'] = {
    money: 0, dates: 0, times: 0, seats: 0, states: 0, quantities: 0, urls: 0, policies: 0,
  };
  if (reply.length > MAX_VERIFIED_CHARS) {
    return { ok: false, violations: ['reply_too_long'], claims };
  }
  const entries = ledger.all();
  const policy = ledger.policyFacts();

  // Links are judged on the whole reply, case-preserved, before any other claim is read.
  const allowed = ledger.allowedUrls();
  for (const link of urlClaims(canon(reply))) {
    claims.urls++;
    if (link.normalized === null || !allowed.has(link.normalized)) violations.add('url_not_in_sources');
  }

  const parts = segments(reply);
  const blockEntities = new Map<number, Set<Entry>>();
  const own = parts.map((part) => mentioned(stripLinks(part.folded), entries));
  parts.forEach((part, index) => {
    const set = blockEntities.get(part.block) ?? new Set<Entry>();
    for (const entry of own[index] ?? []) set.add(entry);
    blockEntities.set(part.block, set);
  });

  parts.forEach((part, index) => {
    const direct = own[index] ?? [];
    const block = [...(blockEntities.get(part.block) ?? [])];
    const scope: Entry | null =
      direct.length === 1 ? (direct[0] as Entry) : direct.length === 0 && block.length === 1 ? (block[0] as Entry) : null;
    const text = stripLinks(part.folded);

    // ── a bootcamp's page attached to a sentence that names a different bootcamp ──
    // (by name in the sentence, or by the single bootcamp the paragraph is about).
    if (scope) {
      for (const link of urlClaims(part.folded)) {
        const owner = entries.find((entry) => entry.url !== null && entry.url === link.normalized);
        if (owner && owner !== scope) violations.add('url_wrong_bootcamp');
      }
    }
    const pool = scope ? [scope] : entries;
    const others = scope ? entries.filter((entry) => entry !== scope) : [];

    // A policy statement (fee, deadline, duration, percentage) may be vouched for by an approved policy; a statement
    // about a bootcamp may not. A sentence that names a bootcamp counts as a policy statement only when it also carries
    // an explicit policy cue (refund, cancellation, fee, terms...) and, for dates, no starts/ends/closes cue.
    const policyStatement = scope === null || policyContext(text);

    // ── prices ── a program price is vouched for by program records only; a fee/charge by an approved policy only.
    for (const claim of moneyClaims(text)) {
      claims.money++;
      if (claim.currency === 'OTHER') {
        violations.add('price_not_in_sources');
        continue;
      }
      if (moneyKind(text, claim) === 'policy_fee') {
        if (![...policy.amounts].some((a) => sameNumber(a, claim.amount))) violations.add('price_not_in_sources');
        continue;
      }
      const matches = (entry: Entry) => entry.price !== null && sameNumber(entry.price, claim.amount);
      if (scope ? matches(scope) : entries.some(matches)) continue;
      violations.add(scope && others.some(matches) ? 'price_wrong_bootcamp' : 'price_not_in_sources');
    }
    if (freeClaim(text)) {
      claims.money++;
      const free = (entry: Entry) => entry.price === 0;
      // "No fee for cancellation" (a policy statement) is not "this bootcamp is free".
      if (feeContext(text)) {
        if (!policy.freeMention) violations.add('price_not_in_sources');
      } else if (scope ? !free(scope) : !entries.some(free)) {
        violations.add(scope ? 'price_wrong_bootcamp' : 'price_not_in_sources');
      }
    }

    // ── dates ──
    const dated = dateClaims(text);
    const datesOf = (entry: Entry) => entry.dates;
    const resolvedWeekdays: number[] = [];
    for (const claim of dated) {
      claims.dates++;
      if (claim.kind === 'hijri' || claim.kind === 'invalid' || claim.month === null) {
        violations.add('date_not_in_sources');
        continue;
      }
      const month = claim.month;
      // The role the sentence gives the date (starts / ends / registration closes). A date with a role is a bootcamp
      // date: a policy date can never stand in for it.
      const role = dateRole(text, claim.index);
      const policyMayVouch = role === null && policyStatement;
      if (claim.kind === 'month') {
        const holds = (entry: Entry) =>
          claim.year === null ? entry.months.has(month) : entry.yearMonths.has(`${claim.year}-${key2(month)}`);
        const inPolicy =
          policyMayVouch &&
          (claim.year === null ? policy.months.has(month) : policy.yearMonths.has(`${claim.year}-${key2(month)}`));
        if (inPolicy || (scope ? holds(scope) : entries.some(holds))) continue;
        violations.add(scope && others.some(holds) ? 'date_wrong_bootcamp' : 'date_not_in_sources');
        continue;
      }
      const day = claim.day as number;
      const iso = claim.year === null ? null : `${claim.year}-${key2(month)}-${key2(day)}`;
      const monthDay = `${key2(month)}-${key2(day)}`;
      const holds = (entry: Entry) => (iso ? datesOf(entry).has(iso) : entry.monthDays.has(monthDay));
      const inPolicy = policyMayVouch && (iso ? policy.dates.has(iso) : policy.monthDays.has(monthDay));
      if (inPolicy || (scope ? holds(scope) : entries.some(holds))) {
        // The date exists for this bootcamp; is it the date of the thing the sentence says it is?
        if (role) {
          const playsRole = (entry: Entry) => {
            const wanted = entry.roleDates[role];
            return wanted !== null && (iso ? wanted === iso : wanted.slice(5) === monthDay);
          };
          if (scope ? !playsRole(scope) : !entries.some(playsRole)) violations.add('date_role_mismatch');
        }
        const year =
          claim.year ??
          [...pool.flatMap((entry) => [...entry.dates])].find((date) => date.slice(5) === monthDay)?.slice(0, 4);
        if (year) resolvedWeekdays.push(weekdayOf(Number(year), month, day));
        continue;
      }
      violations.add(scope && others.some(holds) ? 'date_wrong_bootcamp' : 'date_not_in_sources');
    }
    const weekdays = weekdayClaims(text);
    if (weekdays.length) {
      claims.dates++;
      const allowedDays = resolvedWeekdays.length
        ? new Set(resolvedWeekdays)
        : new Set(pool.flatMap((entry) => [...entry.weekdays]));
      if (!weekdays.every((day) => allowedDays.has(day))) violations.add('date_not_in_sources');
    }

    // ── clock times ──
    for (const claim of timeClaims(text)) {
      claims.times++;
      const allowedTimes = new Set(pool.flatMap((entry) => [...entry.times]));
      const ok = hoursOf(claim).some((hour) => allowedTimes.has(`${key2(hour)}:${key2(claim.minute)}`));
      if (!ok) violations.add('time_not_in_sources');
    }

    // ── seats ──
    for (const count of seatClaims(text)) {
      claims.seats++;
      const matches = (entry: Entry) => entry.seatsLeft !== null && entry.seatsLeft === count;
      if (scope ? matches(scope) : entries.some(matches)) continue;
      violations.add(scope && others.some(matches) ? 'seats_wrong_bootcamp' : 'seats_not_in_sources');
    }
    if (unlimitedSeatsClaim(text)) {
      claims.seats++;
      const unlimited = (entry: Entry) => entry.seatsLimited === false;
      if (scope ? !unlimited(scope) : !entries.some(unlimited)) violations.add('state_contradicts_sources');
    }

    // ── registration state (negation-aware; an unknown status can confirm nothing) ──
    for (const claim of stateClaims(text)) {
      claims.states++;
      const truth = (entry: Entry, state: StateKind) =>
        entry.status === null
          ? null
          : state === 'sold_out'
            ? entry.status === 'sold_out'
            : state === 'closed'
              ? entry.status === 'sold_out' || entry.status === 'enrollment_closed'
              : entry.status === 'open';
      const holds = (entry: Entry) => {
        const value = truth(entry, claim.state);
        return value === null ? false : claim.negated ? !value : value;
      };
      if (scope ? !holds(scope) : !entries.some(holds)) violations.add('state_contradicts_sources');
    }

    // ── durations and percentages: an approved policy (policy statements only), the bootcamp's own text, or its schedule ──
    for (const claim of quantityClaims(text)) {
      claims.quantities++;
      // Schedule-derived durations count only for a named bootcamp (or the only one in the conversation).
      const scheduled = scope ?? (entries.length === 1 ? entries[0] : null);
      const sources = [
        ...(policyStatement ? policy.quantities : []),
        ...pool.flatMap((entry) => entry.quantities),
        ...(scheduled ? scheduled.schedule : []),
      ];
      if (!sources.some((source) => source.unit === claim.unit && Math.abs(source.n - claim.n) < 1e-9))
        violations.add('quantity_not_in_sources');
    }

    // ── policy topics: a statement about refunds, privacy or terms needs that topic's approved text ──
    // Calling a bootcamp tool never substitutes for it. A sentence that only declines or redirects is not a statement.
    const topics = policyTopicsMentioned(text);
    if (topics.length && !declinesToAssert(text)) {
      for (const topic of topics) {
        claims.policies++;
        if (!ledger.hasPolicy(topic)) violations.add('policy_not_retrieved');
      }
    }
  });

  return { ok: violations.size === 0, violations: [...violations], claims };
}
