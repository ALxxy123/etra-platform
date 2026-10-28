import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import { GUIDANCE_EVIDENCE_DRAFT_FILES_MAX } from '@etra/validators';
import { GuidanceAvailabilityService } from '../core/guidance-availability.service';
import { DRAFT_FILE_TTL_MS, canDownloadEvidence, checkEvidenceFile, safeEvidenceName } from './evidence-file-rules';
import { GUIDANCE_EVIDENCE_FILES_REPOSITORY, type GuidanceEvidenceFilesRepository } from './evidence-files.repository';

export interface EvidenceUpload {
  buffer: Buffer;
  originalname: string;
}

const FILE_ISSUES: Record<string, () => Error> = {
  EMPTY: () => new BadRequestException('أرفق ملف الدليل'),
  TOO_LARGE: () => new PayloadTooLargeException('حجم الملف يجب ألا يتجاوز ١٠ ميغابايت'),
  BAD_TYPE: () => new BadRequestException('الصيغ المقبولة: PDF أو PNG أو JPG أو WEBP'),
};
const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('غير موجود'),
  NOT_ACTIVE: () => new ConflictException('يُرفع ملف الدليل أثناء التشخيص أو بعد اعتماد خطتك'),
  EXPIRED: () => new ConflictException('انتهت مدة اشتراكك — تسليماتك السابقة محفوظة للقراءة'),
  TOO_MANY: () => new ConflictException('لديك ملفات مرفوعة لم تُسلَّم بالحدّ الأقصى — سلّمها أو أزل ما لا تحتاجه'),
  ATTACHED: () => new ConflictException('الملف جزء من تسليم — التسليم لا يُعدَّل بعد إرساله'),
};
const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

/**
 * ملفات الأدلة المرفوعة (§18): خاصّة بالاشتراك ومحفوظة في القاعدة — لا رابط عاماً لها ولا
 * حاوية تخزين. الملف مسودة عند صاحبه حتى يدخل تسليماً ثابتاً؛ عندها يراه مرشده المعيَّن
 * والأدمن، ولا يُعدَّل ولا يُحذف. والمسودة التي لا تُسلَّم خلال يوم تُحذف.
 */
@Injectable()
export class GuidanceEvidenceFilesService {
  private readonly logger = new Logger(GuidanceEvidenceFilesService.name);

  constructor(
    @Inject(GUIDANCE_EVIDENCE_FILES_REPOSITORY) private readonly repo: GuidanceEvidenceFilesRepository,
    private readonly availability: GuidanceAvailabilityService,
  ) {}

  async upload(userId: string, enrollmentId: string, file: EvidenceUpload | undefined) {
    const checked = checkEvidenceFile(file?.buffer);
    if ('issue' in checked) throw FILE_ISSUES[checked.issue]!();
    const data = Uint8Array.from(file!.buffer);
    const result = await this.repo.create({
      userId,
      enrollmentId,
      fileName: safeEvidenceName(file!.originalname ?? '', checked.contentType),
      contentType: checked.contentType,
      // البصمة تدخل لقطة التسليم: ما قُيّم هو هذا الملف بعينه.
      sha256: createHash('sha256').update(data).digest('hex'),
      data,
      maxDrafts: GUIDANCE_EVIDENCE_DRAFT_FILES_MAX,
      now: new Date(),
    });
    if (!result.ok) return refuse(result.reason);
    return result.file;
  }

  async download(user: AuthUser, fileId: string) {
    const file = await this.repo.find(fileId);
    const role = user.role === ROLES.ADMIN ? 'ADMIN' : user.role === ROLES.MENTOR ? 'MENTOR' : 'STUDENT';
    // من لا يحقّ له الملف لا يعرف بوجوده.
    if (!file || !canDownloadEvidence({ id: user.id, role }, file)) throw new NotFoundException('الملف غير موجود');
    return { fileName: file.fileName, contentType: file.contentType, data: file.data };
  }

  async removeDraft(userId: string, fileId: string) {
    const result = await this.repo.removeDraft({ userId, fileId });
    if (!result.ok) return refuse(result.reason);
    return { ok: true };
  }

  /** مسودات لم تدخل تسليماً منذ يوم: ليست أدلة، ولا تبقى في القاعدة. */
  @Cron('0 40 * * * *', { name: 'guidance-evidence-drafts' })
  async tick(): Promise<void> {
    if (!(await this.availability.isAvailable())) return;
    try {
      const purged = await this.purge(new Date());
      if (purged) this.logger.log(`حُذف ${purged} ملف دليل لم يُسلَّم`);
    } catch (error) {
      this.logger.error(`تعذّر تنظيف ملفات الأدلة غير المسلَّمة: ${String(error)}`);
    }
  }

  purge(now: Date): Promise<number> {
    return this.repo.purgeDrafts(new Date(now.getTime() - DRAFT_FILE_TTL_MS));
  }
}
