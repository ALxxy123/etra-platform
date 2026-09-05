export interface FinancePaymentRow {
  id: string;
  studentName: string;
  courseTitle: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  reference: string | null;
  paidAt: string | null;
}

const HEADERS = [
  'المعرّف',
  'الطالب',
  'المعسكر',
  'المبلغ',
  'العملة',
  'الحالة',
  'المزوّد',
  'رقم المرجع',
  'تاريخ الدفع',
] as const;

/**
 * تهريب RFC 4180: حقلٌ فيه فاصلة أو اقتباس أو سطر جديد يُحاط بعلامتَي اقتباس
 * ويُضاعَف اقتباسه الداخلي.
 *
 * ليس تجميلاً: اسمُ طالبٍ فيه فاصلة بلا تهريب يزيح كل الأعمدة بعده في إكسل،
 * فيصير التقرير المالي كذباً صامتاً لا خطأً ظاهراً.
 */
function cell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const text = typeof value === 'string' && /^[\s]*[=+@-]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * تصدير المدفوعات للمحاسبة.
 *
 * يبدأ بـBOM لأن إكسل على ويندوز يقرأ CSV بترميز النظام بلا هذه العلامة،
 * فتصل الأسماء العربية مشوّهة.
 */
export function paymentsToCsv(rows: FinancePaymentRow[]): string {
  const lines = [HEADERS.join(',')];
  for (const row of rows) {
    lines.push(
      [
        cell(row.id),
        cell(row.studentName),
        cell(row.courseTitle),
        cell(row.amount),
        cell(row.currency),
        cell(row.status),
        cell(row.provider),
        cell(row.reference),
        cell(row.paidAt),
      ].join(','),
    );
  }
  return `﻿${lines.join('\n')}\n`;
}
