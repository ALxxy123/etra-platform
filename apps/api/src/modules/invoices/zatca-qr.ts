/**
 * ترميز QR للفاتورة الضريبية المبسّطة وفق اشتراطات هيئة الزكاة والضريبة والجمارك
 * (المرحلة الأولى): خمسة حقول بترميز TLV ثم Base64.
 *
 *   Tag 1: اسم البائع
 *   Tag 2: الرقم الضريبي للبائع
 *   Tag 3: طابع زمني ISO-8601
 *   Tag 4: الإجمالي شاملاً الضريبة
 *   Tag 5: مبلغ ضريبة القيمة المضافة
 *
 * الطول يُحسب بعدد **البايتات** بعد ترميز UTF-8 (مهم للأسماء العربية:
 * الحرف العربي بايتان، فاستخدام طول النص هنا ينتج QR غير صالح).
 */
export interface ZatcaQrFields {
  sellerName: string;
  vatNumber: string;
  timestamp: Date;
  totalWithVat: number;
  vatAmount: number;
}

function tlv(tag: number, value: string): Buffer {
  const valueBytes = Buffer.from(value, 'utf8');
  if (valueBytes.length > 255) {
    throw new Error(`قيمة الحقل ${tag} أطول من 255 بايت`);
  }
  return Buffer.concat([
    Buffer.from([tag, valueBytes.length]),
    valueBytes,
  ]);
}

/** المبالغ تُكتب بمنزلتين عشريتين كما تتوقّع الهيئة */
function money(value: number): string {
  return value.toFixed(2);
}

export function buildZatcaQr(fields: ZatcaQrFields): string {
  return Buffer.concat([
    tlv(1, fields.sellerName),
    tlv(2, fields.vatNumber),
    tlv(3, fields.timestamp.toISOString()),
    tlv(4, money(fields.totalWithVat)),
    tlv(5, money(fields.vatAmount)),
  ]).toString('base64');
}

/**
 * يفكّ الترميز — للاختبارات وأدوات التشخيص.
 * @returns خريطة من رقم الحقل إلى قيمته النصية
 */
export function decodeZatcaQr(base64: string): Record<number, string> {
  const buffer = Buffer.from(base64, 'base64');
  const out: Record<number, string> = {};
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const tag = buffer[offset];
    const length = buffer[offset + 1];
    if (tag === undefined || length === undefined) break;
    out[tag] = buffer.subarray(offset + 2, offset + 2 + length).toString('utf8');
    offset += 2 + length;
  }
  return out;
}

/**
 * الأسعار المعروضة للعميل شاملة للضريبة، فنستخرج منها الوعاء والضريبة.
 * @param vatRate نسبة الضريبة (0.15 = 15%)
 */
export function splitVatInclusive(
  totalWithVat: number,
  vatRate: number,
): { subtotal: number; vatAmount: number } {
  const subtotal = totalWithVat / (1 + vatRate);
  const rounded = Math.round(subtotal * 100) / 100;
  return {
    subtotal: rounded,
    // الفرق لا الحاصل — كي يبقى المجموع مطابقاً للمبلغ المدفوع بالضبط
    vatAmount: Math.round((totalWithVat - rounded) * 100) / 100,
  };
}
