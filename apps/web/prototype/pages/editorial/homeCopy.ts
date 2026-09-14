import { bootcampCover } from "../../lib/bootcampMedia";
import type { Bootcamp } from "../../lib/bootcamps";

/**
 * أغلفة واجهة الرئيسية: معسكرات حقيقية من الكتالوج، لا صورة توضيحية.
 *
 * المفتوح للتسجيل أوّلاً (هو ما يستطيع الزائر شراءه الآن)، وصاحب البوستر
 * المرفوع قبل الصورة المنسَّقة الاحتياطية — فالواجهة تعرض أعمال الأدمن
 * المصمَّمة لا صوراً عامة. والترتيب مستقرّ: التعادل يحفظ ترتيب الخادم.
 */
export function showcaseBootcamps(rows: Bootcamp[], max = 3): Bootcamp[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        Number(b.row.enrollmentOpen) - Number(a.row.enrollmentOpen) ||
        Number(bootcampCover(b.row).isUploaded) -
          Number(bootcampCover(a.row).isUploaded) ||
        a.index - b.index,
    )
    .slice(0, max)
    .map(({ row }) => row);
}
