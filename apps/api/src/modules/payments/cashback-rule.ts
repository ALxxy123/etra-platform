import { createHash } from 'node:crypto';
import { SETTINGS_CATALOG } from '../settings/settings.catalog';
import type { CashbackPolicyCandidate } from './wallet-funding';

/**
 * قاعدة الكاش باك لمعسكرٍ ما — مصدر واحد للشراء وعرض السعر وقائمة المعسكرات.
 *
 * كانت القاعدة مكتوبة داخل `PaymentsService.resolveCashback` وحده؛ فلو حسبت
 * القائمة نسبتها بنفسها لافترقت عن الشراء عند أول قاعدة خاصة أو استثناء،
 * ووعدت البطاقة بما لا يُمنح. الآن تختار الدالة نفسها القاعدة للجميع.
 */

export const CASHBACK_RULE_KEYS = [
  'studentWallet.cashbackRateBps',
  'studentWallet.cashbackCapMinor',
  'studentWallet.cashbackDelayDays',
  'studentWallet.cashbackExcludedCourseIds',
  'studentWallet.cashbackCourseOverrides',
] as const;

export type CashbackCourseOverride = { courseId: string; rateBps: number; capMinor: string; startsAt?: string; endsAt?: string };

export type CashbackRuleValues = {
  'studentWallet.cashbackRateBps': number;
  'studentWallet.cashbackCapMinor': string;
  'studentWallet.cashbackDelayDays': number;
  'studentWallet.cashbackExcludedCourseIds': string[];
  'studentWallet.cashbackCourseOverrides': CashbackCourseOverride[];
};

/** القيم المخزّنة بعد التحقق، والافتراضي لكل قيمة تالفة أو غائبة — كما يقرؤها الشراء. */
export function readCashbackRuleValues(rows: readonly { key: string; value: unknown }[]): CashbackRuleValues {
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  return Object.fromEntries(CASHBACK_RULE_KEYS.map((key) => {
    const result = SETTINGS_CATALOG[key].schema.safeParse(stored.get(key));
    return [key, result.success ? result.data : SETTINGS_CATALOG[key].default];
  })) as CashbackRuleValues;
}

/** بصمة القيم كما تُجمَّد مع الشراء. */
export function cashbackRuleVersion(values: CashbackRuleValues): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

/** القاعدة النافذة لهذا المعسكر الآن: الاستثناء، ثم القاعدة الخاصة في نافذتها، ثم العامة. */
export function cashbackPolicyFor(values: CashbackRuleValues, courseId: string, at: Date, version = cashbackRuleVersion(values)): CashbackPolicyCandidate {
  const override = values['studentWallet.cashbackCourseOverrides'].find((row) => row.courseId === courseId
    && (!row.startsAt || Date.parse(row.startsAt) <= at.getTime())
    && (!row.endsAt || at.getTime() < Date.parse(row.endsAt)));
  const excluded = values['studentWallet.cashbackExcludedCourseIds'].includes(courseId);
  return {
    id: override ? `course:${courseId}` : 'general',
    version,
    scope: excluded ? 'EXCLUSION' : override ? 'PRODUCT' : 'GENERAL',
    active: true,
    priority: 0,
    productIds: override || excluded ? [courseId] : [],
    startsAt: null,
    endsAt: null,
    rateBps: override?.rateBps ?? values['studentWallet.cashbackRateBps'],
    capMinor: BigInt(override?.capMinor ?? values['studentWallet.cashbackCapMinor']),
  };
}
