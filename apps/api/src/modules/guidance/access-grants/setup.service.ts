import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceAvailabilityService } from '../core/guidance-availability.service';
import { guidanceSetupStatus, type GuidanceSetupStatus } from './setup-rules';

/**
 * Read-only counts behind the admin "start here" checklist. Reachable while the
 * service switch is off (like grants and launch state), so the admin can see
 * what is missing and turn it on from the same screen.
 */
@Injectable()
export class GuidanceSetupService {
  constructor(private readonly prisma: PrismaService, private readonly availability: GuidanceAvailabilityService) {}

  async status(now = new Date()): Promise<GuidanceSetupStatus> {
    const liveTrack = { deletedAt: null };
    const [serviceSource, tracks, mentorTracks, publishedContent, publishedPackages, launchedTracks, activeGrants] = await Promise.all([
      this.availability.source(),
      this.prisma.guidanceTrack.count({ where: liveTrack }),
      this.prisma.guidanceMentorTrack.count({
        where: { track: liveTrack, mentor: { status: 'ACTIVE', user: { status: 'ACTIVE', deletedAt: null } } },
      }),
      this.prisma.guidanceTrackVersion.count({ where: { status: 'PUBLISHED', track: liveTrack } }),
      this.prisma.guidancePackageVersion.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.guidanceTrack.count({ where: { ...liveTrack, launchState: { in: ['PRIVATE', 'OPEN'] }, emergencyDisabled: false } }),
      this.prisma.guidanceAccessGrant.count({ where: { status: 'ACTIVE', revokedAt: null, endsAt: { gt: now } } }),
    ]);
    // A development preview is not the production switch: only the admin setting counts.
    return guidanceSetupStatus({
      serviceEnabled: serviceSource === 'enabled', tracks, mentorTracks, publishedContent, publishedPackages, launchedTracks, activeGrants,
    });
  }
}
