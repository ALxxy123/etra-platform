import { formatArCurrencyText, formatArNumber, moneyFractionDigits } from "../../lib/formatAr";
import { formatWalletMinor } from "../../lib/checkoutQuote";
import "./SaudiRiyalAmount.css";

export const SAUDI_RIYAL_SYMBOL_URL = "/saudi-riyal-symbol.svg";

export type SaudiRiyalAmountProps = ({ amount: number; amountMinor?: never } | { amount?: never; amountMinor: string }) & {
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
  /**
   * يشطب المبلغ — للسعر قبل الخصم.
   *
   * الشطب خاصّية هنا لا `<s>` من الخارج: هذا المكوّن يُصيَّر
   * `display: inline-block`، **وزخرفة النصّ لا تنتقل إلى الصناديق الذرّية**
   * بنصّ المواصفة. فكان `<s>` المحيط لا يرسم شيئاً، ويظهر السعر القديم
   * سليماً بجوار الجديد — رقمان متساويان في الظاهر لا خصم.
   */
  struck?: boolean;
};

export function SaudiRiyalAmount({
  amount: rawAmount = 0,
  amountMinor,
  fractionDigits = 2,
  className = "",
  freeLabel = false,
  struck = false,
}: SaudiRiyalAmountProps) {
  if (amountMinor !== undefined) {
    const exactAmount = formatWalletMinor(amountMinor);
    return <span className={`saudi-riyal-amount ${className}`.trim()}>
      <span className="visually-hidden">{exactAmount} ريال سعودي</span>
      <span className="saudi-riyal-amount__visual" aria-hidden="true"><bdi dir="ltr">{exactAmount}</bdi><span className="saudi-riyal-amount__symbol" style={{ maskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`, WebkitMaskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})` }} /></span>
    </span>;
  }
  /*
   * مبالغ `Decimal` من Prisma تصل نصّاً (`"2996.28"`) رغم النوع المعلن. و
   * `toLocaleString` على نصّ يعيده كما هو، فكان المبلغ يظهر بأرقام لاتينية بلا
   * فواصل بجوار مبالغ عربية منسّقة في الصفحة نفسها، و`=== 0` لا يطابق `"0"`.
   */
  const parsed = Number(rawAmount);
  const amount = Number.isFinite(parsed) ? parsed : 0;
  if (amount === 0 && freeLabel) {
    return <span className={className}>مجاناً</span>;
  }

  // صفر منازل يُسقط ‎.00‎ فقط؛ مبلغ فيه هللات لا يُقرَّب أبداً إلى عدد صحيح.
  const digits = moneyFractionDigits(amount, fractionDigits);
  const numberOptions = {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  };
  const visualAmount = struck
    ? amount.toLocaleString("en-US", numberOptions)
    : formatArNumber(amount, numberOptions);

  return (
    <span
      className={`saudi-riyal-amount${struck ? " saudi-riyal-amount--struck" : ""} ${className}`.trim()}
    >
      <span className="visually-hidden">
        {struck ? "السعر قبل الخصم " : ""}
        {formatArCurrencyText(amount, fractionDigits)}
      </span>
      <span className="saudi-riyal-amount__visual" aria-hidden="true">
        <span>{visualAmount}</span>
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
