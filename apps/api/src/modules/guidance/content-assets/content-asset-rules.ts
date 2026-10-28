import { sniffEvidenceType, safeEvidenceName } from '../evidence/evidence-file-rules';

export const CONTENT_ASSET_MAX_BYTES = 20 * 1024 * 1024;
export const CONTENT_ASSET_MAX_PER_VERSION = 100;
export type ContentAssetType = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp' | 'video/mp4';

/** A bounded format allowlist, not a malware scanner or a media decoder. */
export function contentAssetType(data: Buffer): ContentAssetType | null {
  const imageOrPdf = sniffEvidenceType(data);
  if (imageOrPdf) return imageOrPdf;
  // ISO BMFF: require a complete ftyp box and an MP4-compatible major brand.
  if (data.length < 24 || data.toString('ascii', 4, 8) !== 'ftyp') return null;
  const boxSize = data.readUInt32BE(0);
  if (boxSize < 24 || boxSize > data.length || boxSize > 4096 || boxSize % 4 !== 0) return null;
  const brand = data.toString('ascii', 8, 12);
  return ['isom', 'iso2', 'mp41', 'mp42', 'avc1'].includes(brand) ? 'video/mp4' : null;
}

export function contentAssetName(name: string, type: ContentAssetType): string {
  if (type !== 'video/mp4') return safeEvidenceName(name, type);
  return safeEvidenceName(name, 'application/pdf').replace(/\.pdf$/, '.mp4');
}

export function validAssetVisibility(value: unknown): value is 'LEARNER' | 'STAFF' {
  return value === 'LEARNER' || value === 'STAFF';
}
