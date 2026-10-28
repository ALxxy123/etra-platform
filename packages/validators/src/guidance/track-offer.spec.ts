import { describe, expect, it } from 'vitest';
import { effectiveGuidanceTrackOffer, guidanceTrackOfferListSchema } from './package.schema.js';

const trackId = '37a91c11-1529-4dd2-95d6-104e32de0e40';
const otherTrack = '5649a612-5837-4233-a550-9a9d2d35b4b0';
const version = { price: 100, domainPrices: [{ family: 'PROGRAMMING' as const, price: 110 }],
  perTrackPrices: [{ trackId, price: 120 }], entitlements: [{ key: 'mentor.sessions.total' as const, value: 2 }],
  perTrackOffers: [{ trackId, price: 130, entitlements: [{ key: 'mentor.sessions.total' as const, value: 5 }, { key: 'labs.workspace_access' as const, value: 1 }] }] };

describe('versioned per-track package offers', () => {
  it('uses exact track price and entitlements as a complete override, without mutating defaults', () => {
    const offer = effectiveGuidanceTrackOffer(version, trackId, 'PROGRAMMING');
    expect(offer.price).toBe(130); expect(offer.entitlements).toHaveLength(2);
    expect(offer.entitlements[0]!.value).toBe(5); expect(version.entitlements[0]!.value).toBe(2);
  });
  it('never copies the selected track offer to a different track', () => {
    expect(effectiveGuidanceTrackOffer(version, otherTrack, 'PROGRAMMING')).toEqual({ price: 110, entitlements: version.entitlements });
  });
  it('keeps legacy track pricing when the new offer only changes entitlements', () => {
    expect(effectiveGuidanceTrackOffer({ ...version, perTrackOffers: [{ trackId, entitlements: [{ key: 'mentor.sessions.total', value: 3 }] }] }, trackId, 'PROGRAMMING').price).toBe(120);
  });
  it('rejects duplicate track IDs, unknown properties and invalid entitlement quantities', () => {
    expect(guidanceTrackOfferListSchema.safeParse([{ trackId }, { trackId }]).success).toBe(false);
    expect(guidanceTrackOfferListSchema.safeParse([{ trackId, hostedGpu: true }]).success).toBe(false);
    expect(guidanceTrackOfferListSchema.safeParse([{ trackId, entitlements: [{ key: 'mentor.sessions.total', value: -1 }] }]).success).toBe(false);
  });
});
