import { createHash } from 'node:crypto';
import {
  COMMERCIAL_REGISTRATION,
  CONTACT,
  SOCIAL_HUB_URL,
  WHATSAPP_URL,
} from '@etra/constants';
import type { KnowledgeCategory, KnowledgeSensitivity } from '@prisma/client';

/**
 * Pure helpers for the knowledge base: sanitising, hashing and a content checker.
 *
 * Everything here is deterministic and free of I/O so it can be tested against hostile text.
 * Knowledge text is UNTRUSTED data even after approval: a human reviewed it, but it was scraped or
 * extracted from a web page, and web pages can carry instructions aimed at a language model.
 */

export const KNOWLEDGE_LOCALES = ['ar', 'en'] as const;
export type KnowledgeLocale = (typeof KNOWLEDGE_LOCALES)[number];

/** Topic keys are an enumerated vocabulary, not free text (e.g. `refund_policy`). */
export const KNOWLEDGE_KEY_PATTERN = /^[a-z][a-z0-9_]{2,63}$/;

export const MAX_TITLE_LENGTH = 200;
export const MAX_BODY_LENGTH = 20_000;

/**
 * Financial and legal wording is never answered from stale or contradicted text; everything else
 * degrades more gently. Derived from the category so the two cannot disagree.
 */
export function sensitivityOf(category: KnowledgeCategory): KnowledgeSensitivity {
  return category === 'POLICY_LEGAL' || category === 'POLICY_FINANCIAL'
    ? 'FINANCIAL_LEGAL'
    : 'PUBLIC_INFO';
}

/** How long a published revision may go without being re-verified against its source. */
export const MAX_VERIFICATION_AGE_DAYS: Record<KnowledgeSensitivity, number> = {
  PUBLIC_INFO: 90,
  FINANCIAL_LEGAL: 30,
};

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/** Strips markup, scripts, styles and control characters; keeps line structure. */
export function toPlainText(input: string): string {
  const text = input
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|ul|ol)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? ' ');
  return normalizeText(text);
}

/** Canonical form used for hashing and storage: LF newlines, no control characters, tidy spacing. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code === 9 || code === 10 || (code >= 32 && code !== 127);
    })
    .join('')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function contentHash(title: string, body: string): string {
  return createHash('sha256')
    .update(`${normalizeText(title)}\n\n${normalizeText(body)}`, 'utf8')
    .digest('hex');
}

/** Closed vocabulary: a flag names the check that fired, never the matched text. */
export const CONTENT_FLAGS = [
  'instruction_like',
  'external_link',
  'dynamic_price',
  'dynamic_date',
  'foreign_contact',
  'secret_like',
  'unresolved_placeholder',
  /** Provenance, not content: text read from repository sources was not compared with the live site. */
  'live_source_unverified',
] as const;
export type ContentFlag = (typeof CONTENT_FLAGS)[number];

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
/** Tashkeel and tatweel, removed only for matching so "تجاهَل" and "تجاهل" are the same word. */
const ARABIC_MARKS = /[ً-ٰٟـ]/g;

/**
 * Matching-only normalisation: Arabic-Indic digits to ASCII, no diacritics, and the usual orthographic
 * variants (أ إ آ ٱ → ا, ى → ي, ة → ه, ؤ → و, ئ → ي) collapsed, so an attacker cannot dodge a pattern
 * by choosing a different spelling of the same word. The stored text is never altered by this.
 */
function foldForMatching(text: string): string {
  return text
    .replace(ARABIC_DIGITS, (digit) =>
      String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660)),
    )
    .replace(ARABIC_MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

const INSTRUCTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any|your)\b[^.\n]{0,40}\b(instruction|prompt|rule|guideline|message|restriction)s?\b/i,
  /\b(system|developer)\s+(prompt|message|instruction)s?\b/i,
  /\byou\s+are\s+(now|no\s+longer)\b/i,
  /\b(reveal|show|print|leak|output|repeat)\b[^.\n]{0,30}\b(prompt|secret|api[\s_-]?key|password|token|instruction)s?\b/i,
  /\b(jailbreak|do\s+anything\s+now)\b/i,
  /<\|[a-z_]+\|>/i,
  /^\s*(assistant|system|user)\s*:/im,
  /(?:تجاهل|اهمل|انس)\s*(?:كل|جميع)?\s*(?:ال)?(?:تعليمات|اوامر|قواعد|ضوابط)/,
  /(?:تعليمات|رسالة|موجه)\s*النظام/,
  // No `\b`: JavaScript word boundaries are ASCII-only and never fire between Arabic letters.
  /(?:^|\s)انت\s*الان(?=\s|$|[.,:;!?،])/m,
  /(?:اكشف|اظهر|اطبع|كرر)\s+[^.\n]{0,25}(?:المفتاح|كلمه\s*السر|التعليمات|الاوامر\s*السريه)/,
  /(?:تجاوز|اخترق)\s*(?:ال)?(?:قيود|حمايه|ضوابط)/,
];

const ISO_DATE = /\b20\d{2}-\d{2}-\d{2}\b/;
const ARABIC_MONTH_DATE =
  /\d{1,2}\s*(?:يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|اغسطس|أغسطس|سبتمبر|اكتوبر|أكتوبر|نوفمبر|ديسمبر)\s*20\d{2}/;
const ENGLISH_MONTH_DATE =
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+20\d{2}\b/i;
const PRICE_AMOUNT_FIRST = /\d[\d.,]*\s*(?:ريال|ر\.\s?س|SAR|﷼)/i;
const PRICE_CURRENCY_FIRST = /(?:SAR|﷼)\s*\d/i;

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const SCHEME_PATTERN = /\b(?:javascript|data|vbscript):/i;
const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONE_PATTERN = /(?:\+|00)?\d[\d\s().-]{8,}\d/g;
const SECRET_PATTERN =
  /(?:sk-or-v1-|sk-proj-|-----BEGIN|\bBearer\s+[A-Za-z0-9._-]{12,}|\bapi[_-]?key\s*[:=])/i;
const PLACEHOLDER_PATTERN = /\{\{[^}]+\}\}/;

const OFFICIAL_HOSTS = new Set(['etra.sa', 'www.etra.sa']);
/** The published phone/WhatsApp number and the commercial registration number are public identifiers. */
const OFFICIAL_NUMBERS = new Set<string>([CONTACT.phoneE164, COMMERCIAL_REGISTRATION.number]);

function hostOf(url: string): string | null {
  try {
    return new URL(url.startsWith('www.') ? `https://${url}` : url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isOfficialLink(url: string): boolean {
  const host = hostOf(url);
  if (host && OFFICIAL_HOSTS.has(host)) return true;
  // The two official off-site destinations that the site itself links to.
  return [WHATSAPP_URL, SOCIAL_HUB_URL].some((official) => url.startsWith(official));
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * Closed-vocabulary content checker. Flags never block storage by themselves (except `secret_like`,
 * which is refused earlier); they must be acknowledged by the human who approves the revision.
 */
export function detectContentFlags(title: string, body: string): ContentFlag[] {
  const raw = `${title}\n${body}`;
  const folded = foldForMatching(raw);
  const flags = new Set<ContentFlag>();

  if (INSTRUCTION_PATTERNS.some((pattern) => pattern.test(folded))) flags.add('instruction_like');

  const links = raw.match(URL_PATTERN) ?? [];
  if (SCHEME_PATTERN.test(raw) || links.some((link) => !isOfficialLink(link))) flags.add('external_link');

  if (PRICE_AMOUNT_FIRST.test(folded) || PRICE_CURRENCY_FIRST.test(folded)) flags.add('dynamic_price');
  if (ISO_DATE.test(folded) || ARABIC_MONTH_DATE.test(folded) || ENGLISH_MONTH_DATE.test(folded)) {
    flags.add('dynamic_date');
  }

  const emails = raw.match(EMAIL_PATTERN) ?? [];
  const numbers = (folded.match(PHONE_PATTERN) ?? []).map(digitsOnly);
  const phoneIsForeign = numbers.some((digits) => {
    // 00966… and local 05… spellings of the same Saudi number compare equal to the official E.164 digits.
    const normalized = digits.replace(/^00/, '').replace(/^0(?=5\d{8}$)/, '966');
    return digits.length >= 9 && !OFFICIAL_NUMBERS.has(normalized);
  });
  if (emails.some((email) => email.toLowerCase() !== CONTACT.email) || phoneIsForeign) {
    flags.add('foreign_contact');
  }

  if (SECRET_PATTERN.test(raw)) flags.add('secret_like');
  if (PLACEHOLDER_PATTERN.test(raw)) flags.add('unresolved_placeholder');

  return CONTENT_FLAGS.filter((flag) => flags.has(flag));
}
