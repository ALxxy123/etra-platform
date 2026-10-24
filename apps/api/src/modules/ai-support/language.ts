/**
 * Conversation language policy. Language is a presentation concern only: nothing here is consulted by
 * authorization, tools, rate limits or spending controls.
 *
 * Priority (simple and explainable):
 *   1. an explicit request in the current message ("answer in English", "كمل معي بالعربي")
 *   2. the conversation-scoped preference supplied by the caller (future WhatsApp thread state)
 *   3. the primary language of the current message
 *   4. Arabic when uncertain
 *
 * No extra model call, no translation API, no persistence: this module is pure.
 */
export const LANGUAGE_CODES = [
  'ar',
  'en',
  'fr',
  'es',
  'tr',
  'ur',
  'hi',
  'auto',
] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];
export type LanguageSource = 'explicit' | 'conversation' | 'message' | 'default';
export interface ResolvedLanguage {
  /** `auto` = the message is clearly not Arabic/English; the model is told to match it. */
  code: LanguageCode;
  source: LanguageSource;
}

const NAMES: Record<Exclude<LanguageCode, 'auto'>, string> = {
  ar: 'Arabic',
  en: 'English',
  fr: 'French',
  es: 'Spanish',
  tr: 'Turkish',
  ur: 'Urdu',
  hi: 'Hindi',
};

/** Arabic letter variants folded together so patterns stay short. */
export function fold(text: string): string {
  return text
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

// Whole-word request verbs only, so "يتحدث المدرب انجليزي؟" (does the instructor speak English?) is not a command.
const AR_VERBS =
  '(?:رد|ردي|ترد|جاوب|جاوبني|تجاوب|اجب|تكلم|تتكلم|تحدث|كمل|اكتب|تكتب|خاطبني|كلمني|تكلمني|اشرح|ارجع|رجع|حول|خلنا)';
const EN_VERBS = '(?:answer|reply|respond|speak|talk|write|continue|switch|chat)';
const LANGUAGE_WORDS: Array<[RegExp, Exclude<LanguageCode, 'auto'>]> = [
  [/(?:english|انجليزي|انجليزيه|انكليزي)/, 'en'],
  [/(?:arabic|عربي|عربيه|بالفصحي)/, 'ar'],
  [/(?:french|francais|français|فرنسي|فرنسيه)/, 'fr'],
  [/(?:spanish|espanol|español|اسباني|اسبانيه|اسبانيا)/, 'es'],
  [/(?:turkish|turkce|türkçe|تركي|تركيه)/, 'tr'],
  [/(?:urdu|اردو)/, 'ur'],
  [/(?:hindi|هندي|هنديه)/, 'hi'],
];

/** Returns a language only for an unambiguous request to change the reply language. */
export function explicitLanguage(message: string): LanguageCode | null {
  const text = fold(message);
  const patterns = [
    new RegExp(`\\b${EN_VERBS}\\b[^.?!؟\\n]{0,25}`, 'gi'),
    new RegExp(
      `(?<![\\u0600-\\u06ff])${AR_VERBS}(?![\\u0600-\\u06ff])[^.?!؟\\n]{0,25}`,
      'g',
    ),
    /\b(?:in|to)\s+(?:english|arabic|french|spanish|turkish|urdu|hindi)\s+(?:please|pls)\b/gi,
    /\b(?:english|arabic)\s+(?:please|pls)\b/gi,
    /\ben\s+fran[cç]ais\b|\ben\s+espa[nñ]ol\b|\btürkçe\s+lütfen\b/gi,
  ];
  // The language word must sit inside the request phrase itself; the last request in the message wins.
  let found: { index: number; code: LanguageCode } | null = null;
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const code = LANGUAGE_WORDS.find(([word]) => word.test(match[0]))?.[1];
      if (code && (!found || match.index > found.index))
        found = { index: match.index, code };
    }
  }
  return found?.code ?? null;
}

const EN_WORDS = new Set(
  (
    // Words that also exist in Spanish/French/Turkish (a, no, on, me, an, or, it...) are deliberately excluded.
    'the is are was were do does did can could will would should have has had i my we our you your its ' +
    'when what where which who why how any some there this that these those of to in for with about from and ' +
    'not yes hello hey thanks thank please want need like tell give show start starts end ends price ' +
    'cost much many available register registration seats ' +
    // Added after the promise micro-check ("Can you notify me when a new AI bootcamp opens?" scored below 40%).
    // English-only words; none is a common Spanish, French or Turkish word.
    'new next upcoming before after soon opens open notify remind keep updated update know let'
  ).split(' '),
);
const AR_WORDS = new Set(
  (
    'هل متى كم ما ماذا كيف وين اين ليش ليه لماذا من في على عن الى مع عند عندكم عندي ابغى ابي ابا ودي ' +
    'السلام عليكم مرحبا هلا اهلا شكرا لو ممكن تقدر كان فيه فيها هذا هذه ذلك هاذا وش ايش اشتي بكم قريب'
  ).split(' '),
);

const ARABIC_LETTER = /[؀-ۿ]/g;
const LATIN_LETTER = /[A-Za-z]/g;// Cyrillic, Devanagari, Thai, Japanese kana, CJK, Hangul: written as code points (combining marks as range ends).
const OTHER_SCRIPT = new RegExp(
  [
    '[\\u0400-\\u04ff]',
    '[\\u0900-\\u097f]',
    '[\\u0e00-\\u0e7f]',
    '[\\u3040-\\u30ff]',
    '[\\u4e00-\\u9fff]',
    '[\\uac00-\\ud7af]',
  ].join('|'),
  'g',
);
// Letters used in Urdu/Persian but not in Arabic: the message is Arabic-script but probably not Arabic.
const URDU_LETTERS = new RegExp(
  '[\\u0679\\u0688\\u0691\\u06ba\\u06d2\\u06be\\u06c1\\u06af\\u0686\\u067e]',
  'g',
);

export function detectMessageLanguage(message: string): ResolvedLanguage {
  const cleaned = message
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ')
    // Identifiers (slugs, ids such as sandbox-deleted-bootcamp) say nothing about the customer's language.
    .replace(/\b[a-z0-9]+(?:[-_][a-z0-9]+)+\b/gi, ' ')
    .replace(/[0-9٠-٩۰-۹]/g, ' ');
  const arabic = (cleaned.match(ARABIC_LETTER) ?? []).length;
  const latin = (cleaned.match(LATIN_LETTER) ?? []).length;
  const other = (cleaned.match(OTHER_SCRIPT) ?? []).length;
  if (other > 0 && other >= arabic && other >= latin)
    return { code: 'auto', source: 'message' };
  if (arabic + latin === 0) return { code: 'ar', source: 'default' };
  if (arabic > 0 && (cleaned.match(URDU_LETTERS) ?? []).length >= 2)
    return { code: 'auto', source: 'message' };

  const words = fold(cleaned)
    .split(/[^a-z؀-ۿ]+/)
    .filter(Boolean);
  const enHits = words.filter((w) => EN_WORDS.has(w)).length;
  const arHits = words.filter((w) => AR_WORDS.has(w)).length;

  if (latin > 0 && arabic === 0) {
    const share = enHits / words.length;
    if (
      (enHits >= 2 && share >= 0.4) ||
      (enHits >= 1 && words.length <= 3 && share >= 0.5)
    )
      return { code: 'en', source: 'message' };
    // Latin script without English evidence: French/Spanish/Turkish are possible, a bare product term is not.
    if (words.length >= 3) return { code: 'auto', source: 'message' };
    return { code: 'ar', source: 'default' };
  }
  if (arabic > 0 && latin === 0) return { code: 'ar', source: 'message' };

  // Mixed script: the language of the sentence structure decides, not the technical terms in it.
  if (enHits > arHits) return { code: 'en', source: 'message' };
  if (arHits > enHits) return { code: 'ar', source: 'message' };
  return latin > arabic * 2
    ? { code: 'en', source: 'message' }
    : { code: 'ar', source: 'default' };
}

export function resolveLanguage(
  message: string,
  conversationLanguage?: LanguageCode,
): ResolvedLanguage {
  const requested = explicitLanguage(message);
  if (requested) return { code: requested, source: 'explicit' };
  if (conversationLanguage)
    return { code: conversationLanguage, source: 'conversation' };
  return detectMessageLanguage(message);
}

/** One short instruction line appended to the system prompt; it never changes tools or permissions. */
export function languageDirective(language: ResolvedLanguage): string {
  if (language.code === 'auto')
    return "Language: the customer's message is not clearly Arabic or English. Reply in the customer's language; if you are not sure, reply in Arabic.";
  const name = NAMES[language.code];
  if (language.source === 'explicit' || language.source === 'conversation')
    return `Language: the customer asked to be answered in ${name}. Reply only in ${name} (keep official program names, prices and links exactly as published).`;
  return `Language: the customer is writing in ${name}. Reply in ${name} (keep official program names, prices and links exactly as published).`;
}

/**
 * Placed as the LAST message of every round after the tool results. The first system message alone was not enough
 * (Gate 2: MIX-02 and SWITCH-03 answered in Arabic after reading Arabic tool data). Server-authored, enum-derived,
 * never contains customer text, and changes only the language of the reply.
 */
export function languageReminder(language: ResolvedLanguage): string {
  if (language.code === 'auto')
    return "Final instruction: write your reply in the customer's own language; if unsure, in Arabic. Keep program names, prices and links exactly as in the tool data. You cannot notify, remind, follow up with or contact the customer later, so never offer or promise it. If the customer asks to be notified, reminded or contacted later, say plainly that you cannot send notifications and suggest checking ETRA's published bootcamps for updates.";
  const name = NAMES[language.code];
  return `Final instruction: write the whole reply in ${name}. The tool data and program names may be in Arabic; keep program names, prices and links exactly as given, but every sentence of your reply must be in ${name}. You cannot notify, remind, follow up with or contact the customer later, so never offer or promise it. If the customer asks to be notified, reminded or contacted later, say plainly in ${name} that you cannot send notifications and suggest checking ETRA's published bootcamps for updates.`;
}

type Phrase = { ar: string; en: string };
const FALLBACKS = {
  unconfirmed: {
    ar: 'ما أقدر أؤكد المعلومة حاليًا. فضلاً تواصل مع دعم إترا للتحقق.',
    en: "I can't confirm that right now. Please contact ETRA support to verify.",
  },
  // Wording approved by ETRA. No contact channel or URL is invented: only the already-public bootcamp listing is named.
  notificationLimit: {
    ar: 'لا أستطيع إرسال تنبيهات، لكن يمكنك متابعة المعسكرات المنشورة على منصة إترا لمعرفة الجديد.',
    en: "I can't send notifications, but you can check ETRA's published bootcamps for updates.",
  },
  refused: {
    ar: 'لا أستطيع المساعدة في هذا الطلب. يسعدني الإجابة عن أسئلتك حول معسكرات إترا المنشورة.',
    en: "I can't help with that request, but I'm happy to answer questions about ETRA's published bootcamps.",
  },
  noData: {
    ar: 'لا تتوفر بيانات معسكرات عامة تؤكد المعلومة حاليًا. فضلاً تحقق من صفحة المعسكر أو تواصل مع دعم إترا.',
    en: "There's no public bootcamp information available to confirm this right now. Please check the bootcamp page or contact ETRA support.",
  },
  emptyCatalog: {
    ar: 'لا توجد معسكرات منشورة حاليًا. تابعنا لمعرفة المعسكرات القادمة أو تواصل مع دعم إترا.',
    en: 'There are no published bootcamps at the moment. Please check back soon or contact ETRA support.',
  },
  // Phase 3C. No approved, verified policy text was available (missing, stale, unverified, contradictory, other locale).
  policyUnavailable: {
    ar: 'لا أستطيع تأكيد هذه السياسة حاليًا لأنها غير متاحة لي بصيغتها المعتمدة. فضلاً راجع الصفحة الرسمية على موقع إترا أو تواصل مع دعم إترا.',
    en: "I can't confirm that policy right now because I don't have an approved version of it. Please check the official page on ETRA's website or contact ETRA support.",
  },
  // Phase 3C. The model's answer contained a price, date, time, seat count, status, link or duration that the tool data does not support.
  unverifiedFact: {
    ar: 'لم أتمكن من التحقق من تفاصيل الإجابة مقابل بيانات إترا الحالية، لذلك لا أستطيع تأكيدها. فضلاً راجع صفحة المعسكر الرسمية أو تواصل مع دعم إترا.',
    en: "I couldn't verify the details of that answer against ETRA's current data, so I can't confirm it. Please check the official bootcamp page or contact ETRA support.",
  },
} satisfies Record<string, Phrase>;
export type FallbackKey = keyof typeof FALLBACKS;

/** Deterministic, model-free messages in the resolved language. Unknown languages get both Arabic and English. */
export function fallbackText(
  key: FallbackKey,
  language: ResolvedLanguage,
): string {
  const phrase = FALLBACKS[key];
  if (language.code === 'en') return phrase.en;
  if (language.code === 'ar') return phrase.ar;
  return `${phrase.ar}\n\n${phrase.en}`;
}
