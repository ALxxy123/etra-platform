import { describe, expect, it } from 'vitest';
import { buildZatcaQr, decodeZatcaQr, splitVatInclusive } from './zatca-qr';

describe('buildZatcaQr', () => {
  const fields = {
    sellerName: 'منصة إترا التعليمية',
    vatNumber: '399999999800003',
    timestamp: new Date('2026-07-25T10:30:00.000Z'),
    totalWithVat: 574.85,
    vatAmount: 74.98,
  };

  it('يشفّر الحقول الخمسة بترميز TLV قابل لفكّه', () => {
    const decoded = decodeZatcaQr(buildZatcaQr(fields));
    expect(decoded[1]).toBe('منصة إترا التعليمية');
    expect(decoded[2]).toBe('399999999800003');
    expect(decoded[3]).toBe('2026-07-25T10:30:00.000Z');
    expect(decoded[4]).toBe('574.85');
    expect(decoded[5]).toBe('74.98');
  });

  it('يحسب الطول بالبايتات لا بالأحرف (الاسم العربي حرفه بايتان)', () => {
    const buffer = Buffer.from(buildZatcaQr(fields), 'base64');
    const nameBytes = Buffer.from(fields.sellerName, 'utf8').length;
    expect(buffer[0]).toBe(1);
    expect(buffer[1]).toBe(nameBytes);
    expect(nameBytes).toBeGreaterThan(fields.sellerName.length);
  });

  it('يرفض قيمة أطول من 255 بايت بدل إنتاج رمز تالف', () => {
    expect(() =>
      buildZatcaQr({ ...fields, sellerName: 'ا'.repeat(200) }),
    ).toThrow();
  });
});

describe('splitVatInclusive', () => {
  it('يفصل الضريبة من سعر شامل بحيث يبقى المجموع مطابقاً تماماً', () => {
    const { subtotal, vatAmount } = splitVatInclusive(499, 0.15);
    expect(subtotal).toBe(433.91);
    expect(vatAmount).toBe(65.09);
    expect(subtotal + vatAmount).toBe(499);
  });

  it('يتعامل مع مبلغ صغير دون فقدان هللات', () => {
    const { subtotal, vatAmount } = splitVatInclusive(1, 0.15);
    expect(Math.round((subtotal + vatAmount) * 100) / 100).toBe(1);
  });
});
