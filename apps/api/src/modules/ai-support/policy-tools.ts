import { z } from 'zod';
import type { Answerable } from '../knowledge/knowledge.service';
import { detectContentFlags } from '../knowledge/knowledge-content';
import { assertAllowedSourceUrl } from '../knowledge/knowledge-source';
import type { ResolvedLanguage } from './language';
import { riyadhTime } from './riyadh-time';

/**
 * Phase 3C: the only door between the approved knowledge base and the model.
 *
 * The topic list is a reviewed, closed allowlist: the model names a topic, never a database key, a locale or a query.
 * Adding a topic is a code change that someone reviews, with the category the knowledge entry must have.
 * Retrieval is deterministic keyed lookup through `KnowledgeService.getAnswerable` (published, verified, fresh and,
 * for financial/legal text, not contradicted); this file adds defence in depth on top of that and turns every
 * non-`ok` outcome into a non-answer that carries no text and no reason.
 */
export const POLICY_TOPICS = {
  refund_policy: 'POLICY_FINANCIAL',
  terms_and_conditions: 'POLICY_LEGAL',
  privacy_policy: 'POLICY_LEGAL',
  about_etra: 'COMPANY',
} as const;
export type PolicyTopic = keyof typeof POLICY_TOPICS;
const TOPIC_KEYS = Object.keys(POLICY_TOPICS) as [PolicyTopic, ...PolicyTopic[]];
export const policyToolSchema = z.object({ topic: z.enum(TOPIC_KEYS) }).strict();

export type PolicyLocale = 'ar' | 'en';

/**
 * The knowledge base holds Arabic and English text. A customer writing in any other language gets no policy answer
 * rather than a model translation of legal wording that nobody reviewed in that language.
 */
export function policyLocaleFor(language: ResolvedLanguage): PolicyLocale | null {
  return language.code === 'ar' || language.code === 'en' ? language.code : null;
}

/** Closed vocabulary. Never shown to the model or the customer; logged and returned to the admin tester. */
export type PolicyReason =
  | 'missing'
  | 'unverified'
  | 'stale'
  | 'contradictory'
  | 'pending_change'
  | 'locale_unavailable'
  | 'integrity'
  | 'content_rejected'
  | 'oversized';

/** Bounds model context growth. Longer text is refused, never cut: half of a refund rule can invert its meaning. */
export const MAX_POLICY_CHARS = 12_000;

/** Wording that must not reach the model even from an approved revision (the checker may have improved since). */
const REFUSED_AT_READ = new Set(['instruction_like', 'secret_like', 'unresolved_placeholder']);

export interface PolicySource {
  topic: PolicyTopic;
  locale: PolicyLocale;
  status: 'ok';
  version: number;
  sourceUrl: string | null;
  sourceKind: string;
  approvedAt: string;
  lastVerifiedAt: string;
}

export type PolicyOutcome =
  | {
      kind: 'ok';
      modelView: {
        status: 'ok';
        topic: PolicyTopic;
        locale: PolicyLocale;
        title: string;
        text: string;
        officialPageUrl: string | null;
        lastVerifiedOn: string;
      };
      source: PolicySource;
    }
  | {
      kind: 'unavailable';
      reason: PolicyReason;
      modelView: { status: 'unavailable'; topic: PolicyTopic; note: string };
      source: { topic: PolicyTopic; locale: PolicyLocale | null; status: PolicyReason };
    };

const UNAVAILABLE_NOTE =
  'No approved, verified policy text is available for this topic. You cannot confirm any policy, fee, deadline or eligibility on it. Do not guess and do not answer from memory: tell the customer you cannot confirm it and refer them to ETRA support.';

export function policyUnavailable(
  topic: PolicyTopic,
  locale: PolicyLocale | null,
  reason: PolicyReason,
): Extract<PolicyOutcome, { kind: 'unavailable' }> {
  return {
    kind: 'unavailable',
    reason,
    modelView: { status: 'unavailable', topic, note: UNAVAILABLE_NOTE },
    source: { topic, locale, status: reason },
  };
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function officialSource(url: string | null): boolean {
  if (url === null) return true;
  try {
    assertAllowedSourceUrl(url);
    return true;
  } catch {
    return false;
  }
}

export async function approvedPolicy(
  knowledge: { getAnswerable(key: string, locale: string): Promise<Answerable> },
  topic: PolicyTopic,
  locale: PolicyLocale,
): Promise<PolicyOutcome> {
  // Exactly one keyed lookup in exactly the requested locale: there is no fallback to another locale.
  const answer = await knowledge.getAnswerable(topic, locale);
  if (answer.status !== 'ok') return policyUnavailable(topic, locale, answer.status);

  const title = typeof answer.title === 'string' ? answer.title.trim() : '';
  const body = typeof answer.body === 'string' ? answer.body.trim() : '';
  if (
    answer.key !== topic ||
    answer.locale !== locale ||
    answer.category !== POLICY_TOPICS[topic] ||
    !validDate(answer.approvedAt) ||
    !validDate(answer.lastVerifiedAt) ||
    !Number.isInteger(answer.version) ||
    answer.version < 1 ||
    !title ||
    !body ||
    !officialSource(answer.sourceUrl)
  )
    return policyUnavailable(topic, locale, 'integrity');
  // The live source has moved since a person approved this wording: neither version is safe to quote.
  if (answer.pendingChange) return policyUnavailable(topic, locale, 'pending_change');
  if (body.length > MAX_POLICY_CHARS || title.length > 200)
    return policyUnavailable(topic, locale, 'oversized');
  if (detectContentFlags(title, body).some((flag) => REFUSED_AT_READ.has(flag)))
    return policyUnavailable(topic, locale, 'content_rejected');

  const verifiedAt = riyadhTime(answer.lastVerifiedAt) as string;
  return {
    kind: 'ok',
    modelView: {
      status: 'ok',
      topic,
      locale,
      title,
      text: body,
      officialPageUrl: answer.sourceUrl,
      lastVerifiedOn: verifiedAt.slice(0, 10),
    },
    source: {
      topic,
      locale,
      status: 'ok',
      version: answer.version,
      sourceUrl: answer.sourceUrl,
      sourceKind: answer.sourceKind,
      approvedAt: riyadhTime(answer.approvedAt) as string,
      lastVerifiedAt: verifiedAt,
    },
  };
}
