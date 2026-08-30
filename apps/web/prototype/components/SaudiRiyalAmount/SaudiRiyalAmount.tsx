import { formatArCurrencyText, formatArNumber } from "../../lib/formatAr";
import "./SaudiRiyalAmount.css";

export const SAUDI_RIYAL_SYMBOL_URL = "/saudi-riyal-symbol.svg";

export type SaudiRiyalAmountProps = {
  amount: number;
  fractionDigits?: number;
  className?: string;
  /**
   * يعرض «مجاناً» بدل الصفر — **لسعر منتج فقط**، لا لأي مبلغ.
   *
   * كان هذا سلوك المكوّن الافتراضي، فكانت لوحة الأدمن تقول «مجاناً» في خانة
   * الإيراد: «إيراد اليوم: مجاناً» و«حصة المرشد: مجاناً» و«إجمالي الإيراد:
   * مجاناً». والصفر في تقرير مالي رقمٌ لا وصف — يعني «لم يُبَع شيء» لا «بلا
   * مقابل». فصار الأصل رقماً، و«مجاناً» اختياراً صريحاً حيث يكون سعراً.
   */
  freeLabel?: boolean;
};

export function SaudiRiyalAmount({
  amount,
  fractionDigits = 2,
  className = "",
  freeLabel = false,
}: SaudiRiyalAmountProps) {
  if (amount === 0 && freeLabel) {
    return <span className={className}>مجاناً</span>;
  }

  return (
    <span className={`saudi-riyal-amount ${className}`.trim()}>
      <span className="visually-hidden">
        {formatArCurrencyText(amount, fractionDigits)}
      </span>
      <span className="saudi-riyal-amount__visual" aria-hidden="true">
        <span>
          {formatArNumber(amount, {
            minimumFractionDigits: fractionDigits,
            maximumFractionDigits: fractionDigits,
          })}
        </span>
        <span
          className="saudi-riyal-amount__symbol"
          style={{
            maskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`,
            WebkitMaskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`,
          }}
        />
      </span>
    </span>
  );
}
