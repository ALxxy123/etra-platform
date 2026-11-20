import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { HTML_ATTACHMENT_MAX_BYTES, isHtmlAttachmentName } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceAccessService, type GuidanceActor } from '../core/guidance-access.service';
import { CONTENT_ASSET_MAX_BYTES, CONTENT_ASSET_MAX_PER_VERSION, contentAssetName, contentAssetType, validAssetVisibility } from './content-asset-rules';

type Tx = Prisma.TransactionClient;
export interface ContentAssetRow {
  id: string; versionId: string; milestoneKey: string | null; fileName: string; contentType: string;
  sizeBytes: number; sha256: string; visibility: string; uploadedById: string; createdAt: Date;
}
interface VersionRow { id: string; trackId: string; status: string }
interface Upload { buffer: Buffer; originalname: string }

/** A new draft gets its own byte snapshots; earlier learners keep their original version. */
export async function cloneContentAssetsInTx(tx: Tx, sourceVersionId: string, targetVersionId: string, actorId: string): Promise<void> {
  const count = await tx.$executeRaw`INSERT INTO guidance_content_assets (id, "versionId", "milestoneKey", "fileName", "contentType", "sizeBytes", sha256, data, visibility, "uploadedById", "createdAt")
    SELECT gen_random_uuid(), ${targetVersionId}::uuid, a."milestoneKey", a."fileName", a."contentType", a."sizeBytes", a.sha256, a.data, a.visibility, ${actorId}::uuid, now()
    FROM guidance_content_assets a WHERE a."versionId" = ${sourceVersionId}::uuid
    AND (a."milestoneKey" IS NULL OR EXISTS (SELECT 1 FROM guidance_milestones m WHERE m."versionId" = ${targetVersionId}::uuid AND m.key = a."milestoneKey"))`;
  if (count) await tx.guidanceAudit.create({ data: { actorId, action: 'content.asset.clone', entityType: 'track_version', entityId: targetVersionId, metadata: { sourceVersionId, files: count } } });
}

@Injectable()
export class GuidanceContentAssetsService {
  constructor(private readonly prisma: PrismaService, private readonly access: GuidanceAccessService) {}

  private async author(tx: Tx, actor: GuidanceActor, trackId: string) {
    if (actor.role === 'ADMIN') return;
    if (actor.role !== 'MENTOR' || !(await tx.guidanceMentorTrack.count({ where: { trackId, mentor: { userId: actor.id, status: 'ACTIVE', user: { role: 'MENTOR', status: 'ACTIVE', deletedAt: null } } } }))) throw new NotFoundException();
  }

  async staffList(actor: GuidanceActor, versionId: string) {
    const version = await this.prisma.guidanceTrackVersion.findUnique({ where: { id: versionId }, select: { trackId: true } });
    if (!version) throw new NotFoundException();
    await this.access.assertTrack(actor, version.trackId);
    await this.author(this.prisma, actor, version.trackId);
    return this.prisma.$queryRaw<ContentAssetRow[]>`SELECT id, "versionId", "milestoneKey", "fileName", "contentType", "sizeBytes", sha256, visibility, "uploadedById", "createdAt" FROM guidance_content_assets WHERE "versionId" = ${versionId}::uuid ORDER BY "createdAt", id`;
  }

  async upload(actor: GuidanceActor, versionId: string, file: Upload | undefined, visibility: unknown, milestoneKey?: string) {
    if (!file?.buffer.length) throw new BadRequestException('أرفق ملف المحتوى');
    if (file.buffer.length > CONTENT_ASSET_MAX_BYTES) throw new PayloadTooLargeException('حد الملف ٢٠ ميغابايت');
    if (isHtmlAttachmentName(file.originalname) && file.buffer.length > HTML_ATTACHMENT_MAX_BYTES) throw new PayloadTooLargeException('حد ملف HTML هو ٥ ميغابايت');
    const contentType = contentAssetType(file.buffer, file.originalname);
    if (!contentType) throw new BadRequestException('الصيغ المقبولة HTML بترميز UTF-8 وPDF وPNG وJPG وWEBP وMP4؛ نوع الملف يُتحقق منه من محتواه');
    if (!validAssetVisibility(visibility)) throw new BadRequestException('حدد جمهور الملف: LEARNER أو STAFF');
    if (milestoneKey && (milestoneKey.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(milestoneKey))) throw new BadRequestException('مفتاح المرحلة غير صالح');
    const targetVersion = await this.prisma.guidanceTrackVersion.findUnique({ where: { id: versionId }, select: { trackId: true } });
    if (!targetVersion) throw new NotFoundException();
    await this.access.assertTrack(actor, targetVersion.trackId, { write: true });
    const fileName = contentAssetName(file.originalname, contentType);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const id = randomUUID();
    return this.prisma.$transaction(async tx => {
      // Same version lock as publishing: upload cannot race publication.
      const versions = await tx.$queryRaw<VersionRow[]>`SELECT id, "trackId", status::text AS status FROM guidance_track_versions WHERE id = ${versionId}::uuid FOR UPDATE`;
      const version = versions[0];
      if (!version) throw new NotFoundException();
      await this.author(tx, actor, version.trackId);
      if (!['DRAFT', 'CHANGES_REQUESTED'].includes(version.status)) throw new ConflictException('الملفات ثابتة بعد إرسال إصدار المحتوى للمراجعة؛ أنشئ إصدارًا جديدًا للتعديل');
      if (milestoneKey && !(await tx.guidanceMilestone.count({ where: { key: milestoneKey, versionId } }))) throw new BadRequestException('المرحلة لا تنتمي إلى إصدار المحتوى');
      const counts = await tx.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM guidance_content_assets WHERE "versionId" = ${versionId}::uuid`;
      if (Number(counts[0]?.count ?? 0) >= CONTENT_ASSET_MAX_PER_VERSION) throw new ConflictException('وصل الإصدار إلى حد الملفات؛ أنشئ إصدار محتوى جديدًا أو استخدم محتوى نصيًا');
      await tx.$executeRaw`INSERT INTO guidance_content_assets (id, "versionId", "milestoneKey", "fileName", "contentType", "sizeBytes", sha256, data, visibility, "uploadedById", "createdAt") VALUES (${id}::uuid, ${versionId}::uuid, ${milestoneKey ?? null}, ${fileName}, ${contentType}, ${file.buffer.length}, ${sha256}, ${file.buffer}, ${visibility}, ${actor.id}::uuid, now())`;
      await tx.guidanceAudit.create({ data: { actorId: actor.id, action: 'content.asset.upload', entityType: 'content_asset', entityId: id, metadata: { versionId, milestoneKey: milestoneKey ?? null, visibility, fileName, sizeBytes: file.buffer.length, sha256 } } });
      return { id, versionId, milestoneKey: milestoneKey ?? null, fileName, contentType, sizeBytes: file.buffer.length, sha256, visibility };
    });
  }

  private async studentVersion(actor: GuidanceActor, enrollmentId: string) {
    if (actor.role !== 'STUDENT') throw new NotFoundException();
    await this.access.assertEnrollment(actor, enrollmentId, false);
    const enrollment = await this.prisma.guidanceEnrollment.findFirst({ where: { id: enrollmentId, userId: actor.id }, select: { trackVersionId: true } });
    if (!enrollment) throw new NotFoundException();
    return enrollment.trackVersionId;
  }

  async studentList(actor: GuidanceActor, enrollmentId: string) {
    const versionId = await this.studentVersion(actor, enrollmentId);
    return this.prisma.$queryRaw<ContentAssetRow[]>`SELECT a.id, a."versionId", a."milestoneKey", a."fileName", a."contentType", a."sizeBytes", a.sha256, a.visibility, a."uploadedById", a."createdAt" FROM guidance_content_assets a WHERE a."versionId" = ${versionId}::uuid AND a.visibility = 'LEARNER' AND (a."milestoneKey" IS NULL OR EXISTS (SELECT 1 FROM guidance_milestone_progress p JOIN guidance_milestones m ON m.id = p."milestoneId" WHERE p."enrollmentId" = ${enrollmentId}::uuid AND m.key = a."milestoneKey" AND m."versionId" = a."versionId" AND p."inPlan" = true AND p.status <> 'LOCKED')) ORDER BY a."createdAt", a.id`;
  }

  async download(actor: GuidanceActor, id: string, enrollmentId?: string) {
    const rows = await this.prisma.$queryRaw<(ContentAssetRow & { data: Uint8Array })[]>`SELECT * FROM guidance_content_assets WHERE id = ${id}::uuid`;
    const asset = rows[0];
    if (!asset) throw new NotFoundException();
    if (actor.role === 'STUDENT') {
      if (!enrollmentId || asset.visibility !== 'LEARNER') throw new NotFoundException();
      const versionId = await this.studentVersion(actor, enrollmentId);
      if (versionId !== asset.versionId) throw new NotFoundException();
      if (asset.milestoneKey && !(await this.prisma.guidanceMilestoneProgress.count({ where: { enrollmentId, milestone: { key: asset.milestoneKey, versionId: asset.versionId }, inPlan: true, status: { not: 'LOCKED' } } }))) throw new NotFoundException();
    } else {
      const version = await this.prisma.guidanceTrackVersion.findUnique({ where: { id: asset.versionId }, select: { trackId: true } });
      if (!version) throw new NotFoundException();
      await this.access.assertTrack(actor, version.trackId);
      await this.author(this.prisma, actor, version.trackId);
    }
    // Bytes never have a public URL or a reusable bearer ticket. Every read checks live access.
    return asset;
  }
}
