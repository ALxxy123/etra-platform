/**
 * خيارات اتصال Postgres — مع تحقّقٍ حقيقي من شهادة الخادم متى توفّرت.
 *
 * قاعدة الإنتاج على عنوان عام و`sslmode=no-verify` يقبل **أي** شهادة: الاتصال
 * مشفَّر لكن بلا تأكّد من الطرف الآخر، فمن يعترض الطريق يقرأ الاستعلامات
 * وكلمة المرور. `DATABASE_CA_CERT` (PEM أو base64 منه) يفعّل التحقق.
 *
 * بلا المتغيّر يبقى الاتصال كما كان — تغييرٌ يُسقط الاتصال بالإنتاج لا يُفرض
 * قبل أن تتوفّر شهادة مزوّد القاعدة.
 */
export type DatabaseConnection = {
  connectionString: string | undefined;
  ssl?: { ca: string; rejectUnauthorized: true };
};

const PEM_MARKER = '-----BEGIN CERTIFICATE-----';

/** Optional pg pool bound; URL connection_limit belongs to Prisma's old driver. */
export function databasePoolMax(raw: string | undefined): number | undefined {
  if (!raw?.trim()) return undefined;
  const value = Number(raw);
  if (
    !/^\d+$/.test(raw.trim()) ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 50
  )
    throw new Error('DATABASE_POOL_MAX must be an integer from 1 to 50');
  return value;
}

function readCa(raw: string): string {
  const value = raw.trim();
  if (value.includes(PEM_MARKER))
    return value.endsWith('\n') ? value : `${value}\n`;
  const decoded = Buffer.from(value, 'base64').toString('utf8');
  if (decoded.includes(PEM_MARKER)) return decoded;
  throw new Error('DATABASE_CA_CERT ليست شهادة PEM (ولا base64 منها)');
}

export function databaseConnection(
  url: string | undefined,
  caRaw: string | undefined,
): DatabaseConnection {
  if (!caRaw?.trim()) return { connectionString: url };
  const ca = readCa(caRaw);
  let connectionString = url;
  if (url) {
    const parsed = new URL(url);
    // `sslmode` في الرابط يتقدّم على خيار `ssl` في pg فيُبطل التحقق.
    parsed.searchParams.delete('sslmode');
    connectionString = parsed.toString();
  }
  return { connectionString, ssl: { ca, rejectUnauthorized: true } };
}
