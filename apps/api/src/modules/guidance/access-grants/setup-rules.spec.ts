import { describe, expect, it } from 'vitest';
import { guidanceSetupStatus, type GuidanceSetupCounts } from './setup-rules';

const none: GuidanceSetupCounts = {
  serviceEnabled: false, tracks: 0, mentorTracks: 0, publishedContent: 0, publishedPackages: 0, launchedTracks: 0, activeGrants: 0,
};

describe('guidance private-trial setup checklist', () => {
  it('starts with the service switch and keeps the runbook order', () => {
    const status = guidanceSetupStatus(none);
    expect(status.steps.map((step) => step.key)).toEqual(['service', 'track', 'mentor', 'content', 'package', 'launch', 'grant']);
    expect(status.next).toBe('service');
  });

  it('points at the first missing step even when later ones exist', () => {
    const status = guidanceSetupStatus({ ...none, serviceEnabled: true, tracks: 2, publishedPackages: 1 });
    expect(status.next).toBe('mentor');
    expect(status.steps.find((step) => step.key === 'package')?.done).toBe(true);
  });

  it('is complete once a granted account can enter a launched track', () => {
    const status = guidanceSetupStatus({ serviceEnabled: true, tracks: 1, mentorTracks: 1, publishedContent: 1, publishedPackages: 1, launchedTracks: 1, activeGrants: 3 });
    expect(status.next).toBeNull();
    expect(status.steps.every((step) => step.done)).toBe(true);
  });
});
