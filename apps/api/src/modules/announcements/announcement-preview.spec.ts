import { describe, expect, it } from 'vitest';
import { announcementPreviewCsp } from './announcement-preview';

describe('announcementPreviewCsp', () => {
  const csp = announcementPreviewCsp(['https://files.etra.sa'], 'https://etra.sa/');

  it('بلا سكربت إطلاقاً، والأنماط السطرية وحدها مسموحة', () => {
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("style-src 'unsafe-inline'");
  });

  it('الصور من نطاقات الصور المسموحة وحدها', () => {
    expect(csp).toContain("img-src 'self' data: https://files.etra.sa");
    expect(csp).not.toMatch(/img-src[^;]* https:(;|\s|$)/);
  });

  it('لا يُضمَّن إلا في أصل الموقع', () => {
    expect(csp).toContain("frame-ancestors 'self' https://etra.sa");
    expect(announcementPreviewCsp([], 'not a url')).toMatch(/frame-ancestors 'self'$/);
  });
});
