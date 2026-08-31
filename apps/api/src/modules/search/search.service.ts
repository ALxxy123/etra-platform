import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma/prisma.service';

interface MeiliSearchResponse {
  hits: Array<Record<string, unknown>>;
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  /** بحث في الدورات: عبر Meilisearch إن وُجد، وإلا fallback لقاعدة البيانات */
  async searchCourses(query: string): Promise<{
    source: 'meilisearch' | 'database';
    results: unknown[];
  }> {
    const host = this.config.get<string>('MEILI_HOST');
    const key = this.config.get<string>('MEILI_MASTER_KEY');

    if (host) {
      try {
        const res = await fetch(`${host}/indexes/courses/search`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(key ? { Authorization: `Bearer ${key}` } : {}),
          },
          body: JSON.stringify({ q: query, limit: 20 }),
        });
        if (res.ok) {
          const data = (await res.json()) as MeiliSearchResponse;
          return { source: 'meilisearch', results: data.hits };
        }
        this.logger.warn(`Meilisearch returned ${res.status}, fallback to DB`);
      } catch (err) {
        this.logger.warn(
          `Meilisearch unreachable, fallback to DB: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    const results = await this.prisma.course.findMany({
      where: {
        status: 'PUBLISHED',
        deletedAt: null,
        OR: [
          { title: { contains: query, mode: 'insensitive' } },
          { shortDescription: { contains: query, mode: 'insensitive' } },
        ],
      },
      take: 20,
      select: {
        id: true,
        title: true,
        slug: true,
        thumbnailUrl: true,
        price: true,
        // السعر قبل الخصم: بدونه تعرض نتيجة البحث السعر المخفَّض وحده
        // فيبدو سعراً كاملاً — بخلاف البطاقة نفسها في المتجر.
        compareAtPrice: true,
        isFree: true,
      },
    });
    return { source: 'database', results };
  }

  /** فهرسة دورة في Meilisearch (تُستدعى عند النشر) */
  async indexCourse(course: {
    id: string;
    title: string;
    slug: string;
  }): Promise<void> {
    const host = this.config.get<string>('MEILI_HOST');
    const key = this.config.get<string>('MEILI_MASTER_KEY');
    if (!host) return;
    try {
      await fetch(`${host}/indexes/courses/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
        },
        body: JSON.stringify([course]),
      });
    } catch (err) {
      this.logger.warn(
        `Course indexing failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
