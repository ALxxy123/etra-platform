import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';

export interface GuidanceActor { id: string; role: string }
const GRACE_MS = 3 * 24 * 60 * 60 * 1000;
interface AccessTrack { id: string; launchState: string; emergencyDisabled: boolean }
interface AccessEnrollment { id: string; userId: string; trackId: string; accessOrigin: string; status: string; startsAt: Date | null; endsAt: Date | null }

/** Live authorization, never a cached entitlement: revocations apply on the next request. */
@Injectable()
export class GuidanceAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async visibleTrackIds(actor?: GuidanceActor, now = new Date()): Promise<string[]> {
    const tracks = await this.prisma.$queryRaw<AccessTrack[]>`SELECT id, "launchState", "emergencyDisabled" FROM guidance_tracks WHERE "deletedAt" IS NULL`;
    const visible = await Promise.all(tracks.map(async track => (await this.canTrack(actor, track, false, false, now)) ? track.id : null));
    return visible.filter((id): id is string => id !== null);
  }

  async isVisible(actor?: GuidanceActor): Promise<boolean> {
    if (actor?.role === 'ADMIN') return true;
    if ((await this.visibleTrackIds(actor)).length > 0) return true;
    return !!actor && (await this.managementEnrollmentIds(actor)).length > 0;
  }

  async introHostIds(actor: GuidanceActor): Promise<string[]> {
    const trackIds = await this.visibleTrackIds(actor);
    if (!trackIds.length) return [];
    const [mentors, coordinators] = await Promise.all([
      this.prisma.guidanceMentor.findMany({ where: { status: 'ACTIVE', tracks: { some: { trackId: { in: trackIds } } }, user: { status: 'ACTIVE', deletedAt: null } }, select: { userId: true } }),
      this.prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null }, select: { id: true } }),
    ]);
    return [...new Set([...mentors.map(mentor => mentor.userId), ...coordinators.map(user => user.id)])];
  }

  async managementEnrollmentIds(actor: GuidanceActor): Promise<string[]> {
    if (actor.role !== 'STUDENT') return [];
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`SELECT e.id FROM guidance_enrollments e JOIN guidance_tracks t ON t.id = e."trackId" JOIN guidance_package_versions v ON v.id = e."packageVersionId" WHERE e."userId" = ${actor.id}::uuid AND e."accessOrigin" = 'PURCHASE' AND e."paidAt" IS NOT NULL AND v."billingModel" = 'MONTHLY' AND e.status::text NOT IN ('PENDING_PAYMENT','CANCELLED','REFUNDED') AND t."deletedAt" IS NULL AND t."emergencyDisabled" = false`;
    return rows.map(row => row.id);
  }

  async filterEnrollmentRows<T extends { enrollmentId: string }>(actor: GuidanceActor, rows: T[], write = true): Promise<T[]> {
    const permitted: T[] = [];
    for (const row of rows) {
      try { await this.assertEnrollment(actor, row.enrollmentId, write); permitted.push(row); }
      catch (error) { if (!(error instanceof NotFoundException)) throw error; }
    }
    return permitted;
  }

  async activeEnrollmentIds(actor: GuidanceActor): Promise<string[]> {
    const rows = await this.prisma.guidanceEnrollment.findMany({
      where: actor.role === 'ADMIN' ? {} : actor.role === 'MENTOR'
        ? { assignments: { some: { status: 'ACTIVE', mentor: { userId: actor.id } } } } : { userId: actor.id },
      select: { id: true },
    });
    return (await this.filterEnrollmentRows(actor, rows.map(row => ({ enrollmentId: row.id })))).map(row => row.enrollmentId);
  }

  async visiblePackageIds(actor?: GuidanceActor, now = new Date()): Promise<string[] | null> {
    if (actor?.role === 'ADMIN' || actor?.role === 'MENTOR') return null;
    const publicTracks = await this.prisma.$queryRaw<{ id: string }[]>`SELECT id FROM guidance_tracks WHERE "launchState" = 'OPEN' AND "emergencyDisabled" = false AND "deletedAt" IS NULL LIMIT 1`;
    if (publicTracks.length) return null;
    if (!actor) return [];
    const rows = await this.prisma.$queryRaw<{ packageId: string }[]>`SELECT DISTINCT v."packageId" FROM guidance_access_grants g JOIN guidance_package_versions v ON v.id = g."packageVersionId" WHERE g."userId" = ${actor.id}::uuid AND g.status = 'ACTIVE' AND g."revokedAt" IS NULL AND g."startsAt" <= ${now} AND g."endsAt" > ${now}`;
    return rows.map(row => row.packageId);
  }

  async assertTrack(actor: GuidanceActor | undefined, trackId: string, options: { purchase?: boolean; write?: boolean } = {}, now = new Date()): Promise<void> {
    const rows = await this.prisma.$queryRaw<AccessTrack[]>`SELECT id, "launchState", "emergencyDisabled" FROM guidance_tracks WHERE id = ${trackId}::uuid AND "deletedAt" IS NULL`;
    if (!rows[0] || !(await this.canTrack(actor, rows[0], !!options.purchase, !!options.write, now))) throw new NotFoundException();
  }

  async assertEnrollment(actor: GuidanceActor | undefined, enrollmentId: string, write: boolean, now = new Date(), management = false): Promise<void> {
    if (actor?.role === 'ADMIN') return;
    const rows = await this.prisma.$queryRaw<AccessEnrollment[]>`SELECT id, "userId", "trackId", "accessOrigin", status::text AS status, "startsAt", "endsAt" FROM guidance_enrollments WHERE id = ${enrollmentId}::uuid`;
    const enrollment = rows[0];
    if (!enrollment || !actor) throw new NotFoundException();
    if (management && actor.role === 'STUDENT' && enrollment.userId === actor.id && enrollment.accessOrigin !== 'INTERNAL_GRANT') {
      const tracks = await this.prisma.$queryRaw<AccessTrack[]>`SELECT id, "launchState", "emergencyDisabled" FROM guidance_tracks WHERE id = ${enrollment.trackId}::uuid AND "deletedAt" IS NULL`;
      if (!tracks[0] || tracks[0].emergencyDisabled) throw new NotFoundException();
      return;
    }
    await this.assertTrack(actor, enrollment.trackId, { write }, now);
    if (actor.role === 'MENTOR') {
      const count = await this.prisma.guidanceMentorAssignment.count({ where: { enrollmentId, status: 'ACTIVE', mentor: { userId: actor.id, status: 'ACTIVE' } } });
      if (!count) throw new NotFoundException();
    } else if (enrollment.userId !== actor.id) throw new NotFoundException();
    if (!(await this.enrollmentCurrent(enrollment, write, now))) throw new NotFoundException();
  }

  private async canTrack(actor: GuidanceActor | undefined, track: AccessTrack, purchase: boolean, write: boolean, now: Date): Promise<boolean> {
    if (actor?.role === 'ADMIN') return true;
    if (track.emergencyDisabled) return false;
    if (purchase) return track.launchState === 'OPEN';
    if (actor?.role === 'MENTOR') {
      return (await this.prisma.guidanceMentorTrack.count({ where: { trackId: track.id, mentor: { userId: actor.id, status: 'ACTIVE' } } })) > 0
        || (await this.prisma.guidanceLabAssignment.count({ where: { trackId: track.id, mentorId: actor.id, revokedAt: null } })) > 0
        || (await this.prisma.networkLabAssignment.count({ where: { trackId: track.id, mentorId: actor.id, revokedAt: null } })) > 0
        || (await this.prisma.guidanceMentorAssignment.count({ where: { status: 'ACTIVE', mentor: { userId: actor.id, status: 'ACTIVE' }, enrollment: { trackId: track.id } } })) > 0;
    }
    if (track.launchState === 'OPEN') return true;
    if (!actor || track.launchState === 'PREPARATION') return false;
    const enrollments = await this.prisma.$queryRaw<AccessEnrollment[]>`SELECT id, "userId", "trackId", "accessOrigin", status::text AS status, "startsAt", "endsAt" FROM guidance_enrollments WHERE "userId" = ${actor.id}::uuid AND "trackId" = ${track.id}::uuid`;
    for (const enrollment of enrollments) if (await this.enrollmentCurrent(enrollment, write, now)) return true;
    return false;
  }

  private async enrollmentCurrent(enrollment: AccessEnrollment, write: boolean, now: Date): Promise<boolean> {
    if (['CANCELLED', 'REFUNDED', 'PENDING_PAYMENT', 'PAUSED'].includes(enrollment.status)) return false;
    if (enrollment.accessOrigin === 'INTERNAL_GRANT') {
      const grants = await this.prisma.$queryRaw<{ startsAt: Date; endsAt: Date }[]>`SELECT "startsAt", "endsAt" FROM guidance_access_grants WHERE "enrollmentId" = ${enrollment.id}::uuid AND "userId" = ${enrollment.userId}::uuid AND "trackId" = ${enrollment.trackId}::uuid AND status = 'ACTIVE' AND "revokedAt" IS NULL`;
      const grant = grants[0];
      return !!grant && grant.startsAt <= now && grant.endsAt > now;
    }
    if (write && ['EXPIRED', 'COMPLETED'].includes(enrollment.status)) return false;
    return !enrollment.endsAt || enrollment.endsAt.getTime() + (write ? 0 : GRACE_MS) > now.getTime();
  }
}
