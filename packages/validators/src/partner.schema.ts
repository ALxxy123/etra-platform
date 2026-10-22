import { z } from 'zod';
import { partialPatch } from './patch.js';

/**
 * نوع علاقة الجهة بالمعسكر. الترتيب هنا ترتيب القائمة في نموذج الأدمن.
 * يطابق `enum PartnershipType` في `schema.prisma`.
 */
export const PARTNERSHIP_TYPES = [
  'PARTNERSHIP',
  'COLLABORATION',
  'SPONSORSHIP',
  'ACCREDITATION',
] as const;
export type PartnershipType = (typeof PARTNERSHIP_TYPES)[number];

/**
 * الصياغة المعروضة لكل نوع — **مصدر واحد** للواجهة ووسوم المشاركة والشهادة.
 * الراعي ليس معتمِداً، فصياغة واحدة للجميع كانت تَعِد بما لا يُعرف.
 */
export const PARTNERSHIP_LABELS: Record<PartnershipType, string> = {
  PARTNERSHIP: 'بالشراكة مع',
  COLLABORATION: 'بالتعاون مع',
  SPONSORSHIP: 'برعاية',
  ACCREDITATION: 'معتمد من',
};

/** اسم النوع نفسه في قائمة الاختيار (لا الصياغة الواصلة). */
export const PARTNERSHIP_TYPE_NAMES: Record<PartnershipType, string> = {
  PARTNERSHIP: 'شراكة',
  COLLABORATION: 'تعاون',
  SPONSORSHIP: 'رعاية',
  ACCREDITATION: 'اعتماد',
};

/** سقف الشركاء في المعسكر الواحد — أكثر منه لا يتّسع له رأس البطاقة. */
export const MAX_BOOTCAMP_PARTNERS = 3;

export const createPartnerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/, 'slug يجب أن يكون أحرف صغيرة وأرقام وشرطات فقط'),
  // `null` يمسح قيمة قائمة — الحقل الغائب يُقرأ «لا تغيّره».
  logoUrl: z.string().url().nullable().optional(),
  websiteUrl: z
    .string()
    .trim()
    .url()
    .refine((value) => /^https?:\/\//i.test(value), 'الرابط يجب أن يبدأ بـ http أو https')
    .nullable()
    .optional(),
  bio: z.string().trim().max(600).nullable().optional(),
  /** نشر صفحته العامة. قرار صريح يُترجَم إلى `publishedAt` على الخادم. */
  published: z.boolean().optional(),
});
export type CreatePartnerInput = z.infer<typeof createPartnerSchema>;

export const updatePartnerSchema = partialPatch(createPartnerSchema);
export type UpdatePartnerInput = z.infer<typeof updatePartnerSchema>;

/** ربط شريك بمعسكر. ترتيب المصفوفة هو ترتيب العرض. */
export const bootcampPartnerLinkSchema = z.object({
  partnerId: z.string().uuid(),
  type: z.enum(PARTNERSHIP_TYPES),
});
export type BootcampPartnerLinkInput = z.infer<typeof bootcampPartnerLinkSchema>;

export const bootcampPartnersSchema = z
  .array(bootcampPartnerLinkSchema)
  .max(MAX_BOOTCAMP_PARTNERS, `لا يتجاوز الشركاء ${MAX_BOOTCAMP_PARTNERS}`)
  .refine(
    (links) => new Set(links.map((link) => link.partnerId)).size === links.length,
    'لا يمكن إضافة الشريك نفسه مرتين',
  );

/**
 * لقطة الشركاء المجمَّدة في الشهادة (`Certificate.partnersSnapshot`). تُقرأ
 * بـ`safeParse`: لقطة تالفة تُعرض بلا شريك لا تُسقط الشهادة.
 */
export const certificatePartnersSnapshotSchema = z
  .array(
    z.object({
      name: z.string().min(1),
      type: z.enum(PARTNERSHIP_TYPES),
      logoUrl: z.string().nullable(),
    }),
  )
  .max(MAX_BOOTCAMP_PARTNERS);
export type CertificatePartnerSnapshot = z.infer<
  typeof certificatePartnersSnapshotSchema
>[number];

/**
 * سطر الشراكة كما يُكتب في الشهادة ووسوم المشاركة:
 * «بالشراكة مع أ و ب» — تُجمع الجهات تحت صياغة أولها نوعاً، وتُفرد صياغة كل
 * نوع مختلف: «بالشراكة مع أ · برعاية ب».
 */
export function partnershipLine(
  partners: ReadonlyArray<{ name: string; type: PartnershipType }>,
): string {
  const groups = new Map<PartnershipType, string[]>();
  for (const partner of partners) {
    const names = groups.get(partner.type) ?? [];
    names.push(partner.name);
    groups.set(partner.type, names);
  }
  return [...groups]
    .map(([type, names]) => `${PARTNERSHIP_LABELS[type]} ${names.join(' و')}`)
    .join(' · ');
}
