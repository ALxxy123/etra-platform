/** What exists today, counted from live data; nothing here is stored separately. */
export interface GuidanceSetupCounts {
  serviceEnabled: boolean;
  tracks: number;
  mentorTracks: number;
  publishedContent: number;
  publishedPackages: number;
  launchedTracks: number;
  activeGrants: number;
}

export type GuidanceSetupStepKey = 'service' | 'track' | 'mentor' | 'content' | 'package' | 'launch' | 'grant';

export interface GuidanceSetupStatus {
  counts: GuidanceSetupCounts;
  steps: { key: GuidanceSetupStepKey; done: boolean }[];
  /** First step not done yet, in the order an admin prepares a private trial. */
  next: GuidanceSetupStepKey | null;
}

/** The private-trial checklist, in the order of the runbook. */
export function guidanceSetupStatus(counts: GuidanceSetupCounts): GuidanceSetupStatus {
  const steps: GuidanceSetupStatus['steps'] = [
    { key: 'service', done: counts.serviceEnabled },
    { key: 'track', done: counts.tracks > 0 },
    { key: 'mentor', done: counts.mentorTracks > 0 },
    { key: 'content', done: counts.publishedContent > 0 },
    { key: 'package', done: counts.publishedPackages > 0 },
    { key: 'launch', done: counts.launchedTracks > 0 },
    { key: 'grant', done: counts.activeGrants > 0 },
  ];
  return { counts, steps, next: steps.find((step) => !step.done)?.key ?? null };
}
