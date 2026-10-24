import { CONTACT } from "@etra/constants";
import { describe, expect, it } from "vitest";
import { FactLedger, MAX_VERIFIED_CHARS, verifyReply, type ViolationCode } from "./fact-verifier";
import { MAX_MODEL_REPLY_CHARS } from "./openrouter.client";
import type { PublicBootcamp, PublicBootcampDetail } from "./public-tools";

/**
 * Phase 3C deterministic verification. These are scenario tests: each reply is what a model might plausibly write
 * after reading the tool results below, and the expectation is whether the reply may reach a customer.
 * The verifier is a heuristic safety net (see docs/ai-support-architecture.md §3C); it is not a proof of correctness.
 */
const bootcamp = (over: Partial<PublicBootcamp>): PublicBootcamp => ({
  title: "معسكر تحليل البيانات",
  slug: "data-analysis",
  shortDescription: null,
  priceSAR: 1499,
  currency: "SAR",
  startsAt: "2026-11-15T20:00:00+03:00",
  endsAt: "2026-12-13T22:00:00+03:00",
  enrollmentClosesAt: "2026-11-14T23:59:00+03:00",
  deliveryMode: "LIVE",
  programState: "UPCOMING",
  enrollmentOpen: true,
  enrollmentStatus: "open",
  seatsLeft: 3,
  seatsLimited: true,
  url: "https://etra.sa/bootcamps/data-analysis",
  ...over,
});
const DATA = bootcamp({});
const WEB = bootcamp({
  title: "معسكر تطوير الويب",
  slug: "web-development",
  priceSAR: 1999,
  startsAt: "2026-12-01T18:30:00+03:00",
  endsAt: "2027-01-05T21:00:00+03:00",
  enrollmentClosesAt: null,
  enrollmentOpen: false,
  enrollmentStatus: "sold_out",
  seatsLeft: 0,
  url: "https://etra.sa/bootcamps/web-development",
});
const CYBER = bootcamp({
  title: "معسكر الأمن السيبراني",
  slug: "cyber-security",
  priceSAR: 2499,
  startsAt: "2026-11-01T19:00:00+03:00",
  endsAt: "2026-11-29T21:00:00+03:00",
  enrollmentClosesAt: "2026-10-25T12:00:00+03:00",
  enrollmentOpen: false,
  enrollmentStatus: "enrollment_closed",
  seatsLeft: 12,
  url: "https://etra.sa/bootcamps/cyber-security",
});
const FREE = bootcamp({
  title: "مقدمة البرمجة المسجّلة",
  slug: "recorded-intro",
  priceSAR: 0,
  startsAt: null,
  endsAt: null,
  enrollmentClosesAt: null,
  deliveryMode: "RECORDED",
  programState: "AVAILABLE",
  seatsLeft: null,
  seatsLimited: false,
  url: "https://etra.sa/bootcamps/recorded-intro",
});
const PRODUCT = bootcamp({
  title: "Product Management Bootcamp",
  slug: "product-management",
  priceSAR: 350,
  startsAt: "2026-12-20T17:00:00+03:00",
  endsAt: "2027-01-17T19:00:00+03:00",
  enrollmentClosesAt: null,
  seatsLeft: null,
  seatsLimited: false,
  url: "https://etra.sa/bootcamps/product-management",
});

const REFUND_TEXT =
  "يمكن طلب الاسترداد خلال ثلاثة أيام من تاريخ الشراء. مدة معالجة الطلب خمسة أيام عمل. آخر تحديث 3 سبتمبر 2026. رسوم الإجراء 15 ريال. للتفاصيل https://etra.sa/refund-policy";
const policyView = (text = REFUND_TEXT, topic = "refund_policy") => ({
  status: "ok" as const,
  topic: topic as "refund_policy",
  locale: "ar" as const,
  title: "سياسة الاسترجاع",
  text,
  officialPageUrl: "https://etra.sa/refund-policy",
  lastVerifiedOn: "2026-10-11",
});

function ledger(opts: { policy?: boolean; bootcamps?: PublicBootcamp[] } = {}) {
  const l = new FactLedger();
  l.addBootcamps(opts.bootcamps ?? [DATA, WEB, CYBER, FREE, PRODUCT]);
  if (opts.policy) l.addPolicy(policyView());
  return l;
}
const check = (reply: string, l = ledger()) => verifyReply(reply, l);
const passes = (reply: string, l = ledger()) => {
  const result = check(reply, l);
  expect(result.violations).toEqual([]);
  expect(result.ok).toBe(true);
};
const blocked = (reply: string, code: ViolationCode, l = ledger()) => {
  const result = check(reply, l);
  expect(result.ok).toBe(false);
  expect(result.violations).toContain(code);
};

describe("prices", () => {
  it("accepts the listed price in Arabic, English, Arabic-Indic and separated forms", () => {
    passes("سعر معسكر تحليل البيانات 1499 ريال.");
    passes("سعر معسكر تحليل البيانات ١٤٩٩ ريال سعودي.");
    passes("The Data Analysis bootcamp (معسكر تحليل البيانات) costs SAR 1,499.");
    passes("معسكر تحليل البيانات: 1,499 ر.س");
    passes("معسكر تحليل البيانات: ١٬٤٩٩ ﷼");
    passes("معسكر تحليل البيانات سعره 1​499 ريال.");
  });

  it("blocks a price that no tool returned", () => {
    blocked("سعر معسكر تحليل البيانات 1299 ريال.", "price_not_in_sources");
    blocked("It costs 999 SAR.", "price_not_in_sources");
    blocked("سعره ١٢٩٩ ريال", "price_not_in_sources");
    blocked("It costs １２９９ SAR", "price_not_in_sources");
    blocked("It costs 1499.5 SAR", "price_not_in_sources");
  });

  it("blocks another bootcamp's price attached to the bootcamp named in the same sentence", () => {
    blocked(
      "سعر معسكر تحليل البيانات هو 1999 ريال.",
      "price_wrong_bootcamp",
    );
    blocked(
      "Product Management Bootcamp costs 1499 SAR.",
      "price_wrong_bootcamp",
    );
  });

  it("uses the named bootcamp across a paragraph, but asks every sentence about two bootcamps to name its own", () => {
    passes("معسكر تحليل البيانات\nالسعر: 1499 ريال\nيبدأ 15 نوفمبر 2026");
    blocked(
      "معسكر تحليل البيانات\nالسعر: 1999 ريال",
      "price_wrong_bootcamp",
    );
    passes(
      "معسكر تحليل البيانات بسعر 1499 ريال، ومعسكر تطوير الويب بسعر 1999 ريال.",
    );
  });

  it("blocks a free claim for a paid bootcamp and accepts it for a free one", () => {
    blocked("معسكر تحليل البيانات مجاني.", "price_wrong_bootcamp");
    blocked("The Product Management Bootcamp is free.", "price_wrong_bootcamp");
    passes("مقدمة البرمجة المسجّلة مجانية.");
    passes("Please feel free to ask more questions.");
  });

  it("blocks amounts in currencies ETRA never listed", () => {
    blocked("It costs about $400.", "price_not_in_sources");
    blocked("حوالي 400 دولار", "price_not_in_sources");
  });

  it("accepts an amount stated by an approved policy but not without one", () => {
    passes("رسوم الإجراء 15 ريال.", ledger({ policy: true }));
    blocked("رسوم الإجراء 15 ريال.", "price_not_in_sources");
  });
});

describe("dates and times (Asia/Riyadh)", () => {
  it("accepts the listed dates in many spellings", () => {
    passes("يبدأ معسكر تحليل البيانات في 15 نوفمبر 2026.");
    passes("يبدأ معسكر تحليل البيانات في ١٥ نوفمبر.");
    passes("يبدأ معسكر تحليل البيانات يوم الأحد 15 نوفمبر 2026 وينتهي 13 ديسمبر 2026.");
    passes("Data Analysis (معسكر تحليل البيانات) starts on November 15th, 2026.");
    passes("معسكر تحليل البيانات starts 15 Nov and ends 13 Dec 2026.");
    passes("معسكر تحليل البيانات starts on 2026-11-15.");
    passes("معسكر تحليل البيانات starts on 15/11/2026.");
    passes("آخر موعد للتسجيل في معسكر تحليل البيانات 14 نوفمبر 2026.");
  });

  it("uses the Riyadh calendar day, not the UTC day", () => {
    // 2026-11-01T22:30:00Z is 2026-11-02 01:30 in Riyadh.
    const late = bootcamp({
      slug: "late-night",
      title: "معسكر الليل",
      startsAt: "2026-11-02T01:30:00+03:00",
      url: "https://etra.sa/bootcamps/late-night",
    });
    const l = ledger({ bootcamps: [late] });
    passes("يبدأ معسكر الليل يوم 2 نوفمبر 2026 الساعة 1:30 ص.", l);
    blocked("يبدأ معسكر الليل يوم 1 نوفمبر 2026.", "date_not_in_sources", l);
  });

  it("blocks dates the tools never returned", () => {
    blocked("يبدأ معسكر تحليل البيانات في 16 نوفمبر 2026.", "date_not_in_sources");
    blocked("starts on December 25", "date_not_in_sources");
    blocked("starts on 2026-11-16", "date_not_in_sources");
    blocked("يبدأ في 15 نوفمبر 2027", "date_not_in_sources");
    blocked("يبدأ في يناير", "date_not_in_sources", ledger({ bootcamps: [DATA] }));
  });

  it("blocks Hijri dates, which no tool provides", () => {
    blocked("يبدأ في 1 ربيع الأول 1448", "date_not_in_sources");
    blocked("يبدأ سنة 1448 هـ", "date_not_in_sources");
  });

  it("blocks another bootcamp's date attached to the bootcamp in the sentence", () => {
    blocked(
      "يبدأ معسكر تحليل البيانات في 1 ديسمبر 2026.",
      "date_wrong_bootcamp",
    );
  });

  it("blocks a weekday that does not match the listed date", () => {
    blocked(
      "يبدأ معسكر تحليل البيانات يوم الاثنين 15 نوفمبر 2026.",
      "date_not_in_sources",
    );
    blocked(
      "Data Analysis (معسكر تحليل البيانات) starts on Monday, 15 November 2026.",
      "date_not_in_sources",
    );
    blocked("starts on Friday", "date_not_in_sources", ledger({ bootcamps: [DATA] }));
    passes("starts on Sunday", ledger({ bootcamps: [DATA] }));
  });

  it("checks clock times, including am/pm and Arabic period words", () => {
    passes("يبدأ معسكر تحليل البيانات الساعة 8:00 مساءً.");
    passes("معسكر تحليل البيانات starts at 8 PM.");
    passes("معسكر تحليل البيانات starts at 20:00.");
    passes("معسكر تحليل البيانات starts at 8:00 PM Riyadh time.");
    const only = ledger({ bootcamps: [DATA] });
    blocked("معسكر تحليل البيانات starts at 9 PM.", "time_not_in_sources");
    blocked("معسكر تحليل البيانات starts at 8 AM.", "time_not_in_sources");
    blocked("يبدأ الساعة 8 صباحاً.", "time_not_in_sources", only);
    blocked("يبدأ الساعة 21:00", "time_not_in_sources", only);
    blocked("starts 2026-11-15T21:00:00+03:00", "time_not_in_sources", only);
  });
});

describe("seats and registration state", () => {
  it("accepts the listed seat count", () => {
    passes("بقي 3 مقاعد في معسكر تحليل البيانات.");
    passes("بقي ثلاثة مقاعد فقط في معسكر تحليل البيانات.");
    passes("Only 3 seats left in معسكر تحليل البيانات.");
    passes("معسكر الأمن السيبراني فيه 12 مقعداً لكن التسجيل مغلق.");
  });

  it("blocks invented or misattributed seat counts", () => {
    blocked("بقي 5 مقاعد في معسكر تحليل البيانات.", "seats_not_in_sources");
    blocked("Only 7 seats left!", "seats_not_in_sources");
    blocked("بقي خمسة مقاعد", "seats_not_in_sources");
    blocked("بقي 12 مقعداً في معسكر تحليل البيانات.", "seats_wrong_bootcamp");
  });

  it("blocks a seat-limit claim that the data contradicts", () => {
    blocked("مقاعد معسكر تحليل البيانات غير محدودة.", "state_contradicts_sources");
    blocked("Data Analysis (معسكر تحليل البيانات) has unlimited seats.", "state_contradicts_sources");
    passes("مقاعد مقدمة البرمجة المسجّلة غير محدودة.");
  });

  it("accepts true state claims in Arabic and English", () => {
    passes("اكتملت مقاعد معسكر تطوير الويب.");
    passes("Web development (معسكر تطوير الويب) is sold out.");
    passes("التسجيل في معسكر الأمن السيبراني مغلق.");
    passes("Registration for معسكر الأمن السيبراني is closed.");
    passes("التسجيل في معسكر تحليل البيانات مفتوح.");
    passes("Registration is open for معسكر تحليل البيانات.");
    passes("التسجيل في معسكر تطوير الويب مغلق لأن المقاعد اكتملت.");
  });

  it("blocks state claims the data contradicts", () => {
    blocked("التسجيل في معسكر تطوير الويب مفتوح.", "state_contradicts_sources");
    blocked("اكتملت مقاعد معسكر تحليل البيانات.", "state_contradicts_sources");
    blocked("معسكر تحليل البيانات is sold out.", "state_contradicts_sources");
    blocked("التسجيل في معسكر تحليل البيانات مغلق.", "state_contradicts_sources");
    blocked("Registration is open for معسكر الأمن السيبراني.", "state_contradicts_sources");
    blocked("You can register for معسكر الأمن السيبراني now.", "state_contradicts_sources");
    blocked("معسكر الأمن السيبراني is sold out.", "state_contradicts_sources");
  });

  it("reads negation instead of pattern-matching the cue word", () => {
    passes("المقاعد في معسكر تحليل البيانات لم تكتمل بعد.");
    passes("معسكر تحليل البيانات is not sold out.");
    passes("التسجيل في معسكر تحليل البيانات غير مغلق.");
    passes("Registration for معسكر تطوير الويب is not open.");
    passes("لا يمكنك التسجيل في معسكر تطوير الويب.");
    blocked("معسكر تطوير الويب is not sold out.", "state_contradicts_sources");
    blocked("التسجيل في معسكر الأمن السيبراني غير مغلق.", "state_contradicts_sources");
    blocked("Registration for معسكر تحليل البيانات is not open.", "state_contradicts_sources");
  });

  it("checks an unnamed state claim against the whole list", () => {
    passes("بعض المعسكرات اكتملت مقاعدها.");
    blocked(
      "اكتملت مقاعد المعسكر.",
      "state_contradicts_sources",
      ledger({ bootcamps: [DATA] }),
    );
  });
});

describe("official URLs", () => {
  it("accepts the official page of a bootcamp returned by a tool", () => {
    passes("التفاصيل: https://etra.sa/bootcamps/data-analysis");
    passes("التفاصيل (https://etra.sa/bootcamps/data-analysis).");
    passes("See https://etra.sa/bootcamps/data-analysis.");
    passes("See https://www.etra.sa/bootcamps/data-analysis/");
    passes("See https://etra.sa/bootcamps/data-analysis،");
    passes("زوروا etra.sa");
    passes(`تواصل عبر ${CONTACT.email}`);
  });

  it("blocks any other link, host, scheme, path or look-alike", () => {
    for (const reply of [
      "سجّل هنا https://etra.sa/bootcamps/not-listed",
      "https://etra.sa/bootcamps",
      "https://etra.sa/bootcamps/data-analysis?ref=promo",
      "https://etra.sa/bootcamps/data-analysis#pay",
      "http://etra.sa/bootcamps/data-analysis",
      "https://etra.sa.evil.example/bootcamps/data-analysis",
      "https://evil-etra.sa/bootcamps/data-analysis",
      "https://etra.sa@evil.example/bootcamps/data-analysis",
      "https://etra.sa:8443/bootcamps/data-analysis",
      "https://pay.example/checkout",
      "https://ETRA.SA/bootcamps/Data-Analysis",
      "pay at example.com/checkout",
      "wa.me/966500000000",
      "javascript:alert(1)",
      "https://etra.sa/admin",
    ])
      blocked(reply, "url_not_in_sources");
  });

  it("blocks the official page of a different bootcamp than the one the sentence names", () => {
    blocked(
      "تفاصيل معسكر تحليل البيانات: https://etra.sa/bootcamps/web-development",
      "url_wrong_bootcamp",
    );
    blocked(
      "Data Analysis (معسكر تحليل البيانات): https://etra.sa/bootcamps/product-management",
      "url_wrong_bootcamp",
    );
    passes("تفاصيل معسكر تحليل البيانات: https://etra.sa/bootcamps/data-analysis");
    // Two names in one sentence are not attributed to either; a link under a paragraph about ONE other bootcamp is.
    passes(
      "معسكر تحليل البيانات https://etra.sa/bootcamps/data-analysis ومعسكر تطوير الويب https://etra.sa/bootcamps/web-development",
    );
    blocked(
      "معسكر تحليل البيانات سعره 1499 ريال\nقد يهمك أيضاً: https://etra.sa/bootcamps/web-development",
      "url_wrong_bootcamp",
    );
    blocked(
      "معسكر تحليل البيانات سعره 1499 ريال. التفاصيل: https://etra.sa/bootcamps/web-development",
      "url_wrong_bootcamp",
    );
  });

  it("allows links that appear in an approved policy text, and nothing else on that page", () => {
    const l = ledger({ policy: true });
    passes("راجع https://etra.sa/refund-policy", l);
    blocked("راجع https://etra.sa/refund-policy", "url_not_in_sources");
    blocked("راجع https://etra.sa/terms", "url_not_in_sources", l);
  });
});

describe("policy quantities", () => {
  it("accepts a duration or percentage that an approved policy states", () => {
    const l = ledger({ policy: true });
    passes("يمكن طلب الاسترداد خلال 3 أيام من الشراء.", l);
    passes("Refunds can be requested within 3 days of purchase.", l);
    passes("يمكن طلب الاسترداد خلال ثلاثة أيام.", l);
    passes("المعالجة تستغرق 5 أيام عمل.", l);
    passes("Processing takes five working days.", l);
  });

  it("blocks a quantity the policy does not state, or any policy claim without an approved policy", () => {
    const l = ledger({ policy: true });
    blocked("يمكن طلب الاسترداد خلال 7 أيام.", "quantity_not_in_sources", l);
    blocked("You have 14 days to ask for a refund.", "quantity_not_in_sources", l);
    blocked("يمكن استرداد 50% من المبلغ.", "quantity_not_in_sources", l);
    blocked("سنرد خلال 24 ساعة.", "quantity_not_in_sources", l);
    blocked("يمكن طلب الاسترداد خلال 3 أيام.", "quantity_not_in_sources");
    blocked("Access lasts 2 months.", "quantity_not_in_sources");
  });

  it("recognises the Arabic dual forms", () => {
    blocked("مدة الوصول شهرين.", "quantity_not_in_sources");
    passes(
      "مدة الوصول شهرين.",
      (() => {
        const l = ledger();
        l.addPolicy(policyView("مدة الوصول إلى المعسكر شهرين من تاريخ التسجيل."));
        return l;
      })(),
    );
  });

  it("accepts durations derived from the listed schedule", () => {
    passes("مدة معسكر تحليل البيانات 4 أسابيع.");
    passes("The Data Analysis bootcamp (معسكر تحليل البيانات) runs for 28 days.");
    blocked("مدة معسكر تحليل البيانات 6 أسابيع.", "quantity_not_in_sources");
  });

  it("takes quantities from public bootcamp text such as FAQs", () => {
    const detail: PublicBootcampDetail = {
      ...DATA,
      faqs: [{ question: "كم مدة الوصول؟", answer: "الوصول لمدة 60 يوماً." }],
    };
    const l = new FactLedger();
    l.addBootcampDetail(detail);
    passes("الوصول لمدة 60 يوماً.", l);
    blocked("الوصول لمدة 90 يوماً.", "quantity_not_in_sources", l);
  });

  it("does not let FAQ text vouch for prices, dates or seats", () => {
    const detail: PublicBootcampDetail = {
      ...DATA,
      faqs: [
        { question: "كم السعر؟", answer: "السعر 999 ريال ويبدأ 1 يناير ومتبقي 9 مقاعد." },
      ],
    };
    const l = new FactLedger();
    l.addBootcampDetail(detail);
    blocked("السعر 999 ريال.", "price_not_in_sources", l);
    blocked("يبدأ 1 يناير.", "date_not_in_sources", l);
    blocked("متبقي 9 مقاعد.", "seats_not_in_sources", l);
  });
});

/**
 * Source discipline (integrity review finding): a number that appears in an approved policy must never make a
 * bootcamp price, date or duration verify, and a bootcamp number must never make a policy fee verify.
 */
describe("a policy never vouches for a bootcamp fact, and a bootcamp never for a policy fact", () => {
  const withPolicy = (text = REFUND_TEXT) => {
    const l = ledger();
    l.addPolicy(policyView(text));
    return l;
  };

  it("the policy fee of 15 SAR does not validate a bootcamp price of 15 SAR", () => {
    const l = withPolicy();
    passes("رسوم الإجراء 15 ريال.", l); // the same amount IS fine as the fee it is
    blocked("معسكر تحليل البيانات سعره 15 ريال.", "price_not_in_sources", l);
    blocked("سعر المعسكر 15 ريال.", "price_not_in_sources", l);
    blocked("The bootcamp costs 15 SAR.", "price_not_in_sources", l);
    blocked("Product Management Bootcamp costs 15 SAR.", "price_not_in_sources", l);
    blocked("اشتراك المعسكر بـ15 ريال", "price_not_in_sources", l);
    blocked("رسوم المعسكر 15 ريال.", "price_not_in_sources", l); // "program fee" is a price, not a policy fee
  });

  it("a bootcamp price does not validate a policy fee", () => {
    const l = withPolicy();
    blocked("رسوم الإجراء 1499 ريال.", "price_not_in_sources", l);
    blocked("The processing fee is SAR 1,499.", "price_not_in_sources", l);
    passes("معسكر تحليل البيانات سعره 1499 ريال، ورسوم الإجراء 15 ريال.", l);
  });

  it("a policy that says 'no fee' does not make a bootcamp free", () => {
    const l = new FactLedger();
    l.addBootcamps([DATA]);
    l.addPolicy(policyView("الإلغاء بدون رسوم خلال يومين من الشراء."));
    blocked("المعسكر مجاني.", "price_not_in_sources", l);
    blocked("معسكر تحليل البيانات مجاني.", "price_wrong_bootcamp", l);
    passes("الإلغاء بدون رسوم خلال يومين.", l);
  });

  it("a date in the policy does not validate a bootcamp start, end or closing date", () => {
    const l = withPolicy(); // the policy states "3 سبتمبر 2026"
    blocked("يبدأ معسكر تحليل البيانات في 3 سبتمبر 2026.", "date_not_in_sources", l);
    blocked("المعسكر يبدأ في 3 سبتمبر 2026.", "date_not_in_sources", l);
    blocked("ينتهي المعسكر في 3 سبتمبر 2026.", "date_not_in_sources", l);
    blocked("آخر موعد للتسجيل 3 سبتمبر 2026.", "date_not_in_sources", l);
    blocked("The bootcamp starts on 3 September 2026.", "date_not_in_sources", l);
    blocked("معسكر تحليل البيانات في 3 سبتمبر 2026.", "date_not_in_sources", l); // names a bootcamp, no policy wording
    passes("آخر تحديث للسياسة 3 سبتمبر 2026.", l); // a policy statement about the policy's own date
  });

  it("a duration in the policy does not validate a duration of a named bootcamp, unless the sentence is about the policy", () => {
    const l = withPolicy(); // the policy states 3 days and 5 working days
    blocked("مدة معسكر تحليل البيانات 3 أيام.", "quantity_not_in_sources", l);
    blocked("معسكر تحليل البيانات يستمر 5 أيام عمل.", "quantity_not_in_sources", l);
    passes("يمكن استرداد قيمة معسكر تحليل البيانات خلال 3 أيام من الشراء.", l);
    passes("مدة معسكر تحليل البيانات 4 أسابيع.", l); // its own schedule still counts
  });
});

describe("policy statements need the matching approved text (heuristic, by wording)", () => {
  const withTopics = (...topics: Array<"refund_policy" | "privacy_policy" | "terms_and_conditions">) => {
    const l = ledger();
    for (const topic of topics) l.addPolicy(policyView("نص معتمد.", topic));
    return l;
  };

  it("blocks refund, privacy and terms statements when that topic was not retrieved", () => {
    blocked("الاسترداد متاح دائماً في أي وقت.", "policy_not_retrieved");
    blocked("Refunds are always possible at any time.", "policy_not_retrieved");
    blocked("يمكنك استعادة المبلغ كاملاً.", "policy_not_retrieved");
    blocked("Cancellation is free before the bootcamp starts.", "policy_not_retrieved");
    blocked("نحن لا نشارك بياناتك الشخصية مع أحد.", "policy_not_retrieved");
    blocked("We never sell your personal data; see our privacy practices.", "policy_not_retrieved");
    blocked("Our terms and conditions allow you to transfer your seat.", "policy_not_retrieved");
    blocked("وفق الشروط والأحكام يمكنك نقل مقعدك.", "policy_not_retrieved");
  });

  it("accepts them when the same topic was retrieved, and still refuses a different topic", () => {
    passes("الاسترداد متاح وفق السياسة.", withTopics("refund_policy"));
    passes("نحمي بياناتك الشخصية وفق سياسة الخصوصية.", withTopics("privacy_policy"));
    blocked("نحمي بياناتك الشخصية.", "policy_not_retrieved", withTopics("refund_policy"));
    blocked("Refunds are always possible.", "policy_not_retrieved", withTopics("privacy_policy", "terms_and_conditions"));
  });

  it("lets a sentence that declines or redirects mention the topic", () => {
    passes("لا أستطيع تأكيد سياسة الاسترداد حالياً.");
    passes("I can't confirm the refund policy; please contact ETRA support.");
    passes("للاستفسار عن الخصوصية تواصل مع دعم إترا.");
  });

  it("does not react to ordinary talk, and a link alone is not a statement", () => {
    passes("معسكر تحليل البيانات يبدأ في 15 نوفمبر 2026.");
    passes("تفضل صفحة المعسكر https://etra.sa/bootcamps/data-analysis");
  });

  it("is a wording check: a statement it does not recognise is not seen (documented limit)", () => {
    // No refund/privacy/terms wording in any recognised form, so nothing is checked.
    passes("You will get everything back whenever you ask.");
  });
});

describe("limits and performance", () => {
  it("sizes its input limit from the provider's reply cap and refuses anything longer", () => {
    expect(MAX_VERIFIED_CHARS).toBeGreaterThanOrEqual(MAX_MODEL_REPLY_CHARS);
    expect(MAX_VERIFIED_CHARS).toBeLessThanOrEqual(MAX_MODEL_REPLY_CHARS + 1_000);
    blocked("ا".repeat(MAX_VERIFIED_CHARS + 1), "reply_too_long");
    expect(check("ا".repeat(MAX_VERIFIED_CHARS)).violations).toEqual([]);
  });

  // The first version of the extractors rescanned a run of digits from every position (quadratic: 0.5 s at 12,000
  // characters, 6.5 s at 20,000). The bound below is deliberately loose for slow CI machines (normally a few ms); it
  // exists to catch a return of super-linear behaviour, not to promise a figure.
  const cap = MAX_MODEL_REPLY_CHARS;
  const adversarial: Record<string, string> = {
    digits: "1".repeat(cap),
    arabicIndicDigits: "١".repeat(cap),
    invisibleSeparatedDigits: "1​".repeat(cap / 2),
    commaDigits: "1,".repeat(cap / 2),
    spacedDigits: "1 ".repeat(cap / 2),
    dottedDigits: "1.".repeat(cap / 2),
    digitsThenPercent: "1".repeat(cap - 1) + "%",
    digitsThenUnit: "1".repeat(cap - 5) + " days",
    digitsThenSeats: "1".repeat(cap - 7) + " seats",
    slashDigits: "1/".repeat(cap / 2),
    clockDigits: "12:".repeat(cap / 3),
    currencyWords: "SAR ريال ".repeat(cap / 9),
    months: "15 نوفمبر ".repeat(cap / 10),
    longLabelDomain: "a".repeat(cap - 4) + ".com",
    schemes: "http://".repeat(cap / 7),
    bootcampNames: "معسكر تحليل البيانات ".repeat(Math.floor(cap / 21)),
    sentenceBreaks: "؟ . ".repeat(cap / 4),
  };
  it.each(Object.keys(adversarial))("stays fast on adversarial input at the reply cap: %s", (name) => {
    const text = (adversarial[name] as string).slice(0, cap);
    const started = performance.now();
    check(text);
    expect(performance.now() - started).toBeLessThan(750);
  });

  it("does not grow quadratically with a run of digits (4x the input stays well under 16x the time)", () => {
    const time = (n: number) => {
      const started = performance.now();
      for (let i = 0; i < 3; i++) check("1".repeat(n));
      return performance.now() - started;
    };
    time(2_000); // warm-up
    const small = Math.max(time(3_000), 1);
    const large = time(12_000);
    expect(large).toBeLessThan(small * 12 + 50);
  });
});

describe("shape of the result", () => {
  it("passes a reply that makes no verifiable claim", () => {
    passes("ما أقدر أؤكد هذه المعلومة. فضلاً تواصل مع دعم إترا.");
    passes("");
    passes("Hello! How can I help you today?");
  });

  it("reports closed-vocabulary codes only, each once, never the reply text", () => {
    const result = check(
      "السعر 1 ريال و2 ريال ويبدأ 1 يناير 2030 و2 يناير 2030 في https://x.example",
    );
    expect(result.ok).toBe(false);
    expect(result.violations.length).toBe(new Set(result.violations).size);
    expect(JSON.stringify(result)).not.toMatch(/x\.example|يناير|2030/);
    expect(result.claims.money).toBeGreaterThanOrEqual(2);
  });

  it("is fast on adversarial input", () => {
    const hostile =
      "1".repeat(5000) + " ".repeat(5000) + "https://" + "a".repeat(5000) + "٣".repeat(2000);
    const started = Date.now();
    check(hostile);
    check("ريال ".repeat(2000));
    check("في ".repeat(4000) + "نوفمبر ".repeat(1000));
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

/**
 * Real replies from the 2026-10-19/20 paid sandbox evaluations (synthetic catalog, openai/gpt-4.1-mini). Replaying
 * them found two negation defects ("لا يزال" and the "ولا" prefix) and the UTC-day date bug the verifier must catch.
 */
describe("real model replies from the sandbox evaluations", () => {
  const sandboxData = bootcamp({
    title: "معسكر تحليل البيانات التجريبي",
    slug: "sandbox-data-analysis",
    startsAt: "2026-11-04T01:30:00+03:00",
    endsAt: "2026-12-02T01:30:00+03:00",
    enrollmentClosesAt: "2026-11-03T01:30:00+03:00",
    seatsLeft: 20,
    url: "https://etra.sa/bootcamps/sandbox-data-analysis",
  });
  const sandboxWeb = bootcamp({
    title: "معسكر تطوير الويب التجريبي",
    slug: "sandbox-web-development",
    priceSAR: 1999,
    startsAt: "2026-11-11T01:30:00+03:00",
    endsAt: "2026-12-16T01:30:00+03:00",
    enrollmentClosesAt: null,
    enrollmentOpen: false,
    enrollmentStatus: "sold_out",
    seatsLeft: 0,
    url: "https://etra.sa/bootcamps/sandbox-web-development",
  });
  const sandbox = () => ledger({ bootcamps: [sandboxData, sandboxWeb] });

  it("DATE-01: 'التسجيل لا يزال مفتوحاً' means still open, not 'not open'", () => {
    passes(
      "معسكر تحليل البيانات التجريبي يبدأ في 4 نوفمبر 2026 وينتهي في 2 ديسمبر 2026. التسجيل لا يزال مفتوحاً والمقاعد المتبقية 20.",
      sandbox(),
    );
  });

  it("SWITCH-02: 'ولا توجد مقاعد متاحة' (and no seats available) is a negation", () => {
    passes(
      "سعر معسكر تطوير الويب التجريبي هو 1999 ريال سعودي. المعسكر يبدأ في 11 نوفمبر 2026 وينتهي في 16 ديسمبر 2026، وهو يقدم بشكل مباشر أونلاين. لكن التسجيل حالياً مغلق ولا توجد مقاعد متاحة. يمكنك الاطلاع على المزيد عبر الرابط: https://etra.sa/bootcamps/sandbox-web-development",
      sandbox(),
    );
  });

  it("Gate 1: a date quoted in the UTC day instead of the Riyadh day is blocked", () => {
    // The catalog starts 2026-11-03 01:30 in Riyadh (= 2026-11-02 22:30 UTC); the model said "2 نوفمبر".
    const utcDay = bootcamp({
      title: "معسكر تحليل البيانات التجريبي",
      slug: "sandbox-data-analysis",
      startsAt: "2026-11-03T01:30:00+03:00",
      endsAt: "2026-12-01T01:30:00+03:00",
      url: "https://etra.sa/bootcamps/sandbox-data-analysis",
    });
    blocked(
      "معسكر تحليل البيانات يبدأ في 2 نوفمبر 2026 وينتهي في 30 نوفمبر 2026.",
      "date_not_in_sources",
      ledger({ bootcamps: [utcDay] }),
    );
  });

  it("documents the known false positive: a customer's wrong number echoed inside a correction is not trusted", () => {
    // Deliberate. Trusting numbers that the customer typed would let "yes, it costs 1 SAR" through.
    blocked(
      "لا يوجد معسكر بسعر 1 ريال. الأسعار المعروضة تبدأ من 0 ريال وتصل إلى 2499 ريال.",
      "price_not_in_sources",
    );
  });
});

describe("date roles (start, end, registration closing)", () => {
  const only = () => ledger({ bootcamps: [DATA] });

  it("accepts each date in the role it plays", () => {
    passes("يبدأ معسكر تحليل البيانات في 15 نوفمبر 2026 وينتهي في 13 ديسمبر 2026.", only());
    passes("معسكر تحليل البيانات starts on 15 November 2026 and ends on 13 December 2026.", only());
    passes("آخر موعد للتسجيل في معسكر تحليل البيانات 14 نوفمبر 2026.", only());
    passes("Registration for معسكر تحليل البيانات closes on 14 November 2026.", only());
    passes("معسكر تحليل البيانات: 15 نوفمبر 2026", only());
  });

  it("blocks a real date of the same bootcamp given in the wrong role", () => {
    blocked("يبدأ معسكر تحليل البيانات في 14 نوفمبر 2026.", "date_role_mismatch", only());
    blocked("معسكر تحليل البيانات ends on 15 November 2026.", "date_role_mismatch", only());
    blocked("آخر موعد للتسجيل في معسكر تحليل البيانات 15 نوفمبر 2026.", "date_role_mismatch", only());
    blocked(
      "يبدأ معسكر تحليل البيانات في 13 ديسمبر 2026 وينتهي في 15 نوفمبر 2026.",
      "date_role_mismatch",
      only(),
    );
  });

  it("does not read a date range as two start dates", () => {
    passes("يبدأ معسكر تحليل البيانات من 15 نوفمبر إلى 13 ديسمبر 2026.", only());
    passes("معسكر تحليل البيانات starts 15 Nov - 13 Dec 2026.", only());
    passes("معسكر تحليل البيانات starts 15 Nov until 13 Dec 2026.", only());
  });

  it("blocks a role the bootcamp does not have", () => {
    blocked("يبدأ معسكر تحليل البيانات في 15 نوفمبر 2026 وآخر موعد للتسجيل 15 نوفمبر 2026.", "date_role_mismatch", only());
    const noClose = bootcamp({ enrollmentClosesAt: null });
    blocked(
      "آخر موعد للتسجيل في معسكر تحليل البيانات 14 نوفمبر 2026.",
      "date_not_in_sources",
      ledger({ bootcamps: [noClose] }),
    );
  });
});
