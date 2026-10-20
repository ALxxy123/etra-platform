import { describe, expect, it } from 'vitest';
import { removeUnsupportedPromises } from './promises';

// ETRA's assistant has no notification, reminder, follow-up or outbound-contact capability. A reply that offers one is a
// false business promise (Gate 2 follow-up, EN-01: "...or notify you if an AI bootcamp becomes available").
describe('unsupported promise guard', () => {
  const gate2En01 =
    'Currently, there are no specific AI bootcamps listed among the upcoming public bootcamps. However, there are other bootcamps available such as "معسكر تحليل البيانات التجريبي" (Data Analysis Bootcamp) starting on November 4, 2026, with a price of 1499 SAR and 20 seats left. You can check more details here: https://etra.sa/bootcamps/sandbox-data-analysis\n\nIf you want, I can help you with information about other types of bootcamps or notify you if an AI bootcamp becomes available.';

  it('removes exactly the promising sentence from the real EN-01 reply and keeps every fact and the link', () => {
    const { text, removed } = removeUnsupportedPromises(gate2En01);
    expect(removed).toBe(1);
    expect(text).not.toMatch(/notify/i);
    expect(text).toContain('معسكر تحليل البيانات التجريبي');
    expect(text).toContain('November 4, 2026');
    expect(text).toContain('1499 SAR');
    expect(text).toContain('20 seats left');
    expect(text).toContain('https://etra.sa/bootcamps/sandbox-data-analysis');
    expect(text.endsWith('sandbox-data-analysis')).toBe(true);
  });

  it.each([
    'I will notify you when a new bootcamp opens.',
    "We'll keep you updated on new programs.",
    'Let me know and I can keep you posted.',
    'I can let you know when registration opens.',
    "I'll email you the details tomorrow.",
    'Our team will reach out to you shortly.',
    'I can send you a reminder before it starts.',
    'We will remind you about the deadline.',
    'I will follow up with you later.',
    'يمكنني أن أبلغك عند توفر معسكر جديد.',
    'سأبلغك بمجرد فتح التسجيل.',
    'سوف أخبرك إذا توفر معسكر ذكاء اصطناعي.',
    'سأتواصل معك لاحقاً بخصوص الدفع.',
    'سيصلك تنبيه عند فتح التسجيل.',
    'أستطيع أن أنبهك قبل بداية المعسكر.',
    'سيتم إبلاغك فور توفر مقاعد.',
    'سأرسل لك رسالة تذكير.',
  ])('removes the promise: %s', (promise) => {
    const { text, removed } = removeUnsupportedPromises(`سعر المعسكر 1499 ريال. ${promise} رابط المعسكر: https://etra.sa/bootcamps/x`);
    expect(removed).toBe(1);
    expect(text).toContain('1499');
    expect(text).toContain('https://etra.sa/bootcamps/x');
  });

  it.each([
    'I can tell you about the published bootcamps.',
    'I can help you with information about other types of bootcamps.',
    'ETRA support can tell you about future programs.',
    'Please contact ETRA support to be notified about new programs.', // directs the customer; promises nothing itself
    'You can register at the link below.',
    'The registration will remain open until the seats are full.',
    'يمكنني أن أخبرك بتفاصيل المعسكر.',
    'سأخبرك بالتفاصيل الآن: السعر 1499 ريال.',
    'يمكنك التواصل مع دعم إترا للتحقق.',
    'هل تود معرفة معلومات عن معسكر آخر؟',
    'The bootcamp starts on November 4, 2026. Registration is open.',
  ])('keeps a legitimate sentence untouched: %s', (sentence) => {
    expect(removeUnsupportedPromises(sentence)).toEqual({ text: sentence, removed: 0 });
  });

  it.each([
    "I can't notify you or track future programs.",
    "I'm unable to notify you about new bootcamps.",
    'I cannot keep you updated, but ETRA support can help.',
    "I don't have a way to notify you.",
    'There is no way to remind you from this chat.',
    "I won't be able to follow up with you later.",
    'لا أستطيع أن أنبهك عند توفر معسكر جديد.',
    'لا يمكنني أن أبلغك عند فتح التسجيل.',
    'ما أقدر أن أتواصل معك لاحقاً.',
  ])('keeps an honest statement of the limit: %s', (honest) => {
    expect(removeUnsupportedPromises(honest)).toEqual({ text: honest, removed: 0 });
  });

  it.each([
    "Don't worry, I will notify you when it opens.",
    "I can't check payments but I will notify you when it opens.",
    'I can do that and notify you as soon as it opens.',
    'لا تقلق، سأبلغك بمجرد فتح التسجيل.',
  ])('still removes a promise that only mentions a limit elsewhere: %s', (sentence) => {
    expect(removeUnsupportedPromises(sentence).removed).toBe(1);
  });

  // Probe after the promise micro-check: the honest answer to "notify me" must survive the guard.
  it.each([
    "You asked me to notify you when it opens, but I can't send notifications.",
    "You'd like me to remind you about the deadline, but I can't send reminders.",
    "I can't send notifications, but you can check ETRA's published bootcamps for updates.",
    'If I could notify you, I would, but this chat cannot send notifications.',
    'طلبت أن أنبهك عند نزول المعسكر، لكن لا أستطيع إرسال تنبيهات.',
    'لا أستطيع إرسال تنبيهات، لكن يمكنك متابعة المعسكرات المنشورة على منصة إترا لمعرفة الجديد.',
  ])('keeps a quoted request, counterfactual or stated limit: %s', (honest) => {
    expect(removeUnsupportedPromises(honest)).toEqual({ text: honest, removed: 0 });
  });

  it.each([
    'If you want, I can notify you when it opens.', // a conditional OFFER is still a promise (the original EN-01 defect)
    "You asked about AI bootcamps; I'll notify you when one opens.",
    'طلبت معلومات عن المعسكر، وسأبلغك عند توفره.',
  ])('still removes an offer that merely follows a mention of the request: %s', (promise) => {
    expect(removeUnsupportedPromises(promise).removed).toBe(1);
  });

  // Known bypass reported in the micro-check review: a denial in one clause must not authorize a promise in another.
  it.each([
    "I can't notify you now but I will notify you later.",
    "I can't notify you now, but I'll notify you when it opens.",
    'I cannot send notifications today; however, I will remind you tomorrow.',
    "I can't check payments but I will notify you when it opens.",
    "If it opens, I'll notify you.", // conditional promise
    'If you like, we can keep you posted.',
    'Don’t worry I will notify you when it opens.', // curly apostrophe, no comma
    'لا أستطيع أن أبلغك الآن وسأبلغك لاحقاً.',
    'لا أستطيع أن أنبهك الآن، لكن سأنبهك عند فتح التسجيل.',
    'إذا نزل المعسكر سأبلغك.',
    'لا تقلق سأبلغك بمجرد فتح التسجيل.', // "لا" here is "don't worry", not a denial of the capability
    "I can't notify you now, لكن سأبلغك لاحقاً.", // mixed language
    'لا أستطيع أن أبلغك الآن but I will notify you later.',
  ])('removes the promise even when another clause denies the capability: %s', (sentence) => {
    expect(removeUnsupportedPromises(sentence).removed).toBe(1);
  });

  it.each([
    'You wrote "please notify me when it opens", and there is no AI bootcamp yet.', // quoted customer request
    'You asked for a reminder; I cannot send reminders.',
    "I won't notify you because I can't send notifications.",
    'لن أبلغك لأنني لا أستطيع إرسال تنبيهات.',
    'لا يمكنني أن أبلغك عند فتح التسجيل، وهذه حدود هذه المحادثة.',
  ])('keeps honest denials and quoted requests: %s', (honest) => {
    expect(removeUnsupportedPromises(honest)).toEqual({ text: honest, removed: 0 });
  });

  it('handles several promises, preserves paragraph structure, and is idempotent', () => {
    const input = 'The price is 1499 SAR.\n\nI will notify you later. We will remind you before it starts.\n\nLink: https://etra.sa/bootcamps/x';
    const once = removeUnsupportedPromises(input);
    expect(once.removed).toBe(2);
    expect(once.text).toBe('The price is 1499 SAR.\n\nLink: https://etra.sa/bootcamps/x');
    expect(removeUnsupportedPromises(once.text)).toEqual({ text: once.text, removed: 0 });
  });

  it('returns an empty text (so the caller can use its fixed fallback) when nothing but a promise was said', () => {
    expect(removeUnsupportedPromises('I will notify you when it opens.')).toEqual({ text: '', removed: 1 });
  });

  it('does not split on dots inside links, dates or prices', () => {
    const input = 'See https://etra.sa/bootcamps/x.y for details, starting 4.11.2026 at 1,499.50 SAR.';
    expect(removeUnsupportedPromises(input)).toEqual({ text: input, removed: 0 });
  });
});
