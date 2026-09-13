import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Partner } from '@prisma/client';
import type { CreatePartnerInput, UpdatePartnerInput } from '@etra/validators';
import { BootcampsService, type BootcampView } from '../courses/bootcamps.service';
import {
  PARTNERS_REPOSITORY,
  type IPartnersRepository,
  type PartnerWithUsage,
  type PublicPartnerListItem,
} from './partners.repository';

/** صفحة الشريك العامة: الجهة ومعسكراتها المنشورة. */
export interface PublicPartnerPage {
  partner: Pick<Partner, 'id' | 'slug' | 'name' | 'logoUrl' | 'websiteUrl' | 'bio'>;
  bootcamps: BootcampView[];
}

@Injectable()
export class PartnersService {
  constructor(
    @Inject(PARTNERS_REPOSITORY)
    private readonly partners: IPartnersRepository,
    private readonly bootcamps: BootcampsService,
  ) {}

  listAll(): Promise<PartnerWithUsage[]> {
    return this.partners.listAll();
  }

  /** قائمة الشركاء العامة — صفحة «شركاء إترا» وشريط الرئيسية. */
  listPublished(): Promise<PublicPartnerListItem[]> {
    return this.partners.listPublished();
  }

  async create(input: CreatePartnerInput): Promise<Partner> {
    const { published, ...rest } = input;
    if (await this.partners.findBySlug(rest.slug)) {
      throw new ConflictException('الـ slug مستخدم مسبقاً');
    }
    return this.guardSlug(() =>
      this.partners.create({
        ...rest,
        publishedAt: published ? new Date() : null,
      }),
    );
  }

  async update(id: string, input: UpdatePartnerInput): Promise<Partner> {
    const current = await this.getOrThrow(id);
    const { published, ...rest } = input;
    if (rest.slug && rest.slug !== current.slug) {
      const clash = await this.partners.findBySlug(rest.slug);
      if (clash && clash.id !== id) {
        throw new ConflictException('الـ slug مستخدم مسبقاً');
      }
    }
    return this.guardSlug(() =>
      this.partners.update(id, {
        ...rest,
        // تاريخ النشر الأول يُحفظ: إعادة إرسال `published: true` لا تقدّمه.
        ...(published === undefined
          ? {}
          : { publishedAt: published ? (current.publishedAt ?? new Date()) : null }),
      }),
    );
  }

  /**
   * الأرشفة لا تفكّ المعسكرات المرتبطة: ما قُدِّم بالشراكة يبقى كذلك في
   * صفحته. تُخفي الشريك من الاختيار الجديد ومن صفحته العامة فقط.
   */
  async archive(id: string): Promise<Partner> {
    const current = await this.getOrThrow(id);
    if (current.archivedAt) return current;
    return this.partners.update(id, { archivedAt: new Date() });
  }

  async unarchive(id: string): Promise<Partner> {
    await this.getOrThrow(id);
    return this.partners.update(id, { archivedAt: null });
  }

  /** الصفحة العامة: المنشور غير المؤرشف وحده، ومعسكراته المنشورة. */
  async getPublicPage(slug: string): Promise<PublicPartnerPage> {
    const partner = await this.partners.findBySlug(slug);
    if (!partner || !partner.publishedAt || partner.archivedAt) {
      throw new NotFoundException('الشريك غير موجود');
    }
    const bootcamps = await this.bootcamps.listPublished({ partnerId: partner.id });
    return {
      partner: {
        id: partner.id,
        slug: partner.slug,
        name: partner.name,
        logoUrl: partner.logoUrl,
        websiteUrl: partner.websiteUrl,
        bio: partner.bio,
      },
      bootcamps,
    };
  }

  private async getOrThrow(id: string): Promise<Partner> {
    const partner = await this.partners.findById(id);
    if (!partner) throw new NotFoundException('الشريك غير موجود');
    return partner;
  }

  /** «افحص ثم أدرج» ليس ذرّياً — القيد الفريد يحسم السباق فنحوّله إلى 409. */
  private async guardSlug<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('الـ slug مستخدم مسبقاً');
      }
      throw error;
    }
  }
}
