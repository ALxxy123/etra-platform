import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CASHBACK_RULE_KEYS, cashbackPolicyFor, readCashbackRuleValues } from '../payments/cashback-rule';
import { decimalSarToMinor, snapshotCashback } from '../payments/wallet-funding';
import { StudentWalletService } from './student-wallet.service';

export type CashbackCatalogOffer = {
  rateBps: number;
  /** المكافأة على سعر القائمة — أعلى ما يُمنح؛ الكوبون وخصم الطالب ينقصانها ولا يزيدانها. */
  maxAwardMinor: string;
  capMinor: string | null;
};

export type CashbackCatalog = {
  enabled: boolean;
  delayDays: number | null;
  offers: Record<string, CashbackCatalogOffer>;
};

const OFF: CashbackCatalog = { enabled: false, delayDays: null, offers: {} };

/**
 * الكاش باك المعروض في قائمة المعسكرات.
 *
 * لا يحسب شيئاً بنفسه: الأهلية من مفاتيح المحفظة نفسها التي يقرؤها الشراء،
 * والنسبة من `cashbackPolicyFor` والمبلغ من `snapshotCashback` — الدالتان
 * اللتان يجمّد بهما الشراء مكافأته. فلا تَعِد البطاقة بما لا يُمنح:
 *
 * - المفتاحان (الكاش باك والرصيد) يجب أن يعملا معاً، كما في الشراء.
 * - أثناء الإطلاق التدريجي (قائمة حسابات اختبار) لا يرى الزائر شيئاً، ويرى
 *   المسجَّل العرض فقط إن كان في القائمة.
 * - المعسكر المستثنى أو بنسبة صفر أو بسقف صفر لا يظهر له عرض.
 */
@Injectable()
export class CashbackCatalogService {
  constructor(private readonly prisma: PrismaService, private readonly wallet: StudentWalletService) {}

  async catalog(userId: string | null, at = new Date()): Promise<CashbackCatalog> {
    const flags = userId ? await this.wallet.capabilities(userId) : await this.wallet.anonymousCapabilities();
    if (!flags.cashbackEnabled || !flags.creditsEnabled) return OFF;
    const [rows, courses] = await Promise.all([
      this.prisma.setting.findMany({ where: { key: { in: [...CASHBACK_RULE_KEYS] } } }),
      this.prisma.course.findMany({
        where: { deletedAt: null, kind: 'BOOTCAMP', status: 'PUBLISHED', isFree: false, price: { gt: 0 } },
        select: { id: true, price: true },
        take: 500,
      }),
    ]);
    const values = readCashbackRuleValues(rows);
    const offers: Record<string, CashbackCatalogOffer> = {};
    for (const course of courses) {
      const snapshot = snapshotCashback(cashbackPolicyFor(values, course.id, at), decimalSarToMinor(course.price.toFixed(2)));
      if (snapshot.rateBps === 0 || snapshot.awardMinor === '0') continue;
      offers[course.id] = { rateBps: snapshot.rateBps, maxAwardMinor: snapshot.awardMinor, capMinor: snapshot.capMinor };
    }
    return { enabled: true, delayDays: values['studentWallet.cashbackDelayDays'], offers };
  }
}
