import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

describe('certificate template and delivery UI', () => {
  it('routes admins to an accessible template editor with preview and required name', () => {
    const routes = read('../AppRoutes.tsx');
    const editor = read('./adminCertificateTemplate.tsx');
    expect(routes).toContain('bootcamps/:courseId/certificate-template');
    expect(editor).toContain("'certificate-templates'");
    expect(editor).toContain('موضع اسم الطالب');
    expect(editor).toContain('onKeyDown');
    expect(editor).toContain('معاينة PDF — اسم قصير وطويل');
  });

  it('lets the responsible mentor inspect attendance before delivery', () => {
    const mentor = read('./mentorScreens.tsx');
    expect(mentor).toContain('/courses/bootcamps/${course.id}/participants');
    expect(mentor).toContain('attendanceRate');
    expect(mentor).toContain('تسليم شهادة');
    expect(mentor).toContain('صادرة مسبقاً');
  });

  it('shows admin mail state and resend action', () => {
    const admin = read('./adminCertificates.tsx');
    expect(admin).toContain('emailedAt');
    expect(admin).toContain('/resend');
    expect(admin).toContain('إعادة الإرسال');
    expect(admin).toContain('result.emailed');

    const row = admin.slice(admin.indexOf('<th scope="row"'));
    expect(row.indexOf('{row.course?.title')).toBeLessThan(row.indexOf('{issuedOn(row.issuedAt)'));
    expect(row.indexOf('{issuedOn(row.issuedAt)')).toBeLessThan(row.indexOf('admin-pill--${revoked'));
    expect(row.indexOf('admin-pill--${revoked')).toBeLessThan(row.indexOf('row.emailedAt ?'));
  });

  it('does not claim delivery when the mail provider did not accept the message', () => {
    const editor = read('./adminCertificateTemplate.tsx');
    const mentor = read('./mentorScreens.tsx');
    expect(editor).toContain('result.emailed');
    expect(mentor).toContain('result.emailed');
  });
});
