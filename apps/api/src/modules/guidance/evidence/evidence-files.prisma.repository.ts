import { Injectable } from '@nestjs/common';
import type { GuidanceEvidenceFileRef, GuidanceEvidenceFileType } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { lockEnrollment } from '../journey/journey.prisma.repository';
import type { EvidenceFileContent, Fail, GuidanceEvidenceFilesRepository, UploadFail } from './evidence-files.repository';

@Injectable()
export class GuidanceEvidenceFilesPrismaRepository implements GuidanceEvidenceFilesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: Parameters<GuidanceEvidenceFilesRepository['create']>[0]) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true; file: GuidanceEvidenceFileRef } | Fail<UploadFail>> => {
      const enrollment = await lockEnrollment(tx, input.enrollmentId);
      if (!enrollment || enrollment.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
      // التسليم في التشخيص (التحدي الأساسي) وبعد اعتماد الخطة — وحينها فقط يُرفع له ملف.
      if (enrollment.status !== 'DIAGNOSIS' && enrollment.status !== 'ACTIVE') return { ok: false, reason: 'NOT_ACTIVE' };
      const dates = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: input.enrollmentId }, select: { endsAt: true } });
      if (dates.endsAt && dates.endsAt <= input.now) return { ok: false, reason: 'EXPIRED' };
      // العدّ تحت قفل الاشتراك: رفعٌ متزامن لا يتجاوز سقف المسودات.
      const drafts = await tx.guidanceEvidenceFile.count({ where: { enrollmentId: input.enrollmentId, submissionId: null } });
      if (drafts >= input.maxDrafts) return { ok: false, reason: 'TOO_MANY' };
      const file = await tx.guidanceEvidenceFile.create({
        data: {
          enrollmentId: input.enrollmentId,
          uploadedById: input.userId,
          fileName: input.fileName,
          contentType: input.contentType,
          size: input.data.byteLength,
          sha256: input.sha256,
          data: input.data,
        },
        select: { id: true, fileName: true, contentType: true, size: true, sha256: true },
      });
      return {
        ok: true,
        file: { id: file.id, name: file.fileName, contentType: file.contentType as GuidanceEvidenceFileType, size: file.size, sha256: file.sha256 },
      };
    });
  }

  async find(fileId: string): Promise<EvidenceFileContent | null> {
    const file = await this.prisma.guidanceEvidenceFile.findUnique({
      where: { id: fileId },
      select: {
        fileName: true,
        contentType: true,
        data: true,
        submissionId: true,
        enrollment: {
          select: {
            userId: true,
            assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { userId: true } } } },
          },
        },
      },
    });
    if (!file) return null;
    return {
      fileName: file.fileName,
      contentType: file.contentType,
      data: file.data,
      studentUserId: file.enrollment.userId,
      mentorUserId: file.enrollment.assignments[0]?.mentor.userId ?? null,
      attached: file.submissionId !== null,
    };
  }

  async removeDraft(input: { userId: string; fileId: string }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'ATTACHED'>> => {
      const found = await tx.guidanceEvidenceFile.findUnique({ where: { id: input.fileId }, select: { enrollmentId: true, uploadedById: true } });
      if (!found || found.uploadedById !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
      // قفل الاشتراك أولاً: الحذف لا يسابق تسليماً يربط الملف.
      await lockEnrollment(tx, found.enrollmentId);
      const deleted = await tx.guidanceEvidenceFile.deleteMany({ where: { id: input.fileId, submissionId: null } });
      return deleted.count === 1 ? { ok: true } : { ok: false, reason: 'ATTACHED' };
    });
  }

  async purgeDrafts(before: Date): Promise<number> {
    const result = await this.prisma.guidanceEvidenceFile.deleteMany({ where: { submissionId: null, createdAt: { lt: before } } });
    return result.count;
  }
}
