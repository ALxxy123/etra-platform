import { describe, expect, it } from 'vitest';
import { contentAssetName, contentAssetType, validAssetVisibility } from './content-asset-rules';

describe('protected teaching file allowlist', () => {
  it('keeps HTML out of other formats and rejects SVG and binaries', () => {
    expect(contentAssetType(Buffer.from('<html>payload</html>'))).toBeNull();
    expect(contentAssetType(Buffer.from('<html>درس</html>'), 'file.pdf')).toBeNull();
    expect(contentAssetType(Buffer.from('<svg onload="x()"/>'))).toBeNull();
    expect(contentAssetType(Buffer.from('MZexecutable'))).toBeNull();
    expect(contentAssetType(Buffer.from('%PDF-1.7\n'))).toBe('application/pdf');
  });
  it('accepts UTF-8 HTML with either extension and normalizes its file name', () => {
    const html = Buffer.from('\uFEFF<!-- درس -->\n<!DOCTYPE html><html lang="ar"><body>الدرس</body></html>');
    expect(contentAssetType(html, 'مقدمة.HTML')).toBe('text/html');
    expect(contentAssetType(Buffer.from('<article>درس</article>'), 'مقدمة.htm')).toBe('text/html');
    expect(contentAssetName('مقدمة.htm', 'text/html')).toBe('مقدمة.html');
    expect(contentAssetType(Buffer.concat([html, Buffer.from([0xff])]), 'bad.html')).toBeNull();
    expect(contentAssetType(Buffer.from('plain text'), 'bad.html')).toBeNull();
    expect(contentAssetType(Buffer.from('<svg/>'), 'bad.html')).toBeNull();
  });
  const box = (type: string, body = Buffer.alloc(0)) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(8 + body.length, 0); head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const ftyp = (brand = 'isom') => { const b = Buffer.alloc(16); b.write(brand, 0); return box('ftyp', b); };
  it('requires a bounded full ISO BMFF ftyp box with an MP4 major brand', () => {
    const data = Buffer.concat([ftyp(), box('moov', Buffer.alloc(8)), box('mdat', Buffer.alloc(32))]);
    expect(contentAssetType(data)).toBe('video/mp4');
    data.write('heic', 8); expect(contentAssetType(data)).toBeNull();
    data.write('isom', 8); data.writeUInt32BE(4096, 0); expect(contentAssetType(data)).toBeNull();
    expect(contentAssetType(Buffer.from('....ftypisom'))).toBeNull();
  });
  it('rejects a header-only or truncated MP4 that a player could not open', () => {
    expect(contentAssetType(ftyp())).toBeNull();
    expect(contentAssetType(Buffer.concat([ftyp(), box('mdat', Buffer.alloc(32))]))).toBeNull();
    const truncated = Buffer.concat([ftyp(), box('moov', Buffer.alloc(8)), box('mdat', Buffer.alloc(32))]).subarray(0, 50);
    expect(contentAssetType(truncated)).toBeNull();
    const zeroSize = box('moov', Buffer.alloc(8)); zeroSize.writeUInt32BE(3, 0);
    expect(contentAssetType(Buffer.concat([ftyp(), zeroSize]))).toBeNull();
  });
  it('accepts moov after mdat and a final box that runs to end of file', () => {
    const tail = box('moov', Buffer.alloc(8)); tail.writeUInt32BE(0, 0);
    expect(contentAssetType(Buffer.concat([ftyp('mp42'), box('mdat', Buffer.alloc(64)), tail]))).toBe('video/mp4');
  });
  it('cleans header/path characters and uses sniffed extension', () => {
    const name = contentAssetName('../../مقدمة\r\n<script>.exe', 'video/mp4');
    expect(name).toMatch(/\.mp4$/); expect(name).not.toMatch(/[\r\n<>/\\]/);
    expect(validAssetVisibility('STAFF')).toBe(true);
    expect(validAssetVisibility('public')).toBe(false);
  });
});
