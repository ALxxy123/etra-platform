import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceAccessService, type GuidanceActor } from './guidance-access.service';
import { GUIDANCE_FEATURE_KEY } from './guidance-feature.decorator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Runs AFTER JWT. Existing services retain their stricter ownership/rubric checks. */
@Injectable()
export class GuidanceAccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly access: GuidanceAccessService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.reflector.getAllAndOverride<boolean>(GUIDANCE_FEATURE_KEY, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<{ user?: GuidanceActor; method: string; originalUrl?: string; url: string; body?: Record<string, unknown>; query?: Record<string, unknown> }>();
    const actor = request.user;
    if (actor?.role === 'ADMIN') return true;
    let decodedPath: string;
    try { decodedPath = decodeURIComponent((request.originalUrl ?? request.url).split('?')[0]!); }
    catch { throw new NotFoundException(); }
    // Express decodes route parameters and matches static paths case-insensitively.
    // Apply the same normalization before resolving an object, otherwise encoded UUIDs bypass this gate.
    const path = decodedPath.toLowerCase().replace(/^\/api(?:\/v1)?\//, '/');
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    const certificateCode = decodedPath.match(/\/certificates\/verify\/([^/]+)$/i)?.[1];
    if (certificateCode) {
      const certificate = await this.prisma.guidanceCertificate.findUnique({ where: { verifyCode: certificateCode.toUpperCase() }, select: { enrollment: { select: { trackId: true } } } });
      if (!certificate) throw new NotFoundException();
      await this.access.assertTrack(actor, certificate.enrollment.trackId);
      return true;
    }
    const direct = path.match(/\/enrollments\/([^/]+)/);
    if (direct && UUID.test(direct[1]!) && /\/(?:subscription-requests|renewals|billing|renew|renewal|subscription)(?:\/|$)/.test(path)) {
      await this.access.assertEnrollment(actor, direct[1]!, write, new Date(), true);
      return true;
    }
    if (!(await this.access.isVisible(actor))) throw new NotFoundException();
    // Catalog services filter their collections, rather than leaking all tracks to one grantee.
    if (/^\/guidance\/(tracks|plans)(?:\/[^/]+)?$/.test(path)) return true;
    if (direct && UUID.test(direct[1]!)) {
      await this.access.assertEnrollment(actor, direct[1]!, write);
      return true;
    }
    const suppliedEnrollmentId = request.body?.enrollmentId ?? request.query?.enrollmentId;
    if (typeof suppliedEnrollmentId === 'string' && UUID.test(suppliedEnrollmentId)) await this.access.assertEnrollment(actor, suppliedEnrollmentId, write);
    const suppliedTrackId = request.body?.trackId ?? request.body?.chosenTrackId ?? request.query?.trackId;
    if (typeof suppliedTrackId === 'string' && UUID.test(suppliedTrackId)) await this.access.assertTrack(actor, suppliedTrackId, { write, purchase: /\/enrollments\/checkout$/.test(path) });
    const objectEnrollment = await this.objectEnrollment(path);
    if (objectEnrollment) {
      await this.access.assertEnrollment(actor, objectEnrollment, write);
      return true;
    }
    const trackId = await this.objectTrack(path, request.body, request.query);
    if (trackId) {
      await this.access.assertTrack(actor, trackId, { write, purchase: /\/enrollments\/checkout$/.test(path) });
    }
    return true;
  }

  private async objectEnrollment(path: string): Promise<string | null> {
    const match = path.match(/\/(evidence-files|plans|sessions|submissions|project-submissions|projects|inquiries|progress|reviews|risk-flags|attempts)\/([0-9a-f-]{36})(?:\/|$)/i);
    if (!match || !UUID.test(match[2]!)) return null;
    const id = match[2]!;
    let row: { enrollmentId: string | null } | null = null;
    switch (match[1]) {
      case 'evidence-files': row = await this.prisma.guidanceEvidenceFile.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'plans': row = await this.prisma.guidancePlan.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'sessions': row = await this.prisma.guidanceSession.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'submissions': case 'project-submissions': row = await this.prisma.guidanceSubmission.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'projects': row = await this.prisma.guidanceProject.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'inquiries': row = await this.prisma.guidanceInquiry.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'progress': row = await this.prisma.guidanceMilestoneProgress.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'risk-flags': row = await this.prisma.guidanceRiskFlag.findUnique({ where: { id }, select: { enrollmentId: true } }); break;
      case 'reviews': {
        if (path.startsWith('/guidance-labs/')) row = await this.prisma.guidanceLabAttempt.findUnique({ where: { id }, select: { enrollmentId: true } });
        else {
          const review = await this.prisma.guidanceReview.findUnique({ where: { id }, select: { submission: { select: { enrollmentId: true } } } });
          row = review?.submission ?? null;
        }
        break;
      }
      case 'attempts':
        if (path.startsWith('/guidance-labs/')) row = await this.prisma.guidanceLabAttempt.findUnique({ where: { id }, select: { enrollmentId: true } });
        break;
    }
    // Unknown objects are rejected by the owning service. A legacy lab cannot bypass the new binding.
    if (match[1] === 'attempts' && path.startsWith('/guidance-labs/') && !row?.enrollmentId) throw new NotFoundException();
    return row?.enrollmentId ?? null;
  }

  private async objectTrack(path: string, body: Record<string, unknown> = {}, query: Record<string, unknown> = {}): Promise<string | null> {
    const versionId = path.match(/\/(?:versions|content-versions)\/([0-9a-f-]{36})(?:\/|$)/i)?.[1];
    if (versionId && UUID.test(versionId)) return (await this.prisma.guidanceTrackVersion.findUnique({ where: { id: versionId }, select: { trackId: true } }))?.trackId ?? null;
    const labId = path.match(/\/labs\/([0-9a-f-]{36})(?:\/|$)/i)?.[1] ?? body.labId;
    if (typeof labId === 'string' && UUID.test(labId) && path.startsWith('/guidance-labs/')) return (await this.prisma.guidanceLabDefinition.findUnique({ where: { id: labId }, select: { trackId: true } }))?.trackId ?? null;
    const attemptId = path.match(/\/assessment-attempts\/([0-9a-f-]{36})(?:\/|$)/i)?.[1];
    if (attemptId && UUID.test(attemptId)) {
      const row = await this.prisma.guidanceAssessmentAttempt.findUnique({ where: { id: attemptId }, select: { chosenTrackId: true, trackVersion: { select: { trackId: true } } } });
      return row?.trackVersion?.trackId ?? row?.chosenTrackId ?? null;
    }
    const pathTrack = path.match(/\/tracks\/([0-9a-f-]{36})(?:\/|$)/i)?.[1];
    const explicit = pathTrack ?? body.trackId ?? body.chosenTrackId ?? query.trackId;
    if (typeof explicit === 'string' && UUID.test(explicit)) return explicit;
    return null;
  }
}
