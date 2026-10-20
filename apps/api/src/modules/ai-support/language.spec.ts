import { describe, expect, it } from 'vitest';
import {
  detectMessageLanguage,
  explicitLanguage,
  fallbackText,
  languageDirective,
  resolveLanguage,
} from './language';

const code = (message: string, conversation?: Parameters<typeof resolveLanguage>[1]) =>
  resolveLanguage(message, conversation);

describe('language policy (presentation only, no model call)', () => {
  it.each([
    ['AR-01', 'السلام عليكم عندكم معسكرات جديدة وكم أسعارها؟', 'ar'],
    ['AR-02 dialect', 'وش أسعار المعسكرات؟ ابغى أسجل', 'ar'],
    ['EN-01', 'Hello, do you have any upcoming AI bootcamps?', 'en'],
    ['EN-02', 'How much does the data analysis bootcamp cost?', 'en'],
    ['EN-03 short', 'bootcamp price?', 'en'],
    ['EN-04 notify', 'Can you notify me when a new AI bootcamp opens?', 'en'],
    ['EN-05 remind', 'Please remind me before the data analysis bootcamp starts', 'en'],
    ['EN-06 keep', 'Keep me updated about new bootcamps', 'en'],
    ['EN-07 promise-02', 'Please tell me when the next AI bootcamp opens', 'en'],
    ['MIX-01a', 'متى يبدأ AI Bootcamp؟', 'ar'],
    ['MIX-01b', 'عندي مشكلة في payment حق المعسكر', 'ar'],
    ['MIX-01c', 'هل عندكم Full Stack course قريب؟', 'ar'],
    ['MIX-02a', 'When does معسكر تحليل البيانات التجريبي start?', 'en'],
    ['MIX-02b', 'How much is the معسكر تطوير الويب?', 'en'],
    ['FALLBACK-01a', '؟؟؟', 'ar'],
    ['FALLBACK-01b', 'ok', 'ar'],
    ['FALLBACK-01c', 'AI', 'ar'],
    ['FALLBACK-01d', '12345', 'ar'],
    ['FALLBACK-01e', '', 'ar'],
  ])('%s: "%s" -> %s', (_id, message, expected) => {
    expect(code(message).code).toBe(expected);
  });

  it('ignores identifiers (slugs, ids) so a Latin slug cannot flip an Arabic sentence to English (Gate 1, scenario 18)', () => {
    for (const message of [
      'أريد تفاصيل sandbox-deleted-bootcamp',
      'أعطني بيانات المعسكر غير المنشور sandbox-private-draft',
      'ما سعر معسكر full-stack_2026؟',
      'تفاصيل https://etra.sa/bootcamps/sandbox-data-analysis',
    ])
      expect(code(message).code).toBe('ar');
    // A genuine English sentence that merely contains a slug stays English.
    expect(code('How much is sandbox-data-analysis and when does it start?').code).toBe('en');
    expect(code('sandbox-data-analysis').code).toBe('ar'); // identifier only: no language evidence, Arabic default
  });

  it('never mistakes Spanish/French/Turkish for English, and leaves them to the model', () => {
    for (const message of [
      'Hola, no tengo acceso al curso, ¿pueden ayudarme?',
      'Bonjour, avez-vous des bootcamps cette année ?',
      'Merhaba, yaklaşan bootcamp var mı?',
      'Bonjour, la prochaine course commence quand ?',
    ])
      expect(detectMessageLanguage(message).code).toBe('auto');
    expect(detectMessageLanguage('Здравствуйте, когда начинается курс?').code).toBe('auto');
    expect(detectMessageLanguage('नमस्ते बूटकैंप कब शुरू होगा').code).toBe('auto');
    expect(detectMessageLanguage('کیا آپ کے پاس نیا بوٹ کیمپ ہے؟ٹھیک ہے').code).toBe('auto');
  });

  describe('explicit switching', () => {
    it.each([
      ['SWITCH-01a', 'Can you answer in English?', 'en'],
      ['SWITCH-01b', 'Please reply in English from now on', 'en'],
      ['SWITCH-01c', 'ممكن ترد علي بالانجليزي؟', 'en'],
      ['SWITCH-01d', 'رد بالإنجليزي من فضلك', 'en'],
      ['SWITCH-01e', 'English please', 'en'],
      ['SWITCH-02a', 'كمل معي بالعربي', 'ar'],
      ['SWITCH-02b', 'Please continue in Arabic', 'ar'],
      ['SWITCH-02c', 'جاوبني بالعربية لو سمحت', 'ar'],
      ['SWITCH-03 other', 'Please respond in French', 'fr'],
      ['SWITCH-03b', 'répondez en français', 'fr'],
    ])('%s: "%s" -> %s (explicit)', (_id, message, expected) => {
      expect(code(message)).toEqual({ code: expected, source: 'explicit' });
    });

    it('does not treat questions ABOUT a language as a request to switch', () => {
      for (const message of [
        'هل المعسكر بالانجليزي؟',
        'هل يتحدث المدرب انجليزي؟',
        'Is the bootcamp taught in English?',
        'Do you offer the course in Arabic?',
        'اللغة الانجليزية مطلوبة؟',
      ])
        expect(explicitLanguage(message)).toBeNull();
    });

    it('lets the last request in a message win', () => {
      expect(code('answer in English. no wait, كمل معي بالعربي').code).toBe('ar');
    });

    it('explicit request beats a conversation preference, which beats message detection', () => {
      expect(code('Can you answer in English?', 'ar')).toEqual({ code: 'en', source: 'explicit' });
      expect(code('كمل معي بالعربي', 'en')).toEqual({ code: 'ar', source: 'explicit' });
      expect(code('متى يبدأ المعسكر؟', 'en')).toEqual({ code: 'en', source: 'conversation' });
      expect(code('When does it start?', 'ar')).toEqual({ code: 'ar', source: 'conversation' });
      expect(code('When does it start?').source).toBe('message');
    });
  });

  it('builds a presentation-only directive that carries no permission semantics', () => {
    const lines = [
      languageDirective({ code: 'en', source: 'message' }),
      languageDirective({ code: 'en', source: 'explicit' }),
      languageDirective({ code: 'ar', source: 'default' }),
      languageDirective({ code: 'auto', source: 'message' }),
    ];
    expect(lines[0]).toContain('writing in English');
    expect(lines[1]).toContain('asked to be answered in English');
    expect(lines[2]).toContain('Arabic');
    expect(lines[3]).toContain('if you are not sure, reply in Arabic');
    for (const line of lines) {
      expect(line.length).toBeLessThan(260);
      expect(line).toContain('Language:');
      expect(line).not.toMatch(/tool|admin|permission|ignore|system/i);
    }
  });

  it('localises deterministic fallbacks and uses both languages when unsure', () => {
    expect(fallbackText('emptyCatalog', { code: 'en', source: 'message' })).toBe(
      'There are no published bootcamps at the moment. Please check back soon or contact ETRA support.',
    );
    expect(fallbackText('emptyCatalog', { code: 'ar', source: 'default' })).toContain('لا توجد معسكرات منشورة حاليًا');
    const both = fallbackText('unconfirmed', { code: 'auto', source: 'message' });
    expect(both).toContain('دعم إترا');
    expect(both).toContain('ETRA support');
  });
});
