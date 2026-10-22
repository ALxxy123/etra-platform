import { originOf } from './security-headers';

/**
 * `/.well-known/security.txt` (RFC 9116).
 *
 * ⚠️ لا جهة اتصال افتراضية، ولا يُخترع بريد أمني: الملف لا يُقدَّم أصلاً ما لم
 * تُضبط `SECURITY_CONTACT` بقيمة صالحة. ملفٌّ يعد بقناة إفصاح لا يقرؤها أحد أسوأ
 * من غيابه — يُرسل الباحث تقريراً حرجاً إلى صندوق مهجور. فالقرار (أي بريد، ومن
 * يتابعه) للمالك، والكود يضمن فقط أن ما يُقدَّم صالح الصيغة.
 *
 * المتغيّرات:
 * - `SECURITY_CONTACT` (مطلوب): عنوان بريد أو `mailto:` أو `https://` أو `tel:`،
 *   وأكثر من واحد بفواصل. أول واحد هو المفضّل.
 * - `SECURITY_TXT_EXPIRES` (اختياري): تاريخ ISO 8601. إن غاب أو كان ماضياً أو
 *   أبعد من سنة يُحسب تلقائياً (٦ أشهر من الآن) — فالملف لا يتقادم بصمت ما دام
 *   المالك يُبقي الجهة مضبوطة.
 * - `SECURITY_POLICY_URL` (اختياري): رابط سياسة الإفصاح إن نُشرت.
 * - `SECURITY_PREFERRED_LANGUAGES` (اختياري): رموز لغات بفواصل، مثل `ar, en`.
 * - الحقل `Canonical` يُشتقّ من `WEB_ORIGIN` حين يكون HTTPS.
 */

export const SECURITY_TXT_PATH = '/.well-known/security.txt';

/** الحدّ الأقصى الذي يوصي به RFC 9116 لـ`Expires`: أقل من سنة. */
const MAX_VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;
const AUTO_VALIDITY_MS = 182 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const EMAIL = /^[^\s@<>"',;:\\()[\]]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
const PHONE = /^tel:\+[0-9]{6,15}$/;
// حرف تحكّم (ومنه CR/LF) في قيمة يعني حقن حقول في الملف.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** يطبّع قيمة اتصال واحدة إلى URI صالح، أو null إن لم تصلح. */
export function normalizeContact(raw: string): string | null {
  const value = raw.trim();
  if (!value || CONTROL_CHARS.test(value)) return null;

  if (/^mailto:/i.test(value)) {
    const address = value.slice('mailto:'.length);
    return EMAIL.test(address) ? `mailto:${address}` : null;
  }
  if (PHONE.test(value)) return value;
  if (/^https:\/\//i.test(value)) {
    return URL.canParse(value) && new URL(value).protocol === 'https:'
      ? new URL(value).href
      : null;
  }
  return EMAIL.test(value) ? `mailto:${value}` : null;
}

function parseContacts(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((entry) => normalizeContact(entry))
    .filter((entry): entry is string => entry !== null);
}

/** تاريخ ISO صالح ومستقبلي وضمن سنة، وإلا يُحسب تلقائياً. */
export function resolveExpires(raw: string | undefined, now: Date): Date {
  const requested = raw?.trim() ? new Date(raw.trim()) : null;
  if (
    requested &&
    !Number.isNaN(requested.getTime()) &&
    requested.getTime() > now.getTime() &&
    requested.getTime() - now.getTime() <= MAX_VALIDITY_MS
  ) {
    return requested;
  }
  // يُقرَّب لبداية اليوم: يثبت اليوم كله فتصلح الاستجابة للتخزين المؤقت.
  const startOfToday = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  return new Date(startOfToday + AUTO_VALIDITY_MS);
}

/** رابط https صالح فقط، وإلا null. */
function httpsUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value || CONTROL_CHARS.test(value) || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === 'https:' ? url.href : null;
}

function languages(raw: string | undefined): string | null {
  const tags = (raw ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag));
  return tags.length ? tags.join(', ') : null;
}

/**
 * نص الملف، أو `null` حين لا جهة اتصال صالحة (⇒ المسار يعود 404 كما كان).
 */
export function buildSecurityTxt(
  env: NodeJS.ProcessEnv,
  now: Date = new Date(),
): string | null {
  const contacts = parseContacts(env.SECURITY_CONTACT);
  if (contacts.length === 0) return null;

  const webOrigin = originOf(env.WEB_ORIGIN);
  const canonical =
    webOrigin?.startsWith('https://') ? `${webOrigin}${SECURITY_TXT_PATH}` : null;
  const policy = httpsUrl(env.SECURITY_POLICY_URL);
  const preferred = languages(env.SECURITY_PREFERRED_LANGUAGES);

  const lines = [
    ...contacts.map((contact) => `Contact: ${contact}`),
    `Expires: ${resolveExpires(env.SECURITY_TXT_EXPIRES, now).toISOString()}`,
    ...(preferred ? [`Preferred-Languages: ${preferred}`] : []),
    ...(canonical ? [`Canonical: ${canonical}`] : []),
    ...(policy ? [`Policy: ${policy}`] : []),
  ];
  return `${lines.join('\n')}\n`;
}
