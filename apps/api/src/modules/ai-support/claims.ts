/**
 * Claim extractors for the Phase 3C factual-answer verification. Pure and deterministic: text in, typed claims out.
 *
 * What this is: a closed set of regular-expression extractors for the claim classes that matter commercially (price,
 * date, clock time, seats, registration state, link, policy quantity). What it is NOT: natural-language understanding.
 * A claim phrased in a way these patterns do not recognise is not seen, so a reply that passes has been checked against
 * the recognised claims only. The limits are listed in docs/ai-support-architecture.md (§3C).
 *
 * The text is model output, so the patterns avoid nested quantifiers and every digit-led pattern has a left boundary
 * (a lookbehind): without one, a run of digits is re-scanned from each of its positions, which is quadratic. That defect
 * existed in the first version of this file and was found by measurement; `fact-verifier.spec.ts` benchmarks adversarial
 * inputs at the reply cap. Measured behaviour, not a proof of linearity for every possible input.
 */

// Soft hyphen, zero-width and bidi control characters, word joiner, BOM. Built from code points so the source stays plain ASCII.
const INVISIBLE_RANGES: Array<[number, number]> = [[0xad, 0xad], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x2069], [0xfeff, 0xfeff]];
const ZERO_WIDTH = new RegExp(`[${INVISIBLE_RANGES.map(([a, b]) => String.fromCharCode(a) + '-' + String.fromCharCode(b)).join('')}]`, 'g');
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const TASHKEEL = /[ً-ٰٟـ]/g;

/**
 * Canonical text: compatibility-normalised (full-width digits and the rial sign become ordinary characters),
 * invisible characters removed, Arabic-Indic digits and separators turned into ASCII. Case is preserved (URL paths).
 */
export function canon(text: string): string {
  return text
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(ARABIC_DIGITS, (digit) =>
      String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660)),
    )
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')
    .replace(/٪/g, '%');
}

/** Matching form: lower case, no diacritics, and the usual Arabic orthographic variants collapsed. */
export function fold(text: string): string {
  return canon(text)
    .replace(TASHKEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىیې]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ک/g, 'ك')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase();
}

export interface Segment {
  /** Folded text of one sentence / list line / clause. */
  folded: string;
  /** Paragraph index: segments of one paragraph share it. */
  block: number;
}

/** Sentence, line and Arabic-clause boundaries. A full stop only ends a sentence before whitespace, never inside 1.5 or etra.sa. */
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  fold(text)
    .split(/\n\s*\n/)
    .forEach((paragraph, block) => {
      for (const part of paragraph.split(/\.(?=\s|$)|[!?\n؟؛،]|…/)) {
        if (part.trim()) out.push({ folded: part.trim(), block });
      }
    });
  return out;
}

const AR = '[\\u0600-\\u06ff]';

// ───────────────────────── number words ─────────────────────────

const WORD_VALUES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, sixty: 60, ninety: 90,
  // Arabic, folded (ة→ه, أ→ا). Masculine and feminine forms.
  صفر: 0, واحد: 1, واحده: 1, اثنان: 2, اثنين: 2, اثنتان: 2, اثنتين: 2,
  ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7,
  ثمان: 8, ثماني: 8, ثمانيه: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10,
  عشرون: 20, عشرين: 20, ثلاثون: 30, ثلاثين: 30, اربعون: 40, اربعين: 40, ستون: 60, ستين: 60, تسعون: 90, تسعين: 90,
};
const WORD_ALT = Object.keys(WORD_VALUES)
  .sort((a, b) => b.length - a.length)
  .join('|');
const NUM = `(\\d+(?:\\.\\d+)?|${WORD_ALT})`;
const NUM_NO_WORDS = '(\\d+(?:\\.\\d+)?)';

function numberValue(token: string): number | null {
  if (/^\d/.test(token)) {
    const value = Number(token);
    return Number.isFinite(value) ? value : null;
  }
  return WORD_VALUES[token] ?? null;
}

// ───────────────────────── money ─────────────────────────

export interface MoneyClaim {
  amount: number;
  currency: 'SAR' | 'OTHER';
  /** Where the claim sits in the text it was read from, and how long it is (for the cue window around it). */
  index: number;
  length: number;
}

// The lookbehind keeps a match from starting inside a number it did not start ("1,499" is one amount, not "499").
const AMOUNT = '(?<!\\d|\\d,)(\\d[\\d,]*(?:\\.\\d+)?)';
const SAR_WORD = `(?:ريالا?ت?|ر\\.?\\s?س\\.?|riyals?|sar|sr)(?![a-z]|${AR})`;
const OTHER_WORD = `(?:دولار\\S*|يورو|دينار|درهم|جنيه|usd|eur|gbp|aed|egp|dollars?|euros?|pounds?|dirhams?)(?![a-z])`;
const MONEY_PATTERNS: Array<[RegExp, 'SAR' | 'OTHER']> = [
  [new RegExp(`${AMOUNT}\\s*${SAR_WORD}`, 'g'), 'SAR'],
  [new RegExp(`(?<![a-z])(?:sar|sr|ريال|ر\\.س)\\s*:?\\s*${AMOUNT}`, 'g'), 'SAR'],
  [new RegExp(`${AMOUNT}\\s*${OTHER_WORD}`, 'g'), 'OTHER'],
  [new RegExp(`(?:[$€£]|usd|eur|gbp)\\s*${AMOUNT}`, 'g'), 'OTHER'],
];

export function moneyClaims(folded: string): MoneyClaim[] {
  const claims: MoneyClaim[] = [];
  for (const [pattern, currency] of MONEY_PATTERNS) {
    for (const match of folded.matchAll(pattern)) {
      const amount = Number((match[1] ?? '').replace(/,/g, ''));
      if (Number.isFinite(amount)) claims.push({ amount, currency, index: match.index ?? 0, length: match[0].length });
    }
  }
  return claims;
}

/**
 * What a money amount is about, judged from the words right around it. A program price may only be vouched for by a
 * program record; a fee, charge or deduction may only be vouched for by an approved policy. Never the other way round:
 * a policy fee must not validate a bootcamp price, and a bootcamp price must not validate a policy fee.
 */
export type MoneyKind = 'price' | 'policy_fee';
const FEE_CUE =
  /\b(?:fees?|charges?|charged|penalt(?:y|ies)|deduct\w*|processing|administrative|surcharge)\b|رسوم|غرامه|غرامات|مصاريف|استقطاع|يخصم/;
const PRICE_CUE =
  /\b(?:price[ds]?|prices|costs?|costing|worth|tuition|total)\b|\b(?:tuition|registration|enrol?lment|program(?:me)?|bootcamp|course)\s+fees?\b|سعر|اسعار|بسعر|تكلفه|تكاليف|يكلف|تكلف|ثمن|الاشتراك|رسوم\s+(?:ال)?(?:معسكر|برنامج|اشتراك|تسجيل|دراسه)/;
export function moneyKind(folded: string, claim: Pick<MoneyClaim, 'index' | 'length'>): MoneyKind {
  const around = folded.slice(Math.max(0, claim.index - 40), claim.index + claim.length + 12);
  return FEE_CUE.test(around) && !PRICE_CUE.test(around) ? 'policy_fee' : 'price';
}

/** The sentence talks about a fee/charge and not about the price of the program (for "free"). */
export function feeContext(folded: string): boolean {
  return FEE_CUE.test(folded) && !PRICE_CUE.test(folded);
}

// ───────────────────────── policy topics ─────────────────────────

/** Wording that makes a sentence a statement about refunds, cancellations, deadlines or fees of a policy. */
const POLICY_CUE =
  /\b(?:refunds?|refunded|refundable|cancel\w*|withdraw\w*|privacy|terms|polic(?:y|ies)|money[- ]back|grace|cooling|processing)\b|استرداد|استرجاع|الغاء|سياسه|خصوصيه|شروط|احكام|مهله|معالجه|رسوم/;
export function policyContext(folded: string): boolean {
  return POLICY_CUE.test(folded);
}

export type PolicyTopicName = 'refund_policy' | 'terms_and_conditions' | 'privacy_policy';
const TOPIC_CUES: Array<[PolicyTopicName, RegExp]> = [
  ['refund_policy', /\b(?:refunds?|refunded|refundable|money[- ]back|cancel\w*|reimburs\w*)\b|استرداد|استرجاع|استعاد\S*|(?:ارجاع|اعاده|رد)\s+(?:ال)?(?:مبلغ|مال|اموال|رسوم|فلوس)|الغاء/],
  ['privacy_policy', /\bprivacy\b|\bpersonal\s+data\b|\bdata\s+protection\b|خصوصيه|البيانات\s+الشخصيه|بياناتك\s+الشخصيه|حمايه\s+البيانات/],
  ['terms_and_conditions', /\bterms\s+(?:and|&)\s+conditions\b|\bterms\s+of\s+(?:use|service)\b|\bt&cs?\b|الشروط\s+(?:و\s?)?الاحكام|الاحكام\s+و\s?الشروط|شروط\s+(?:الاستخدام|الخدمه)/],
];
/** Policy topics a sentence speaks about. `about_etra` has no cue: nothing recognisable separates it from ordinary talk. */
export function policyTopicsMentioned(folded: string): PolicyTopicName[] {
  return TOPIC_CUES.filter(([, pattern]) => pattern.test(folded)).map(([topic]) => topic);
}

/** The sentence declines or redirects ("I can't confirm the refund policy, please contact support") instead of asserting. */
const NON_ASSERTION =
  /\bcannot\b|\bcan'?t\b|\bunable\b|\bnot\s+able\b|\bdo(?:es)?n'?t\s+have\b|\bdo\s+not\s+have\b|\bno\s+approved\b|\bnot\s+available\b|\bunavailable\b|\bplease\s+(?:check|visit|contact|refer)\b|\bcontact\s+(?:etra\s+)?support\b|\bofficial\s+(?:page|website|site)\b|لا\s+(?:استطيع|اقدر|املك|اعرف|يمكنني|يتوفر|تتوفر)|غير\s+متاح|راجع|تواصل|الدعم|الصفحه\s+الرسميه|الموقع\s+الرسمي/;
export function declinesToAssert(folded: string): boolean {
  return NON_ASSERTION.test(folded);
}

/** Benefit nouns that make "free" describe a feature, not the price ("شهادة مجانية"). */
const FREE_BENEFIT = /(?:شهاده|شهادات|تسجيل|تسجيلات|جلسه|جلسات|وصول|محتوي|موارد|نسخه|استشاره|معاينه|لقاء|ورشه)\s+(?:\S+\s+)?مجان/;
const FREE_AR = new RegExp(
  `(?:^|\\s)(?:ب)?مجان[^\\s]*(?!${AR})|(?:بدون|بلا)\\s+(?:رسوم|تكلفه|مقابل)`,
);
const FREE_EN =
  /\b(?:is|are|be|totally|completely|entirely|100%)\s+free\b(?!\s+(?:to|for|of\s+\w+ing))|\bfree\s+of\s+charge\b|\bfor\s+free\b|\bcosts?\s+nothing\b|\bno\s+(?:cost|fee|charge)\b|\bat\s+no\s+(?:cost|charge)\b|\bzero\s+cost\b/;

/** The text says the thing is free of charge (not merely that some feature is free). */
export function freeClaim(folded: string): boolean {
  return (FREE_AR.test(folded) && !FREE_BENEFIT.test(folded)) || FREE_EN.test(folded);
}

// ───────────────────────── dates, weekdays, clock times ─────────────────────────

const MONTHS: Array<[string, number]> = [
  ['يناير', 1], ['فبراير', 2], ['مارس', 3], ['ابريل', 4], ['مايو', 5], ['يونيو', 6], ['يونيه', 6], ['يوليو', 7],
  ['يوليه', 7], ['اغسطس', 8], ['سبتمبر', 9], ['اكتوبر', 10], ['نوفمبر', 11], ['ديسمبر', 12],
  ['كانون الثاني', 1], ['شباط', 2], ['اذار', 3], ['نيسان', 4], ['ايار', 5], ['حزيران', 6], ['تموز', 7],
  ['ايلول', 9], ['تشرين الاول', 10], ['تشرين الثاني', 11], ['كانون الاول', 12],
  ['january', 1], ['february', 2], ['march', 3], ['april', 4], ['may', 5], ['june', 6], ['july', 7],
  ['august', 8], ['september', 9], ['october', 10], ['november', 11], ['december', 12],
  ['jan', 1], ['feb', 2], ['mar', 3], ['apr', 4], ['jun', 6], ['jul', 7], ['aug', 8], ['sept', 9], ['sep', 9],
  ['oct', 10], ['nov', 11], ['dec', 12],
];
const MONTH_VALUE = new Map(MONTHS);
const MONTH_ALT = [...MONTH_VALUE.keys()].sort((a, b) => b.length - a.length).join('|');
/** Month names that are safe to read as a month even without a day number ("may" is a verb). */
const MONTH_ONLY_ALT = MONTHS.filter(([name]) => name.length > 3 && name !== 'may' && name !== 'sept')
  .map(([name]) => name)
  .sort((a, b) => b.length - a.length)
  .join('|');
const MONTH_BOUND = `(?![a-z]|${AR})`;

export interface DateClaim {
  kind: 'full' | 'month' | 'hijri' | 'invalid';
  year: number | null;
  month: number | null;
  day: number | null;
  /** Where the date sits in the text it was read from (for the role cue just before it). */
  index: number;
}

function validDay(year: number | null, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const reference = year ?? 2024; // a leap year: 29 February is plausible when the year is not stated
  const probe = new Date(Date.UTC(reference, month - 1, day));
  return probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

const HIJRI_MONTH =
  /(?:^|\s)(?:محرم|ربيع\s+(?:الاول|الاخر|الثاني)|جمادي(?:\s+(?:الاولي|الاخره|الثانيه))?|رجب|شعبان|رمضان|شوال|ذو\s+القعده|ذي\s+القعده|ذو\s+الحجه|ذي\s+الحجه)(?!\S)/;
const HIJRI_YEAR = new RegExp(`(?<!\\d)14\\d{2}\\s*(?:ه|هجري|هجريه|ah|hijri)(?!${AR}|[a-z])`);

export function dateClaims(folded: string): DateClaim[] {
  const claims: DateClaim[] = [];
  const consumed: Array<[number, number]> = [];
  const taken = (start: number, end: number) => consumed.some(([a, b]) => start < b && end > a);
  const push = (match: RegExpMatchArray, year: number | null, month: number, day: number) => {
    const start = match.index ?? 0;
    consumed.push([start, start + match[0].length]);
    claims.push(
      validDay(year, month, day)
        ? { kind: 'full', year, month, day, index: start }
        : { kind: 'invalid', year, month, day, index: start },
    );
  };

  for (const m of folded.matchAll(/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?!\d)/g))
    push(m, Number(m[1]), Number(m[2]), Number(m[3]));
  for (const m of folded.matchAll(/(?<![\d/.])(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?![\d/.])/g)) {
    // Day/month/year is the Saudi convention; when that reading is impossible the other order is judged instead.
    const [a, b, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (validDay(year, b, a)) push(m, year, b, a);
    else push(m, year, a, b);
  }
  const dayFirst = new RegExp(
    `(?<![\\d:.])(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+|من\\s+|شهر\\s+)?(${MONTH_ALT})\\.?${MONTH_BOUND}(?:\\s*,?\\s*(\\d{4})(?!\\d))?`,
    'g',
  );
  for (const m of folded.matchAll(dayFirst)) {
    if (taken(m.index ?? 0, (m.index ?? 0) + m[0].length)) continue;
    push(m, m[3] ? Number(m[3]) : null, MONTH_VALUE.get(m[2] ?? '') ?? 0, Number(m[1]));
  }
  const monthFirst = new RegExp(
    `(?<![a-z\\u0600-\\u06ff])(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:\\s*,?\\s*(\\d{4})(?!\\d))?`,
    'g',
  );
  for (const m of folded.matchAll(monthFirst)) {
    if (taken(m.index ?? 0, (m.index ?? 0) + m[0].length)) continue;
    push(m, m[3] ? Number(m[3]) : null, MONTH_VALUE.get(m[1] ?? '') ?? 0, Number(m[2]));
  }
  const monthOnly = new RegExp(
    `(?<![a-z\\u0600-\\u06ff])(${MONTH_ONLY_ALT})${MONTH_BOUND}(?:\\s+(\\d{4})(?!\\d))?`,
    'g',
  );
  for (const m of folded.matchAll(monthOnly)) {
    const start = m.index ?? 0;
    if (taken(start, start + m[0].length)) continue;
    claims.push({
      kind: 'month',
      year: m[2] ? Number(m[2]) : null,
      month: MONTH_VALUE.get(m[1] ?? '') ?? null,
      day: null,
      index: start,
    });
  }
  if (HIJRI_MONTH.test(folded) || HIJRI_YEAR.test(folded))
    claims.push({ kind: 'hijri', year: null, month: null, day: null, index: 0 });
  return claims;
}

export type DateRole = 'start' | 'end' | 'close';
const ROLE_CUES: Array<[DateRole, RegExp]> = [
  ['start', /(?:يبدا|تبدا|ابتداء|بدايه|ينطلق|تنطلق|انطلاق|starts?|starting|begins?|beginning|start\s+date|kicks?\s+off|commences?)/g],
  ['end', /(?:ينتهي|تنتهي|نهايه|ends?|ending|finish(?:es)?|concludes?)/g],
  ['close', /(?:يغلق|تغلق|يقفل|اخر\s+موعد|اخر\s+يوم|اخر\s+فرصه|الموعد\s+النهائي|closes?|closing|deadline|last\s+day|(?:register|enrol?l?|apply|sign\s+up)\s+by)/g],
];
/** Another date, a range connector or a sentence break between the cue and the date means the cue is about something else. */
const ROLE_BREAK =
  /\d|[.!?؟]|(?:^|\s)(?:الي|حتى|until|through|to)(?:\s|$)|[-–—]|(?:يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر|january|february|march|april|june|july|august|september|october|november|december)/;

/** The role the nearest explicit cue just before a date gives it (starts / ends / registration closes), or null. */
export function dateRole(text: string, index: number): DateRole | null {
  const windowStart = Math.max(0, index - 80);
  const before = text.slice(windowStart, index);
  let best: { role: DateRole; end: number } | null = null;
  for (const [role, pattern] of ROLE_CUES) {
    for (const m of before.matchAll(pattern)) {
      const end = (m.index ?? 0) + m[0].length;
      if (!best || end > best.end) best = { role, end };
    }
  }
  if (!best) return null;
  return ROLE_BREAK.test(before.slice(best.end)) ? null : best.role;
}

const WEEKDAYS: Array<[string, number]> = [
  ['sunday', 0], ['monday', 1], ['tuesday', 2], ['wednesday', 3], ['thursday', 4], ['friday', 5], ['saturday', 6],
  ['الاحد', 0], ['الاثنين', 1], ['الاتنين', 1], ['الثلاثاء', 2], ['الاربعاء', 3], ['الخميس', 4], ['الجمعه', 5],
  ['السبت', 6],
];
const WEEKDAY_RE = new RegExp(
  `(?<![a-z\\u0600-\\u06ff])(${WEEKDAYS.map(([name]) => name).join('|')})(?![a-z\\u0600-\\u06ff])`,
  'g',
);
const WEEKDAY_VALUE = new Map(WEEKDAYS);

/** Weekday numbers (0 = Sunday) named in the text. */
export function weekdayClaims(folded: string): number[] {
  return [...folded.matchAll(WEEKDAY_RE)].map((m) => WEEKDAY_VALUE.get(m[1] ?? '') as number);
}

export function weekdayOf(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export interface TimeClaim {
  hour: number;
  minute: number;
  /** null: no am/pm or Arabic period word, so the hour may be read in 12- or 24-hour form. */
  period: 'am' | 'pm' | 'noon' | 'night' | null;
}

const PM_WORD = new Set(['pm', 'p.m.', 'p.m', 'م', 'مساء', 'عصرا']);
const AM_WORD = new Set(['am', 'a.m.', 'a.m', 'ص', 'صباحا', 'فجرا']);
const PERIOD = `(am|pm|a\\.m\\.?|p\\.m\\.?|ص|م|صباحا|مساء|ظهرا|عصرا|ليلا|فجرا)(?![a-z]|${AR})`;

function periodOf(word: string | undefined): TimeClaim['period'] {
  if (!word) return null;
  if (PM_WORD.has(word)) return 'pm';
  if (AM_WORD.has(word)) return 'am';
  if (word === 'ظهرا') return 'noon';
  return 'night';
}

export function timeClaims(folded: string): TimeClaim[] {
  const claims: TimeClaim[] = [];
  const clock = new RegExp(`(?<![\\d+:])(\\d{1,2}):(\\d{2})(?::\\d{2})?(?!\\d)(?:\\s*${PERIOD})?`, 'g');
  for (const m of folded.matchAll(clock)) {
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    if (hour > 24 || minute > 59) {
      claims.push({ hour: 99, minute: 99, period: null });
      continue;
    }
    claims.push({ hour, minute, period: periodOf(m[3]) });
  }
  const bare = new RegExp(`(?<![\\d:.+])(\\d{1,2})\\s*${PERIOD}`, 'g');
  for (const m of folded.matchAll(bare)) {
    const hour = Number(m[1]);
    // "5 م" with a following Arabic letter is a seat/meter word, already excluded by the lookahead in PERIOD.
    if (hour < 1 || hour > 12) continue;
    claims.push({ hour, minute: 0, period: periodOf(m[2]) });
  }
  return claims;
}

/** The 24-hour hours a time claim can mean. One element when a period word fixes it, two when it is ambiguous. */
export function hoursOf(claim: TimeClaim): number[] {
  const { hour, period } = claim;
  if (hour === 99) return [];
  if (period === 'pm') return [hour < 12 ? hour + 12 : hour];
  if (period === 'am') return [hour === 12 ? 0 : hour];
  if (period === 'noon') return [hour >= 1 && hour <= 5 ? hour + 12 : hour];
  if (period === 'night') return [hour === 12 ? 0 : hour >= 6 && hour < 12 ? hour + 12 : hour];
  if (hour === 0 || hour >= 13) return [hour % 24];
  return [hour % 24, (hour + 12) % 24];
}

// ───────────────────────── seats and registration state ─────────────────────────

const SEAT_UNIT = `(?:مقعد|مقاعد)${AR}*|seats?|spots?|places?|slots?`;
const SEAT_AVAILABILITY = `left|remaining|available|ال?متبقي${AR}*|ال?متاح${AR}*`;

export function seatClaims(folded: string): number[] {
  const counts: number[] = [];
  const patterns: RegExp[] = [
    new RegExp(`(?<![\\d.a-z\\u0600-\\u06ff])${NUM}\\s*(?:${SEAT_UNIT})(?![a-z])`, 'g'),
    new RegExp(`(?:${SEAT_UNIT})\\s+(?:${SEAT_AVAILABILITY})\\s*[:=\\-]?\\s*${NUM_NO_WORDS}`, 'g'),
    new RegExp(`(?:${SEAT_AVAILABILITY})\\s+(?:${SEAT_UNIT})\\s*[:=\\-]?\\s*${NUM_NO_WORDS}`, 'g'),
  ];
  for (const pattern of patterns) {
    for (const m of folded.matchAll(pattern)) {
      const value = numberValue(m[1] ?? '');
      if (value !== null) counts.push(value);
    }
  }
  if (/مقعد\s+واحد|اخر\s+مقعد|(?:last|final)\s+seat/.test(folded)) counts.push(1);
  return counts;
}

/** The text says the number of seats is unlimited. */
export function unlimitedSeatsClaim(folded: string): boolean {
  return /مقاعد[^.\n]{0,60}غير\s+محدود|unlimited\s+(?:seats|spots|places)|no\s+seat\s+limit|no\s+limit\s+(?:on|to)\s+(?:the\s+)?(?:number\s+of\s+)?(?:seats|spots)|(?:seats|spots)\s+(?:are\s+)?unlimited/.test(
    folded,
  );
}

export type StateKind = 'sold_out' | 'closed' | 'open';
export interface StateClaim {
  state: StateKind;
  negated: boolean;
}

const SEATS_WORD = /مقاعد|مقعد|seat|spot|capacity/;
const EN_NEGATION = /(?:\bnot\b|\bno\s+longer\b|n't\b|\bnever\b)/;
// The negator must govern the cue within two words ("غير مغلق", "لم تكتمل"), so an earlier clause does not flip it.
const AR_NEGATION = /(?:^|\s)و?(?:لم|لن|لا|ليس|ليست|غير)\s+(?:\S+\s+){0,2}$/;
// "لا يزال / ما زال" means "still", not a negation of what follows ("التسجيل لا يزال مفتوحاً").
const AR_STILL = /(?:^|\s)و?(?:لا|ما)\s+(?:يزال|تزال|زال)\S*/g;

function negatedBefore(text: string, index: number): boolean {
  // A cue can start mid-word ("لم تكتمل" matches inside "تكتمل"): judge from the start of that word.
  let start = index;
  while (start > 0 && !/\s/.test(text.charAt(start - 1))) start--;
  const before = text.slice(Math.max(0, start - 30), start).replace(AR_STILL, ' ');
  return EN_NEGATION.test(before.slice(-25)) || AR_NEGATION.test(before);
}

interface StateCue {
  state: StateKind;
  pattern: RegExp;
  /** The segment must also contain this, or the cue word means something else. */
  needs?: RegExp;
}
const STATE_CUES: StateCue[] = [
  { state: 'sold_out', pattern: /\b(?:sold\s*out|fully\s+booked|at\s+capacity)\b/g },
  {
    state: 'sold_out',
    pattern: /(?<=\b(?:is|are|now|already|become|became|not|isn't|aren't)\s+(?:completely\s+|totally\s+)?)full\b/g,
  },
  {
    state: 'sold_out',
    pattern: /\bno\s+seats\s+(?:are\s+)?(?:left|remaining|available)|\bseats\s+(?:are\s+)?(?:all\s+)?(?:taken|gone)\b/g,
  },
  { state: 'sold_out', pattern: /لا\s+توجد\s+مقاعد/g },
  // "اكتمل" is only "sold out" next to a seats word ("اكتمل الدفع" is something else).
  { state: 'sold_out', pattern: /(?:ا?كتمل|مكتمل|نفد)\S*/g, needs: SEATS_WORD },
  { state: 'closed', pattern: /\b(?:closed|ended)\b/g, needs: /registration|enrol?lment|sign-?ups?/ },
  { state: 'closed', pattern: /(?:مغلق|منتهي|اغلق|اقفل|انتهي|انتهت)\S*/g, needs: /تسجيل/ },
  { state: 'open', pattern: /\bopen\b/g, needs: /registration|enrol?lment|sign-?ups?/ },
  { state: 'open', pattern: /\bregistration\s+(?:is\s+|remains\s+)?(?:still\s+)?available\b/g },
  { state: 'open', pattern: /\byou\s+can\s+(?:still\s+)?(?:register|enrol|enroll|sign\s+up)\b/g },
  { state: 'open', pattern: /(?:مفتوح|متاح|جاري)\S*/g, needs: /تسجيل/ },
  { state: 'open', pattern: /يمكنك\s+(?:ال)?تسجيل/g },
];

export function stateClaims(folded: string): StateClaim[] {
  const claims: StateClaim[] = [];
  for (const cue of STATE_CUES) {
    if (cue.needs && !cue.needs.test(folded)) continue;
    for (const m of folded.matchAll(cue.pattern)) {
      claims.push({ state: cue.state, negated: negatedBefore(folded, m.index ?? 0) });
    }
  }
  return claims;
}

// ───────────────────────── durations and percentages ─────────────────────────

export type QuantityUnit = 'day' | 'hour' | 'week' | 'month' | 'year' | 'percent';
export interface QuantityClaim {
  n: number;
  unit: QuantityUnit;
}

const UNIT_WORDS: Array<[string, QuantityUnit]> = [
  ['days', 'day'], ['day', 'day'], ['hours', 'hour'], ['hour', 'hour'], ['hrs', 'hour'], ['hr', 'hour'],
  ['weeks', 'week'], ['week', 'week'], ['months', 'month'], ['month', 'month'], ['years', 'year'], ['year', 'year'],
  ['ايام', 'day'], ['يوما', 'day'], ['يوم', 'day'], ['ساعات', 'hour'], ['ساعه', 'hour'], ['اسابيع', 'week'],
  ['اسبوع', 'week'], ['اشهر', 'month'], ['شهور', 'month'], ['شهرا', 'month'], ['شهر', 'month'], ['سنوات', 'year'],
  ['سنه', 'year'], ['اعوام', 'year'], ['عاما', 'year'], ['عام', 'year'],
];
const UNIT_VALUE = new Map(UNIT_WORDS);
const UNIT_ALT = UNIT_WORDS.map(([word]) => word)
  .sort((a, b) => b.length - a.length)
  .join('|');
const DUALS: Array<[string, QuantityUnit]> = [
  ['يومين', 'day'], ['ساعتين', 'hour'], ['اسبوعين', 'week'], ['شهرين', 'month'], ['سنتين', 'year'], ['عامين', 'year'],
];
const ONES_FOR_TEENS = new Map<string, number>([
  ['احد', 1], ['اثنا', 2], ['اثني', 2], ['ثلاثه', 3], ['اربعه', 4], ['خمسه', 5], ['سته', 6], ['سبعه', 7],
  ['ثمانيه', 8], ['تسعه', 9],
]);

export function quantityClaims(folded: string): QuantityClaim[] {
  const claims: QuantityClaim[] = [];
  // Arabic 11–19 first ("أربعة عشر يوماً"), so the trailing "عشر" is not read as 10.
  const consumed: Array<[number, number]> = [];
  const teens = new RegExp(
    `(?<!${AR})(${[...ONES_FOR_TEENS.keys()].join('|')})\\s+عشر\\S*\\s+(?:${AR}+\\s+)?(${UNIT_ALT})(?!${AR}|[a-z])`,
    'g',
  );
  for (const m of folded.matchAll(teens)) {
    const unit = UNIT_VALUE.get(m[2] ?? '');
    const ones = ONES_FOR_TEENS.get(m[1] ?? '');
    if (unit && ones) {
      claims.push({ n: ones + 10, unit });
      consumed.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
    }
  }
  const counted = new RegExp(
    `(?<![\\d.a-z\\u0600-\\u06ff])${NUM}\\s*-?\\s*(?:(?:business|working|calendar)\\s+)?(${UNIT_ALT})(?![a-z]|${AR})`,
    'g',
  );
  for (const m of folded.matchAll(counted)) {
    const start = m.index ?? 0;
    if (consumed.some(([a, b]) => start < b && start + m[0].length > a)) continue;
    const n = numberValue(m[1] ?? '');
    const unit = UNIT_VALUE.get(m[2] ?? '');
    if (n !== null && unit) claims.push({ n, unit });
  }
  for (const [word, unit] of DUALS)
    if (new RegExp(`(?<!${AR})${word}(?!${AR})`).test(folded)) claims.push({ n: 2, unit });
  for (const m of folded.matchAll(/(?<!\d|\d\.)(\d+(?:\.\d+)?)\s*(?:%|percent|per\s*cent|بالمئه|بالمائه|بالماءه|في\s+المئه)/g)) {
    claims.push({ n: Number(m[1]), unit: 'percent' });
  }
  return claims;
}

// ───────────────────────── links ─────────────────────────

export interface UrlClaim {
  /** Scheme://host/path with the host lower-cased, `www.` removed and a trailing slash dropped; null when it cannot be an ETRA link. */
  normalized: string | null;
}

const TLDS =
  'com|net|org|io|sa|me|ai|app|dev|info|tv|link|ly|gl|xyz|site|online|store|shop|cc|ae|eg|kw|edu|gov|biz';
const SCHEMED = /\b(?:https?:\/\/|www\.)[^\s<>"'`«»]+/gi;
const BAD_SCHEME = /\b(?:javascript|data|vbscript|file|ftp):/i;
const BARE_DOMAIN = new RegExp(
  `(?<![@\\w./:-])[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9-]+)*\\.(?:${TLDS})(?![a-z0-9-]|\\.[a-z])(?:/[^\\s<>"'«»]*)?`,
  'gi',
);

function trimUrl(raw: string): string {
  return raw.replace(/[.,;:!?)\]}"'»،؛؟]+$/u, '');
}

/** Same form for a candidate and an allowed URL, so only an exact official page compares equal. */
export function normalizeUrl(raw: string): string | null {
  const candidate = trimUrl(raw);
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(candidate) ? candidate : `https://${candidate}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const path = url.pathname.replace(/\/+$/, '');
  return `https://${host}${path}`;
}

export function urlClaims(canonical: string): UrlClaim[] {
  const claims: UrlClaim[] = [];
  let remaining = canonical;
  for (const m of canonical.matchAll(SCHEMED)) {
    claims.push({ normalized: normalizeUrl(m[0]) });
  }
  remaining = remaining.replace(SCHEMED, ' ');
  if (BAD_SCHEME.test(remaining)) claims.push({ normalized: null });
  for (const m of remaining.matchAll(BARE_DOMAIN)) claims.push({ normalized: normalizeUrl(m[0]) });
  return claims;
}

/** The text without link spans, so digits inside a URL are never read as a price, date or count. */
export function stripLinks(text: string): string {
  return text.replace(SCHEMED, ' ').replace(BARE_DOMAIN, ' ');
}
