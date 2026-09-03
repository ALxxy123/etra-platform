import { describe, expect, it } from 'vitest';
import { fitCertificateText, percentageBox, sanitizeCertificateText } from './certificate-template-pdf';

describe('certificate template text layout', () => {
  it('cleans whitespace, controls, and bidi overrides', () => {
    expect(sanitizeCertificateText('  محمد\u202E\u0000   العتيبي  ', 100)).toBe('محمد العتيبي');
  });

  it('maps percentages independently of source image resolution', () => {
    expect(percentageBox({ x: 25, y: 50, width: 50 }, 800, 600)).toEqual({ x: 200, y: 300, width: 400 });
  });

  it('keeps short text at requested size and shrinks long text no lower than 55%', () => {
    const font = { widthOfTextAtSize: (text: string, size: number) => text.length * size };
    expect(fitCertificateText(font, 'محمد', 30, 200)).toEqual({ lines: ['محمد'], size: 30 });
    const long = fitCertificateText(font, 'عبد الرحمن بن محمد بن عبد العزيز آل سعود', 30, 160);
    expect(long.size).toBeGreaterThanOrEqual(16.5);
    expect(long.lines.length).toBeLessThanOrEqual(2);
  });

  it('keeps an unbroken long value inside the configured width', () => {
    const font = { widthOfTextAtSize: (text: string, size: number) => text.length * size };
    const fitted = fitCertificateText(font, 'https://etra.sa/verify/ABCDEFGHIJKLMNOPQRSTUVWXYZ', 20, 180);

    expect(fitted.lines).toHaveLength(2);
    expect(fitted.lines.every((line) => font.widthOfTextAtSize(line, fitted.size) <= 180)).toBe(true);
  });
});
