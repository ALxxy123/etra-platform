import type { MailMessage } from '../mail/mail.service';
import {
  MAIL_THEME,
  button,
  escapeHtml,
  layout,
  riyadhDateTime,
  siteLink,
} from '../mail/mail.templates';

const { BRAND, INK, MUTED, BORDER, FONT } = MAIL_THEME;

/** ما يُبنى منه بريد الإعلان — لقطة من الإعلان المخزَّن. */
export type AnnouncementEmailContent = {
  id: string;
  title: string;
  body: string;
  emailSubject?: string | null;
  preheader?: string | null;
  imageUrls: string[];
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  personalize: boolean;
};

/**
 * بطاقة المعسكر المروَّج — تُقرأ من القاعدة **لحظة الإرسال**.
 *
 * كل حقل مجهول يبقى `null` ويختفي من البطاقة: لا «مقاعد محدودة» لمعسكر بلا
 * حدّ، ولا تاريخ بدء مُخترَع. البريد التسويقي يَعِد، والوعد يجب أن يصدق.
 */
export type FeaturedBootcampCard = {
  title: string;
  slug: string;
  coverUrl: string | null;
  shortDescription: string | null;
  startsAt: Date | null;
  mentorName: string | null;
  isFree: boolean;
  price: number;
  compareAtPrice: number | null;
  /** `null` = بلا حدّ للمقاعد */
  seatsLeft: number | null;
  enrollmentOpen: boolean;
};

/**
 * رابط داخل المنصة مع وسوم الحملة.
 *
 * `siteLink` أولاً: أي نطاق آخر يسقط إلى الرئيسية — الإعلان مخزَّن يكتبه
 * الأدمن، ولا يصير بريدنا بوابة تصيّد لو سُرق حسابه. ثم UTM ليُعرف في
 * التحليلات أي إعلان جلب الزيارة (SNDR لا يرسل أحداث نقر).
 */
export function trackedLink(input: string | undefined | null, campaignId: string): string {
  const url = new URL(siteLink(input ?? undefined, '/'));
  url.searchParams.set('utm_source', 'email');
  url.searchParams.set('utm_medium', 'announcement');
  url.searchParams.set('utm_campaign', campaignId);
  return url.toString();
}

/**
 * نصّ الإعلان إلى HTML — بعد `escapeHtml` دائماً، فلا HTML خام من الأدمن.
 *
 * - سطر فارغ يفصل الفقرات، وسطر جديد داخل الفقرة `<br>`.
 * - كتلة كل أسطرها تبدأ بـ`- ` أو `• ` تصير قائمة نقطية.
 * - `**نص**` عريض — أبسط تنسيق يحتاجه إعلان تسويقي ويفهمه الأدمن.
 */
export function formatAnnouncementBody(body: string): string {
  const inline = (text: string) =>
    escapeHtml(text).replace(
      /\*\*(.+?)\*\*/g,
      `<strong style="color:${INK};font-weight:700">$1</strong>`,
    );

  return body
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
      if (!lines.length) return '';
      const bullet = /^[-•]\s+/;
      if (lines.every((line) => bullet.test(line))) {
        const items = lines
          .map(
            (line) =>
              `<li style="margin:0 0 8px;padding:0">${inline(line.replace(bullet, ''))}</li>`,
          )
          .join('');
        return `<ul style="margin:0 0 16px;padding:0 22px 0 0">${items}</ul>`;
      }
      return `<p style="margin:0 0 16px">${lines.map(inline).join('<br />')}</p>`;
    })
    .join('');
}

/** «مرحباً أحمد،» — الاسم الأول وحده؛ الاسم الرباعي في تحية يبدو آلياً. */
export function greetingName(fullName: string | null | undefined): string | null {
  const first = fullName?.trim().split(/\s+/)[0];
  return first ? first : null;
}

function formatPrice(value: number): string {
  return `${value.toLocaleString('ar-SA', { maximumFractionDigits: 2 })} ريال`;
}

function contentImage(url: string, alt: string): string {
  // 536 = 600 ناقص حشو الجانبين. الصفة لا CSS وحده — انظر `heroRow`.
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px">
      <tr><td style="font-size:0;line-height:0">
        <img src="${escapeHtml(url)}" width="536" alt="${escapeHtml(alt)}"
             style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:12px" />
      </td></tr>
    </table>`;
}

function bootcampCard(card: FeaturedBootcampCard, campaignId: string): string {
  const href = trackedLink(`/bootcamps/${encodeURIComponent(card.slug)}`, campaignId);
  const meta: string[] = [];
  const starts = riyadhDateTime(card.startsAt);
  if (starts) meta.push(`<strong style="color:${INK}">يبدأ:</strong> ${escapeHtml(starts)}`);
  if (card.mentorName) {
    meta.push(`<strong style="color:${INK}">المرشد:</strong> ${escapeHtml(card.mentorName)}`);
  }

  const price = card.isFree
    ? `<span style="font-size:20px;font-weight:700;color:${BRAND}">مجاني</span>`
    : `<span style="font-size:20px;font-weight:700;color:${BRAND}">${escapeHtml(formatPrice(card.price))}</span>${
        card.compareAtPrice && card.compareAtPrice > card.price
          ? ` <span style="font-size:14px;color:${MUTED};text-decoration:line-through">${escapeHtml(formatPrice(card.compareAtPrice))}</span>`
          : ''
      }`;

  // المقاعد تُذكر حين تكون حقيقية ومحدودة فعلاً — «تبقّى ٤٠٠ مقعد» ليست ندرة.
  const seats =
    !card.enrollmentOpen
      ? `<span style="color:#b42318;font-weight:700">التسجيل مغلق حالياً</span>`
      : card.seatsLeft !== null && card.seatsLeft <= 20
        ? `<span style="color:#b42318;font-weight:700">تبقّى ${escapeHtml(card.seatsLeft.toLocaleString('ar-SA'))} ${card.seatsLeft === 1 ? 'مقعد واحد' : 'مقاعد'}</span>`
        : '';

  const cover = card.coverUrl
    ? `<tr><td style="font-size:0;line-height:0">
         <a href="${escapeHtml(href)}" style="text-decoration:none;border:0">
           <img src="${escapeHtml(card.coverUrl)}" width="534" alt="${escapeHtml(card.title)}"
                style="display:block;width:100%;max-width:534px;height:auto;border:0" />
         </a>
       </td></tr>`
    : '';

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
         style="margin:8px 0 22px;border:1px solid ${BORDER};border-radius:14px;overflow:hidden;background:#ffffff">
      ${cover}
      <tr><td style="padding:20px 22px 22px">
        <div style="display:inline-block;margin:0 0 10px;padding:3px 12px;border-radius:999px;background:#f1edfd;color:${BRAND};font-size:12px;font-weight:700">معسكر إترا</div>
        <h2 style="margin:0 0 8px;font-family:${FONT};font-size:19px;line-height:1.5;font-weight:700;color:${INK}">
          <a href="${escapeHtml(href)}" style="color:${INK};text-decoration:none">${escapeHtml(card.title)}</a>
        </h2>
        ${card.shortDescription ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.9;color:${MUTED}">${escapeHtml(card.shortDescription)}</p>` : ''}
        ${meta.length ? `<p style="margin:0 0 12px;font-size:14px;line-height:2;color:${MUTED}">${meta.join('<br />')}</p>` : ''}
        <p style="margin:0">${price}${seats ? `&nbsp;&nbsp;·&nbsp;&nbsp;${seats}` : ''}</p>
        ${button(href, card.enrollmentOpen ? 'سجّل الآن' : 'تفاصيل المعسكر')}
      </td></tr>
    </table>`;
}

/**
 * بريد الإعلان — **مصدر واحد** للتجربة والمعاينة والبثّ: ما يراه الأدمن في
 * التجربة هو ما يصل الناس حرفياً.
 */
export function announcementEmail(params: {
  to: string;
  content: AnnouncementEmailContent;
  recipientName?: string | null;
  bootcamp?: FeaturedBootcampCard | null;
  webOrigin?: string;
  /** رابط موقّع لإيقاف بريد الإعلانات — من تفضيلات البريد */
  unsubscribeUrl?: string;
  /** رسالة تجربة: الموضوع يبدأ بـ«[تجربة]» فلا تُخلط برسالة حقيقية. */
  test?: boolean;
}): MailMessage {
  const { content } = params;
  const [hero, ...moreImages] = content.imageUrls;
  const cta =
    content.ctaLabel && content.ctaUrl
      ? { label: content.ctaLabel, href: trackedLink(content.ctaUrl, content.id) }
      : null;
  const name = content.personalize ? greetingName(params.recipientName) : null;

  const greeting = name
    ? `<p style="margin:0 0 14px;font-weight:700">مرحباً ${escapeHtml(name)}،</p>`
    : '';
  const images = moreImages.map((url) => contentImage(url, content.title)).join('');
  const card = params.bootcamp ? bootcampCard(params.bootcamp, content.id) : '';

  const stop = params.unsubscribeUrl
    ? ` · <a href="${escapeHtml(params.unsubscribeUrl)}" style="color:${BRAND}">إيقاف بريد الإعلانات</a>`
    : '';
  const footer = params.webOrigin
    ? `<p style="margin:22px 0 0;color:${MUTED};font-size:13px">تصلك هذه الرسالة لأنك عضو في منصة إترا — ${escapeHtml(params.webOrigin)}${stop}</p>`
    : '';

  // أول سطر من الإعلان يصلح معاينةً في صندوق الوارد — أفضل من تكرار العنوان
  const preheader =
    content.preheader?.trim() ||
    content.body.split('\n').find((line) => line.trim())?.trim().replace(/\*\*/g, '');

  const subject = content.emailSubject?.trim() || content.title;
  const bodyHtml = [
    greeting,
    formatAnnouncementBody(content.body),
    images,
    card,
    cta ? button(cta.href, cta.label) : '',
    footer,
  ].join('');

  return {
    to: params.to,
    subject: params.test ? `[تجربة] ${subject}` : subject,
    html: layout(content.title, bodyHtml, preheader, {
      hero: hero ? { url: hero, alt: content.title, href: cta?.href } : undefined,
    }),
    text: [
      ...(name ? [`مرحباً ${name}،`] : []),
      content.title,
      content.body.replace(/\*\*/g, ''),
      ...(params.bootcamp
        ? [
            `${params.bootcamp.title}: ${trackedLink(`/bootcamps/${encodeURIComponent(params.bootcamp.slug)}`, content.id)}`,
          ]
        : []),
      ...(cta ? [`${cta.label}: ${cta.href}`] : []),
      ...(params.unsubscribeUrl ? [`إيقاف بريد الإعلانات: ${params.unsubscribeUrl}`] : []),
    ].join('\n\n'),
  };
}
