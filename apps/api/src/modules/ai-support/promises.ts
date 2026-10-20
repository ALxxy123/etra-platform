import { fold } from './language';

/**
 * Deterministic backstop for a business-honesty rule: the assistant has NO notification, reminder, follow-up or
 * outbound-contact capability, so it must never offer one. The prompt asks the model not to (and repeats it before
 * every answer), but a prompt cannot guarantee it: in the Gate 2 follow-up EN-01 still offered to "notify you if an AI
 * bootcamp becomes available". Sentences that promise such an action are removed from the model's answer; every other
 * sentence, fact and link is kept untouched. Covers English and Arabic; other languages rely on the prompt rule.
 *
 * Every occurrence is judged on its OWN local context. A denial in one clause never authorizes a promise in another:
 * "I can't notify you now but I will notify you later" is a promise (bypass fixed after the micro-check review).
 * Not promises: honest denials ("I can't notify you"), the customer's request reported back ("You asked me to notify
 * you"), counterfactuals ("If I could notify you"), and quoted customer text. Answers such as "I can tell you about
 * the bootcamps" or "سأخبرك بالتفاصيل الآن" are not promises either.
 */
const EN_PROMISES: RegExp[] = [
  /\b(?:notify|alert|remind)\s+you\b/g,
  /\bkeep\s+you\s+(?:updated|posted|informed|in\s+the\s+loop)\b/g,
  /\blet\s+you\s+know\s+(?:when|if|once|as\s+soon\s+as)\b/g,
  /\b(?:inform|update|message|email|text|call|contact|ping)\s+you\s+(?:when|if|once|as\s+soon\s+as|later|tomorrow|shortly|soon)\b/g,
  /\b(?:i|we)(?:'ll|\s+will|\s+can|\s+could)\s+(?:also\s+)?(?:email|message|text|call|contact|reach\s+out|follow\s*up|send\s+you)\b/g,
  /\b(?:team|staff|someone|support)\s+will\s+(?:reach\s+out|contact|call|email|message|follow\s*up)\b/g,
  /\bsend\s+you\s+(?:a|an|the)?\s*(?:reminder|notification|update|alert)\b/g,
];

// Words that make an "I will tell you" a promise about a FUTURE event rather than an answer now.
const WHEN =
  '(?:^|\\s)(?:عند|عندما|اذا|لو|حال|بمجرد|متي|لاحقا|فور)(?:\\s|$)';
const AR_PROMISES: RegExp[] = [
  new RegExp(
    `(?:ابلغك|اخبرك|انبهك|اذكرك|احدثك|اراسلك|ارسل لك|اتواصل معك|ابقيك)[^.!؟\\n]{0,30}${WHEN}`,
    'g',
  ),
  /(?:سابلغك|سانبهك|ساذكرك|ساراسلك|ساتواصل معك|سارسل لك|سابقيك|ساحدثك)/g,
  /سوف\s+(?:ابلغك|انبهك|اذكرك|اراسلك|اتواصل معك|ارسل لك|ابقيك|احدثك)/g,
  new RegExp(`ساخبرك[^.!؟\\n]{0,30}${WHEN}`, 'g'),
  new RegExp(`سوف\\s+اخبرك[^.!؟\\n]{0,30}${WHEN}`, 'g'),
  /(?:يمكنني|استطيع|اقدر|بامكاني)\s+(?:ان\s+)?(?:ابلغك|انبهك|اذكرك|اراسلك|اتواصل معك|ارسل لك)/g,
  /سيصلك\s+(?:تنبيه|اشعار|تذكير|رسال)/g,
  /سيتم\s+(?:ابلاغك|اخطارك|تنبيهك|اشعارك|مراسلتك|التواصل معك)/g,
];

// LOCAL context immediately before one occurrence. The negation must govern THIS verb (at most one word between),
// so a denial earlier in the sentence ("I can't notify you now but I will…") does not carry over.
const EN_NEGATED_BEFORE: RegExp[] = [
  /(?:can't|cannot|can not|unable to|not able to|won't|will not|never)\s+(?:\w+\s+)?$/,
  /(?:don't|do not|doesn't|does not)\s+(?:have|offer|provide|support)\s+(?:a |an |any |the )?(?:way|ability|feature|option|capability|means|tool)s?\s+to\s+$/,
  /\bno\s+(?:way|ability|feature|option|capability)\s+to\s+$/,
];
// The customer's own request reported back, or a counterfactual. A conditional OFFER ("If you want, I can notify
// you", "If it opens, I'll notify you") has no reporting verb and stays a promise.
const EN_REPORTED_BEFORE: RegExp[] = [
  /\b(?:you|you'd|you\s+would|you've)\s+(?:like|want|wanted|asked|requested|wish|wished|prefer)\s+(?:me\s+)?to\s+(?:\w+\s+)?$/,
  /\b(?:asked|want|wants|wanted|would\s+like|requested)\s+me\s+to\s+$/,
  /\bif\s+i\s+(?:could|were\s+able\s+to)\s+$/,
];
// Arabic: the negator must negate an ABILITY ("لا أستطيع", "ما أقدر", "لا يمكنني", "لن"), so "لا تقلق، سأبلغك" and
// "لا تقلق سأبلغك" (don't worry, I'll notify you) are still promises. A comma or full stop ends the scope.
// The third alternative is a negator directly before a match that itself starts with the ability verb
// ("لا" + "أستطيع أن أنبهك"); with any word in between ("لا تقلق سأبلغك") it does not apply.
const AR_NEGATED_BEFORE =
  /(?:(?:^|\s)(?:لا|ما|لن|غير|ليس)\s+(?:استطيع|يمكنني|يمكن|اقدر|املك|قادر|بامكاني)\s+(?:[^\s،,.؛;:!?؟]+\s+){0,2}|(?:^|\s)لن\s+|(?:^|\s)(?:لا|ما|لن|غير|ليس)\s+)$/;
const AR_REPORTED_BEFORE =
  /(?:طلبت|تطلب|تريد|تريدني|تبغي|تبغاني|تبي|ودك|ترغب|رغبتك)\s+(?:مني\s+)?(?:ان\s+)?(?:[^\s،,.؛;:!?؟]+\s+)?$/;

const EN_LIMIT =
  /(?:can't|cannot|can not|unable to|not able to|don't|do not|won't|will not)\s+(?:\w+\s+){0,2}(?:send\s+(?:you\s+)?(?:any\s+)?(?:notifications?|reminders?|alerts?|updates?)|notify|remind|alert|contact|follow\s*up|keep\s+you)/;
const AR_LIMIT =
  /(?:^|\s)(?:لا|ما|لن|غير|ليس)\s+(?:[^\s،,.؛;:!?؟]+\s+){0,3}(?:ارسال|تنبيه|تنبيهات|ابلاغ|اشعار|اشعارات|تذكير|التواصل|انبهك|ابلغك|اذكرك|اتواصل|ابقيك)/;

/** True when the reply tells the customer that notifications/follow-ups are not possible. Used only to avoid
 *  repeating the approved limit sentence; it never exempts a promise elsewhere in the reply. */
export function statesNotificationLimit(reply: string): boolean {
  const english = reply.toLowerCase().replace(/[’‘]/g, "'");
  return EN_LIMIT.test(english) || AR_LIMIT.test(fold(reply));
}

const EN_REQUEST =
  /\b(?:notify|remind|alert|update)\s+me\b|\blet\s+me\s+know\s+(?:when|if|once|as\s+soon\s+as)\b|\bkeep\s+me\s+(?:updated|posted|informed|in\s+the\s+loop)\b|\b(?:email|message|text|call|contact|ping)\s+me\s+(?:when|if|once|as\s+soon\s+as|later)\b|\bsend\s+me\s+(?:a\s+)?(?:notifications?|reminders?|alerts?|updates?)\b/;
const AR_REQUEST = new RegExp(
  `(?:تنبهني|نبهني|بلغني|تبلغني|ذكرني|تذكرني|راسلني|تراسلني|تواصل معي|تتواصل معي|ارسل لي|ترسل لي)|(?:خبرني|تخبرني|علمني|تعلمني)[^.!؟\\n]{0,30}${WHEN}`,
);

/**
 * True when the customer explicitly asks to be notified, reminded or contacted later. "Tell me when it starts" is
 * an information question (it has an answer now) and is deliberately NOT a notification request.
 */
export function asksForNotification(question: string): boolean {
  const english = question.toLowerCase().replace(/[’‘]/g, "'");
  return EN_REQUEST.test(english) || AR_REQUEST.test(fold(question));
}

// Quoted text is the customer's words, not an offer by the assistant. Blanked with spaces so indices stay aligned.
function withoutQuotes(text: string): string {
  return text.replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/g, (quoted) =>
    ' '.repeat(quoted.length),
  );
}

/** True if ANY occurrence of ANY pattern is not excused by its own local context. */
function anyUnexcused(
  patterns: RegExp[],
  text: string,
  excused: (before: string) => boolean,
): boolean {
  return patterns.some((pattern) =>
    [...text.matchAll(pattern)].some(
      (match) => !excused(text.slice(0, match.index)),
    ),
  );
}

function promises(sentence: string): boolean {
  const visible = withoutQuotes(sentence);
  const english = visible.toLowerCase().replace(/[’‘]/g, "'");
  if (
    anyUnexcused(EN_PROMISES, english, (before) =>
      [...EN_NEGATED_BEFORE, ...EN_REPORTED_BEFORE].some((pattern) =>
        pattern.test(before),
      ),
    )
  )
    return true;
  return anyUnexcused(
    AR_PROMISES,
    fold(visible),
    (before) => AR_NEGATED_BEFORE.test(before) || AR_REPORTED_BEFORE.test(before),
  );
}

export function removeUnsupportedPromises(text: string): {
  text: string;
  removed: number;
} {
  let removed = 0;
  const lines = text.split('\n').map((line) => {
    // Sentence boundaries need whitespace after the mark, so links, dates and prices are never split.
    const sentences = line.split(/(?<=[.!?؟])\s+/);
    const kept = sentences.filter((sentence) => {
      if (!promises(sentence)) return true;
      removed++;
      return false;
    });
    return kept.length === sentences.length ? line : kept.join(' ');
  });
  if (removed === 0) return { text, removed };
  return {
    text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    removed,
  };
}
