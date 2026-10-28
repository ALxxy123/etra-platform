import { describe, expect, it } from 'vitest';
import { contentAssetName, contentAssetType, validAssetVisibility } from './content-asset-rules';

describe('protected teaching file allowlist', () => {
  it('ignores extension or browser MIME and rejects executable HTML/SVG', () => {
    expect(contentAssetType(Buffer.from('<html>payload</html>'))).toBeNull();
    expect(contentAssetType(Buffer.from('<svg onload="x()"/>'))).toBeNull();
    expect(contentAssetType(Buffer.from('MZexecutable'))).toBeNull();
    expect(contentAssetType(Buffer.from('%PDF-1.7\n'))).toBe('application/pdf');
  });
  it('requires a bounded full ISO BMFF ftyp box with an MP4 major brand', () => {
    const data = Buffer.alloc(24); data.writeUInt32BE(24, 0); data.write('ftyp', 4); data.write('isom', 8);
    expect(contentAssetType(data)).toBe('video/mp4');
    data.write('heic', 8); expect(contentAssetType(data)).toBeNull();
    data.write('isom', 8); data.writeUInt32BE(4096, 0); expect(contentAssetType(data)).toBeNull();
    expect(contentAssetType(Buffer.from('....ftypisom'))).toBeNull();
  });
  it('cleans header/path characters and uses sniffed extension', () => {
    const name = contentAssetName('../../مقدمة\r\n<script>.exe', 'video/mp4');
    expect(name).toMatch(/\.mp4$/); expect(name).not.toMatch(/[\r\n<>/\\]/);
    expect(validAssetVisibility('STAFF')).toBe(true);
    expect(validAssetVisibility('public')).toBe(false);
  });
});
