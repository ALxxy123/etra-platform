import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { sanitizeAttachedCertificate } from './certificate-attachment';

describe('certificate attachment validation', () => {
  it('requires a real nonempty PDF, with at most 5 MB', async () => {
    await expect(
      sanitizeAttachedCertificate(Buffer.from('not a pdf')),
    ).rejects.toThrow();
    await expect(
      sanitizeAttachedCertificate(new Uint8Array(5 * 1024 * 1024 + 1)),
    ).rejects.toThrow();
  });
  it('rejects multiple pages', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.addPage();
    await expect(
      sanitizeAttachedCertificate(await pdf.save()),
    ).rejects.toThrow();
  });
  it('copies the page to a fresh document with no annotations or document actions', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    page.node.set(PDFName.of('Annots'), pdf.context.obj([]));
    page.node.set(PDFName.of('AA'), pdf.context.obj({}));
    pdf.catalog.set(
      PDFName.of('OpenAction'),
      pdf.context.obj({ S: 'JavaScript', JS: 'alert(1)' }),
    );
    const clean = await PDFDocument.load(
      await sanitizeAttachedCertificate(await pdf.save()),
    );
    expect(clean.getPageCount()).toBe(1);
    expect(clean.getPage(0).node.has(PDFName.of('Annots'))).toBe(false);
    expect(clean.getPage(0).node.has(PDFName.of('AA'))).toBe(false);
    expect(clean.catalog.has(PDFName.of('OpenAction'))).toBe(false);
  });
});
