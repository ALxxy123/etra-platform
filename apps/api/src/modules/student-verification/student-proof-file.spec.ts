import { describe, expect, it } from 'vitest';
import {
  STUDENT_PROOF_MAX_BYTES,
  validateStudentProof,
} from './student-proof-file';

const file = (bytes: number[] | Buffer, mimetype = 'image/png') => ({
  buffer: Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes),
  mimetype,
  originalname: 'card.png',
});

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const WEBP = [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBPVP8 ')];
const PDF = [...Buffer.from('%PDF-1.7\n')];

describe('validateStudentProof', () => {
  it('يستنتج النوع من محتوى الملف لا مما يدّعيه المتصفح', () => {
    expect(validateStudentProof(file(PNG, 'application/pdf')).contentType).toBe('image/png');
    expect(validateStudentProof(file(JPEG)).contentType).toBe('image/jpeg');
    expect(validateStudentProof(file(WEBP)).contentType).toBe('image/webp');
    expect(validateStudentProof(file(PDF)).contentType).toBe('application/pdf');
  });

  it('يرفض HTML وSVG وأي محتوى متنكّر بامتداد صورة', () => {
    for (const body of ['<html><script>1</script>', '<svg onload=1>', 'GIF89a']) {
      expect(() => validateStudentProof(file([...Buffer.from(body)], 'image/png'))).toThrow(
        'JPG أو PNG أو WEBP أو PDF',
      );
    }
  });

  it('يرفض الملف الفارغ والمتجاوز للحدّ وغياب الملف', () => {
    expect(() => validateStudentProof(undefined)).toThrow();
    expect(() => validateStudentProof(file([]))).toThrow();
    const big = Buffer.alloc(STUDENT_PROOF_MAX_BYTES + 1);
    Buffer.from(PNG).copy(big);
    expect(() => validateStudentProof(file(big))).toThrow('8');
  });
});
