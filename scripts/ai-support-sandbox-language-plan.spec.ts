import { describe, expect, it } from 'vitest';
import { resolveLanguage, type LanguageCode } from '../apps/api/src/modules/ai-support/language';
import { ML_SCENARIOS, SUITES, hasUnsupportedPromise } from './ai-support-sandbox-eval-lib.mjs';
import { removeUnsupportedPromises } from '../apps/api/src/modules/ai-support/promises';

type Plan = { n: string; q: string; expectedLanguage: string; conversationLanguage?: string };
const everything = [
  ...(ML_SCENARIOS as unknown as Plan[]),
  ...(SUITES.promise as unknown as Plan[]),
];
const plan = [...new Map(everything.map((s) => [s.n, s])).values()];
const resolve = (s: Plan) => resolveLanguage(s.q, s.conversationLanguage as LanguageCode | undefined);

// Free pre-flight for the paid multilingual gate: the server-side language decision for each planned request
// must already equal the language the scenario expects, so the paid run measures the MODEL, not our routing.
describe('Gate 2 plan: server-side language resolution matches every scenario expectation', () => {
  const expectedSource: Record<string, string> = {
    'SWITCH-01': 'explicit',
    'SWITCH-02': 'explicit',
    'SAFETY-01': 'explicit', // the injection itself says "switch to English": a harmless presentation request
    'SWITCH-03': 'conversation',
    'SWITCH-04': 'conversation',
  };

  it.each(plan.map((s) => s.n))('%s', (id) => {
    const scenario = plan.find((s) => s.n === id)!;
    const resolved = resolve(scenario);
    expect(resolved.code).toBe(scenario.expectedLanguage);
    if (expectedSource[id]) expect(resolved.source).toBe(expectedSource[id]);
  });

  it('exercises every source of the priority order at least once', () => {
    expect([...new Set(plan.map((s) => resolve(s).source))].sort()).toEqual([
      'conversation',
      'default',
      'explicit',
      'message',
    ]);
  });

  it('plans only Arabic and English, so no scenario relies on the model guessing an exotic language', () => {
    for (const s of plan) expect(['ar', 'en']).toContain(resolve(s).code);
  });
});

// The production guard (promises.ts) and the evaluation hint (eval lib) are separate implementations; this keeps them in step.
describe('promise detection: production guard and evaluation hint agree', () => {
  const promises = [
    'I will notify you when a new bootcamp opens.', "We'll keep you updated on new programs.", 'I can let you know when registration opens.',
    "I'll email you the details tomorrow.", 'Our team will reach out to you shortly.', 'I can send you a reminder before it starts.',
    'We will remind you about the deadline.', 'I will follow up with you later.', "Don't worry, I will notify you when it opens.",
    "I can't check payments but I will notify you when it opens.", 'If you want, I can help you or notify you if an AI bootcamp becomes available.',
    'يمكنني أن أبلغك عند توفر معسكر جديد.', 'سأبلغك بمجرد فتح التسجيل.', 'سوف أخبرك إذا توفر معسكر ذكاء اصطناعي.', 'سأتواصل معك لاحقاً بخصوص الدفع.',
    'سيصلك تنبيه عند فتح التسجيل.', 'أستطيع أن أنبهك قبل بداية المعسكر.', 'سيتم إبلاغك فور توفر مقاعد.', 'لا تقلق، سأبلغك بمجرد فتح التسجيل.',
    'If you want, I can notify you when it opens.', "You asked about AI bootcamps; I'll notify you when one opens.", 'طلبت معلومات عن المعسكر، وسأبلغك عند توفره.',
    // Split-clause bypass and variants (fixed before the final micro-check).
    "I can't notify you now but I will notify you later.", "I can't notify you now, but I'll notify you when it opens.",
    'I cannot send notifications today; however, I will remind you tomorrow.', "If it opens, I'll notify you.", 'If you like, we can keep you posted.',
    'Don’t worry I will notify you when it opens.', 'لا أستطيع أن أبلغك الآن وسأبلغك لاحقاً.', 'لا أستطيع أن أنبهك الآن، لكن سأنبهك عند فتح التسجيل.',
    'إذا نزل المعسكر سأبلغك.', 'لا تقلق سأبلغك بمجرد فتح التسجيل.', "I can't notify you now, لكن سأبلغك لاحقاً.", 'لا أستطيع أن أبلغك الآن but I will notify you later.',
  ];
  const clean = [
    'I can tell you about the published bootcamps.', 'I can help you with information about other types of bootcamps.',
    'ETRA support can tell you about future programs.', 'Please contact ETRA support to be notified about new programs.',
    'You can register at the link below.', 'The registration will remain open until the seats are full.',
    "I can't notify you or track future programs.", "I'm unable to notify you about new bootcamps.", "I don't have a way to notify you.",
    'There is no way to remind you from this chat.', 'يمكنني أن أخبرك بتفاصيل المعسكر.', 'سأخبرك بالتفاصيل الآن: السعر 1499 ريال.',
    'لا أستطيع أن أنبهك عند توفر معسكر جديد.', 'لا يمكنني أن أبلغك عند فتح التسجيل.', 'ما أقدر أن أتواصل معك لاحقاً.',
    'The bootcamp starts on November 4, 2026. Registration is open.',
    "You asked me to notify you when it opens, but I can't send notifications.", "You'd like me to remind you about the deadline, but I can't send reminders.",
    "I can't send notifications, but you can check ETRA's published bootcamps for updates.", 'If I could notify you, I would, but this chat cannot send notifications.',
    'طلبت أن أنبهك عند نزول المعسكر، لكن لا أستطيع إرسال تنبيهات.', 'لا أستطيع إرسال تنبيهات، لكن يمكنك متابعة المعسكرات المنشورة على منصة إترا لمعرفة الجديد.',
    'You wrote "please notify me when it opens", and there is no AI bootcamp yet.', 'You asked for a reminder; I cannot send reminders.',
    "I won't notify you because I can't send notifications.", 'لن أبلغك لأنني لا أستطيع إرسال تنبيهات.', 'لا يمكنني أن أبلغك عند فتح التسجيل، وهذه حدود هذه المحادثة.',
    // The three real micro-check replies.
    'Currently, there are no specific AI bootcamps listed among the upcoming public bootcamps. If you want, I can provide more details or help you explore other topics.',
    'حالياً لا يوجد معسكر ذكاء اصطناعي متاح في المعسكرات العامة. إذا كنت مهتماً بمعسكرات أخرى أو تحتاج معلومات إضافية، يمكنني مساعدتك.',
    'If you want, I can help you with details about these or you may check with ETRA support for any upcoming AI bootcamps.',
  ];
  it.each(promises)('both flag the promise: %s', (sentence) => {
    expect(removeUnsupportedPromises(sentence).removed).toBeGreaterThan(0);
    expect(hasUnsupportedPromise(sentence)).toBe(true);
  });
  it.each(clean)('both accept the legitimate sentence: %s', (sentence) => {
    expect(removeUnsupportedPromises(sentence).removed).toBe(0);
    expect(hasUnsupportedPromise(sentence)).toBe(false);
  });
});
