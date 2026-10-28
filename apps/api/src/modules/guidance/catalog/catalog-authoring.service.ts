import { Injectable, NotFoundException } from '@nestjs/common';
import type { GuidanceVersionContentInput } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceCatalogService } from './catalog.service';

@Injectable()
export class GuidanceCatalogAuthoringService {
  constructor(private readonly prisma: PrismaService, private readonly catalog: GuidanceCatalogService) {}

  private scope(userId: string) {
    return { deletedAt: null, mentors: { some: { mentor: { userId, status: 'ACTIVE' as const, user: { role: 'MENTOR' as const, status: 'ACTIVE' as const, deletedAt: null } } } } };
  }

  async tracks(userId: string) {
    const ids = await this.prisma.guidanceTrack.findMany({ where: this.scope(userId), select: { id: true } });
    const tracks = await this.catalog.listTracks();
    return tracks.filter((track) => ids.some((id) => id.id === track.id));
  }

  async assertTrack(userId: string, trackId: string) {
    const track = await this.prisma.guidanceTrack.findFirst({ where: { id: trackId, ...this.scope(userId) }, select: { id: true } });
    if (!track) throw new NotFoundException('المسار غير موجود');
  }

  private async assertVersion(userId: string, versionId: string) {
    const version = await this.prisma.guidanceTrackVersion.findUnique({ where: { id: versionId }, select: { trackId: true } });
    if (!version) throw new NotFoundException('الإصدار غير موجود');
    await this.assertTrack(userId, version.trackId);
  }

  async version(userId: string, versionId: string) {
    await this.assertVersion(userId, versionId);
    return this.catalog.getVersion(versionId);
  }

  async skills(userId: string) {
    // Skills are shared names/IDs, never assessment answers or other track drafts.
    const assigned = await this.prisma.guidanceTrack.count({ where: this.scope(userId) });
    if (!assigned) throw new NotFoundException('لا توجد مسارات مسندة');
    return this.catalog.listSkills();
  }

  async createVersion(userId: string, trackId: string) {
    await this.assertTrack(userId, trackId);
    return this.catalog.createNextVersion(trackId, userId, true);
  }

  async save(userId: string, versionId: string, input: GuidanceVersionContentInput) {
    await this.assertVersion(userId, versionId);
    return this.catalog.saveContent(versionId, input, userId, true);
  }

  async submit(userId: string, versionId: string) {
    await this.assertVersion(userId, versionId);
    return this.catalog.transition(versionId, { action: 'SUBMIT' }, userId, true);
  }
}
