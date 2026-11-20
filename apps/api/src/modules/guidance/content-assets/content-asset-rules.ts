import { TextDecoder } from 'node:util';
import { hasHtmlAttachmentMarkup, HTML_ATTACHMENT_MAX_BYTES, isHtmlAttachmentName } from '@etra/validators';
import { sniffEvidenceType, safeEvidenceName } from '../evidence/evidence-file-rules';

export const CONTENT_ASSET_MAX_BYTES = 20 * 1024 * 1024;
export const CONTENT_ASSET_MAX_PER_VERSION = 100;
export type ContentAssetType = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp' | 'video/mp4' | 'text/html';

/** A bounded format allowlist, not a malware scanner or a media decoder. */
export function contentAssetType(data: Buffer, fileName = ''): ContentAssetType | null {
  if (isHtmlAttachmentName(fileName)) {
    if (data.length > HTML_ATTACHMENT_MAX_BYTES) return null;
    try {
      const html = new TextDecoder('utf-8', { fatal: true }).decode(data);
      return hasHtmlAttachmentMarkup(html) ? 'text/html' : null;
    } catch {
      return null;
    }
  }
  const imageOrPdf = sniffEvidenceType(data);
  if (imageOrPdf) return imageOrPdf;
  // ISO BMFF: require a complete ftyp box and an MP4-compatible major brand.
  if (data.length < 24 || data.toString('ascii', 4, 8) !== 'ftyp') return null;
  const boxSize = data.readUInt32BE(0);
  if (boxSize < 24 || boxSize > data.length || boxSize > 4096 || boxSize % 4 !== 0) return null;
  const brand = data.toString('ascii', 8, 12);
  if (!['isom', 'iso2', 'mp41', 'mp42', 'avc1'].includes(brand)) return null;
  return mp4Structure(data) ? 'video/mp4' : null;
}

/**
 * A valid header alone is not a video: the top-level boxes must tile the whole
 * file and include the movie metadata (`moov`) and the media data (`mdat`).
 * Still no decoder — playback itself is proven by scripts/verify-guidance-video.mjs.
 */
function mp4Structure(data: Buffer): boolean {
  const seen = new Set<string>();
  let offset = 0;
  for (let boxes = 0; offset < data.length; boxes++) {
    if (boxes >= 10_000 || data.length - offset < 8) return false;
    let size = data.readUInt32BE(offset);
    const type = data.toString('latin1', offset + 4, offset + 8);
    if (size === 1) {
      if (data.length - offset < 16) return false;
      const large = data.readBigUInt64BE(offset + 8);
      if (large > BigInt(data.length - offset)) return false;
      size = Number(large);
      if (size < 16) return false;
    } else if (size === 0) size = data.length - offset;
    else if (size < 8) return false;
    if (size > data.length - offset) return false;
    seen.add(type);
    offset += size;
  }
  return seen.has('moov') && seen.has('mdat');
}

export function contentAssetName(name: string, type: ContentAssetType): string {
  if (type === 'text/html') return safeEvidenceName(name, 'application/pdf').replace(/\.pdf$/, '.html');
  if (type !== 'video/mp4') return safeEvidenceName(name, type);
  return safeEvidenceName(name, 'application/pdf').replace(/\.pdf$/, '.mp4');
}

export function validAssetVisibility(value: unknown): value is 'LEARNER' | 'STAFF' {
  return value === 'LEARNER' || value === 'STAFF';
}
