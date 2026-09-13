import { describe, expect, it } from 'vitest';
import { ACADEMIC_EMAIL_MESSAGE, isAcademicEmail } from './academic-email.js';

describe('isAcademicEmail', () => {
  it('يتعرّف على النطاقات الجامعية السعودية', () => {
    for (const email of [
      's44451743@students.tu.edu.sa',
      '444801477@ub.edu.sa',
      '446274621@tvtc.edu.sa',
      '445820259@kku.edu.sa',
      's230045717@seu.edu.sa',
      'asaeedmohtasib@stu.kau.edu.sa',
      '445005632@pnu.edu.sa',
    ]) {
      expect(isAcademicEmail(email), email).toBe(true);
    }
  });

  it('يتعرّف على النطاقات الأكاديمية خارج السعودية', () => {
    expect(isAcademicEmail('someone@mit.edu')).toBe(true);
    expect(isAcademicEmail('someone@ox.ac.uk')).toBe(true);
    expect(isAcademicEmail('someone@u-tokyo.ac.jp')).toBe(true);
    expect(isAcademicEmail('someone@unimelb.edu.au')).toBe(true);
  });

  it('لا يحجب البريد الشخصي', () => {
    for (const email of [
      'ghalaaltwairqi495@gmail.com',
      'janaqh00@gmail.com',
      'hnana1995@hotmail.com',
      'someone@outlook.sa',
      'someone@etra.sa',
    ]) {
      expect(isAcademicEmail(email), email).toBe(false);
    }
  });

  /**
   * الخطر نفسه الذي يحرس منه `matchesDomain` في الخادم: المطابقة على اللواحق
   * وحدها تجعل `edu.sa` جزءاً من نطاق يملكه أي أحد. الحكم على **آخر** لاحقتين
   * لا على ورودهما في أي موضع.
   */
  it('لا ينخدع بنطاق يحوي edu في وسطه', () => {
    expect(isAcademicEmail('me@edu.sa.attacker.com')).toBe(false);
    expect(isAcademicEmail('me@ksu.edu.sa.evil.net')).toBe(false);
    expect(isAcademicEmail('me@my-edu.com')).toBe(false);
    expect(isAcademicEmail('me@education.com')).toBe(false);
    expect(isAcademicEmail('me@academy.org')).toBe(false);
  });

  it('يقبل صيغاً غير مرتّبة بلا أن ينهار', () => {
    expect(isAcademicEmail('  S44451743@Students.TU.edu.SA  ')).toBe(true);
    expect(isAcademicEmail('')).toBe(false);
    expect(isAcademicEmail('لا-بريد')).toBe(false);
    expect(isAcademicEmail('@edu.sa')).toBe(false);
    expect(isAcademicEmail('me@')).toBe(false);
    expect(isAcademicEmail('me@localhost')).toBe(false);
  });

  it('الرسالة تدلّ على المخرج لا على المنع وحده', () => {
    expect(ACADEMIC_EMAIL_MESSAGE).toContain('الشخصي');
    expect(ACADEMIC_EMAIL_MESSAGE).toContain('الخصم');
  });
});
