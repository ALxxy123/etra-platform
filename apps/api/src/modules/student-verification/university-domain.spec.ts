import { describe, expect, it } from 'vitest';
import {
  domainOf,
  findUniversity,
  matchesDomain,
  normalizeDomains,
  normalizeEmail,
} from './university-domain';

const KSU = {
  id: 'u1',
  name: 'جامعة الملك سعود',
  acceptedDomains: ['ksu.edu.sa'],
};
const KAU = {
  id: 'u2',
  name: 'جامعة الملك عبدالعزيز',
  acceptedDomains: ['kau.edu.sa', 'stu.kau.edu.sa'],
};

describe('domainOf', () => {
  it('يستخرج النطاق', () => {
    expect(domainOf('ahmed@ksu.edu.sa')).toBe('ksu.edu.sa');
  });

  it('يوحّد الحالة والفراغات', () => {
    expect(domainOf('  Ahmed@KSU.Edu.SA  ')).toBe('ksu.edu.sa');
  });

  it('يأخذ ما بعد آخر @ لا أوّلها', () => {
    expect(domainOf('a@b@ksu.edu.sa')).toBe('ksu.edu.sa');
  });

  it('يرفض ما ليس بريداً', () => {
    expect(domainOf('ahmed')).toBeNull();
    expect(domainOf('@ksu.edu.sa')).toBeNull();
    expect(domainOf('ahmed@')).toBeNull();
    expect(domainOf('ahmed@localhost')).toBeNull();
    expect(domainOf('ahmed@ksu edu sa')).toBeNull();
    expect(domainOf('')).toBeNull();
  });
});

describe('matchesDomain — الحماية من التشابه اللاحق', () => {
  it('يقبل التطابق التام', () => {
    expect(matchesDomain('ksu.edu.sa', 'ksu.edu.sa')).toBe(true);
  });

  it('يقبل النطاق الفرعي', () => {
    expect(matchesDomain('students.ksu.edu.sa', 'ksu.edu.sa')).toBe(true);
    expect(matchesDomain('a.b.ksu.edu.sa', 'ksu.edu.sa')).toBe(true);
  });

  it('⛔ يرفض النطاق المتشابه لاحقةً — أخطر حالة في الملف', () => {
    // `endsWith` الساذجة تقبل هذا، فيمنح مالك النطاق خصماً دائماً لكل من
    // يسجّل عليه. النقطة المشترطة هي كل ما يمنعه.
    expect(matchesDomain('evilksu.edu.sa', 'ksu.edu.sa')).toBe(false);
    expect(matchesDomain('notksu.edu.sa', 'ksu.edu.sa')).toBe(false);
    expect(matchesDomain('xksu.edu.sa', 'ksu.edu.sa')).toBe(false);
  });

  it('يرفض نطاقاً يحوي المقبول في وسطه', () => {
    expect(matchesDomain('ksu.edu.sa.attacker.com', 'ksu.edu.sa')).toBe(false);
  });

  it('يقبل النطاق المكتوب بـ@ أو بأحرف كبيرة من الأدمن', () => {
    expect(matchesDomain('ksu.edu.sa', '@KSU.EDU.SA')).toBe(true);
    expect(matchesDomain('ksu.edu.sa', '  ksu.edu.sa  ')).toBe(true);
  });

  it('نطاق مقبول فارغ لا يطابق شيئاً', () => {
    // صفّ مشوّه في القاعدة كان سيقبل كل بريد لو عاد `endsWith('')`.
    expect(matchesDomain('ksu.edu.sa', '')).toBe(false);
    expect(matchesDomain('ksu.edu.sa', '   ')).toBe(false);
  });
});

describe('findUniversity', () => {
  it('يجد الجامعة من بريدها', () => {
    expect(findUniversity('a@ksu.edu.sa', [KSU, KAU])?.id).toBe('u1');
  });

  it('يجدها من نطاق فرعي', () => {
    expect(findUniversity('a@students.ksu.edu.sa', [KSU, KAU])?.id).toBe('u1');
  });

  it('يجدها من ثاني نطاقاتها المقبولة', () => {
    expect(findUniversity('a@stu.kau.edu.sa', [KSU, KAU])?.id).toBe('u2');
  });

  it('يُرجع null لنطاق غير مدعوم — وهذا مدخل مسار رفع الإثبات', () => {
    expect(findUniversity('a@gmail.com', [KSU, KAU])).toBeNull();
  });

  it('يُرجع null لبريد مشوّه', () => {
    expect(findUniversity('ليس بريداً', [KSU, KAU])).toBeNull();
  });

  it('قائمة جامعات فارغة لا تطابق شيئاً', () => {
    expect(findUniversity('a@ksu.edu.sa', [])).toBeNull();
  });
});

describe('normalizeEmail', () => {
  it('يقصّ ويُصغّر', () => {
    expect(normalizeEmail('  Ahmed@KSU.edu.SA ')).toBe('ahmed@ksu.edu.sa');
  });

  it('لا يحذف ما بعد + — عنوانان مختلفان يبقيان مختلفين', () => {
    // حذفه كان سيدمج بريدين مشروعين في واحد ويمنع أحدهما من التوثيق.
    expect(normalizeEmail('a+2026@ksu.edu.sa')).toBe('a+2026@ksu.edu.sa');
  });
});

describe('normalizeDomains', () => {
  it('يوحّد ويزيل التكرار و@', () => {
    expect(normalizeDomains(['@KSU.edu.sa', 'ksu.edu.sa', ' KSU.EDU.SA '])).toEqual(
      ['ksu.edu.sa'],
    );
  });

  it('يُسقط المدخلات المشوّهة بدل حفظها', () => {
    expect(normalizeDomains(['', '   ', 'localhost', 'ksu edu sa'])).toEqual([]);
  });

  it('يحفظ نطاقات متعدّدة صالحة', () => {
    expect(normalizeDomains(['kau.edu.sa', 'stu.kau.edu.sa'])).toEqual([
      'kau.edu.sa',
      'stu.kau.edu.sa',
    ]);
  });
});
