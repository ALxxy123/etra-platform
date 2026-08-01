import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';

/** مفتاح التخزين في جدول الإعدادات — قائمة نصّية واحدة تكفي لهذا الحجم. */
const SETTING_KEY = 'moderation.bannedWords';
const CACHE_TTL_MS = 60_000;
const MAX_WORDS = 500;

/**
 * فلترة الكلمات المحظورة في المحتوى الذي يكتبه المستخدمون (تعليقات المدونة).
 * القائمة في جدول الإعدادات لا في الكود: المشرف يعدّلها بلا نشر جديد.
 */
@Injectable()
export class ModerationService {
  private readonly logger = new Logger(ModerationService.name);
  private cache: string[] | null = null;
  private cachedAt = 0;

  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<string[]> {
    if (this.cache && Date.now() - this.cachedAt < CACHE_TTL_MS) {
      return this.cache;
    }
    const row = await this.prisma.setting.findUnique({
      where: { key: SETTING_KEY },
    });
    const value = Array.isArray(row?.value)
      ? (row.value as unknown[]).filter(
          (item): item is string => typeof item === 'string',
        )
      : [];
    this.cache = value;
    this.cachedAt = Date.now();
    return value;
  }

  /** يحفظ القائمة بعد تطبيع الحالة وإزالة التكرار والفراغات. */
  async replace(words: string[]): Promise<string[]> {
    const normalized = [
      ...new Set(
        words
          .map((word) => word.trim().toLowerCase())
          .filter((word) => word.length >= 2),
      ),
    ].slice(0, MAX_WORDS);

    await this.prisma.setting.upsert({
      where: { key: SETTING_KEY },
      create: { key: SETTING_KEY, value: normalized, group: 'moderation' },
      update: { value: normalized },
    });
    this.cache = null;
    this.cachedAt = 0;
    this.logger.log(`حُدّثت قائمة الكلمات المحظورة (${normalized.length} كلمة)`);
    return normalized;
  }

  /**
   * أول كلمة محظورة في النص، أو null. المطابقة على النص بحالة موحّدة
   * وبعد تجريد التشكيل والمدّ العربي، فالتحايل بالتشكيل لا يمرّ.
   */
  async findBanned(text: string): Promise<string | null> {
    const words = await this.list();
    if (words.length === 0) return null;

    const haystack = normalizeArabic(text);
    return words.find((word) => haystack.includes(normalizeArabic(word))) ?? null;
  }
}

/** توحيد الهمزات والتاء المربوطة وحذف التشكيل والتطويل. */
function normalizeArabic(value: string): string {
  return value
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}
