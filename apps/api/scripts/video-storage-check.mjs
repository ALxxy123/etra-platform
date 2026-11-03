#!/usr/bin/env node
// فحص حاوية المقاطع الحقيقية (CranL Storage) بعد ضبط مفاتيحها — بلا لمس القاعدة.
//
//   node apps/api/scripts/video-storage-check.mjs                 # فحص فقط
//   node apps/api/scripts/video-storage-check.mjs --apply-cors    # + ضبط CORS للحاوية
//
// يقرأ VIDEO_S3_* من البيئة (أو من apps/api/.env إن وُجد)، و WEB_ORIGIN للأصول
// المسموحة (مثل https://etra.sa,https://www.etra.sa)، و VIDEO_CDN_URL اختيارياً
// للتأكّد من أن نطاق CDN **لا** يقدّم الملفات بلا توقيع.
//
// كل ما يكتبه تحت videos/_smoke/<uuid>/ ويحذفه في النهاية. لا يطبع مفتاحاً ولا رابطاً موقّعاً.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetBucketCorsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const here = dirname(fileURLToPath(import.meta.url));
const envFile = join(here, '..', '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/.exec(line);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

const env = (key) => process.env[key]?.trim() || undefined;
const config = {
  endpoint: env('VIDEO_S3_ENDPOINT'),
  bucket: env('VIDEO_S3_BUCKET'),
  region: env('VIDEO_S3_REGION') ?? 'auto',
  accessKeyId: env('VIDEO_S3_ACCESS_KEY_ID'),
  secretAccessKey: env('VIDEO_S3_SECRET_ACCESS_KEY'),
};
const origins = (env('WEB_ORIGIN') ?? 'https://etra.sa')
  .split(',')
  .concat((env('EXTRA_CORS_ORIGINS') ?? '').split(','))
  .map((o) => o.trim())
  .filter(Boolean);
const applyCors = process.argv.includes('--apply-cors');

let failures = 0;
const ok = (msg) => console.log(`✔ ${msg}`);
const bad = (msg) => {
  failures += 1;
  console.log(`✖ ${msg}`);
};
const warn = (msg) => console.log(`! ${msg}`);

const missing = Object.entries(config).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.log(`✖ ناقص: ${missing.join(', ')} — اضبط VIDEO_S3_* أولاً.`);
  process.exit(1);
}

const s3 = new S3Client({
  region: config.region,
  endpoint: config.endpoint,
  forcePathStyle: env('VIDEO_S3_FORCE_PATH_STYLE') !== 'false',
  credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});
const prefix = `videos/_smoke/${randomUUID()}/`;

async function step(name, fn) {
  try {
    const value = await fn();
    ok(name);
    return value;
  } catch (error) {
    bad(`${name}: ${error?.name ?? 'Error'} ${String(error?.message ?? '').slice(0, 160)}`);
    return undefined;
  }
}

try {
  await step(`الوصول إلى الحاوية ${config.bucket}`, () => s3.send(new HeadBucketCommand({ Bucket: config.bucket })));

  if (applyCors) {
    await step(`ضبط CORS (${origins.join('، ')})`, () =>
      s3.send(
        new PutBucketCorsCommand({
          Bucket: config.bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: origins,
                AllowedMethods: ['GET', 'HEAD', 'PUT'],
                AllowedHeaders: ['content-type', 'range'],
                ExposeHeaders: ['etag', 'content-length', 'content-range'],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      ),
    );
  }
  const cors = await s3.send(new GetBucketCorsCommand({ Bucket: config.bucket })).catch((e) => e);
  if (cors?.CORSRules) {
    const allowed = cors.CORSRules.flatMap((r) => r.AllowedOrigins ?? []);
    const methods = new Set(cors.CORSRules.flatMap((r) => r.AllowedMethods ?? []));
    const covers = origins.every((o) => allowed.includes(o) || allowed.includes('*'));
    if (covers && methods.has('PUT') && methods.has('GET')) ok(`CORS يغطّي ${origins.join('، ')} لـ GET/PUT`);
    else bad(`CORS لا يغطّي ${origins.join('، ')} لـ GET وPUT — شغّل بـ --apply-cors أو اضبطه من لوحة CranL`);
  } else {
    warn(`تعذّرت قراءة CORS (${cors?.name ?? 'Error'}) — مفتاح بلا صلاحية إدارة؟ تحقّق من اللوحة؛ الفحص العملي أدناه هو الحكم.`);
  }

  const key = `${prefix}probe.txt`;
  await step('رفع كائن اختبار', () =>
    s3.send(new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: 'etra-video-smoke', ContentType: 'text/plain' })),
  );
  const head = await step('قراءة بياناته (HEAD)', () => s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key })));
  if (head && head.ContentLength !== 16) bad(`الحجم ${head.ContentLength} لا 16`);

  const getUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: config.bucket, Key: key }), { expiresIn: 120 });
  const fetched = await fetch(getUrl, { headers: { Origin: origins[0] } }).catch((e) => e);
  if (fetched?.ok && (await fetched.text()) === 'etra-video-smoke') ok('رابط القراءة الموقّع يعمل على واجهة S3');
  else bad(`رابط القراءة الموقّع فشل (${fetched?.status ?? fetched?.name})`);
  const acao = fetched?.headers?.get?.('access-control-allow-origin');
  if (acao === origins[0] || acao === '*') ok(`GET يعيد Access-Control-Allow-Origin لـ ${origins[0]} (hls.js يحتاجه)`);
  else bad(`GET بلا Access-Control-Allow-Origin لـ ${origins[0]} — المشغّل سيفشل في جلب الأجزاء`);

  const unsigned = await fetch(`${config.endpoint.replace(/\/+$/, '')}/${config.bucket}/${key}`).catch((e) => e);
  if (unsigned?.status === 400 || unsigned?.status === 401 || unsigned?.status === 403) ok('القراءة بلا توقيع مرفوضة على واجهة S3');
  else bad(`القراءة بلا توقيع أعادت ${unsigned?.status ?? unsigned?.name} — الحاوية ليست خاصة؟`);

  const cdn = env('VIDEO_CDN_URL');
  if (cdn) {
    const viaCdn = await fetch(`${cdn.replace(/\/+$/, '')}/${key}`).catch((e) => e);
    if (viaCdn?.ok) bad(`نطاق CDN ${cdn} يقدّم الملف بلا توقيع — الحاوية مكشوفة للعامة! أوقف CDN أو اجعل الحاوية Private`);
    else ok(`نطاق CDN لا يقدّم الملفات بلا توقيع (${viaCdn?.status ?? viaCdn?.name})`);
  } else {
    warn('VIDEO_CDN_URL غير مضبوط — لم يُفحص نطاق CDN (مثلاً https://storage-etra-videos.cranl.net)');
  }

  // رفع متعدّد بالمسار نفسه الذي يسلكه متصفّح المرشد: رابط جزء موقّع ثم PUT.
  const mkey = `${prefix}multipart`;
  const create = await step('بدء رفع متعدّد', () =>
    s3.send(new CreateMultipartUploadCommand({ Bucket: config.bucket, Key: mkey, ContentType: 'application/octet-stream' })),
  );
  if (create?.UploadId) {
    const body = Buffer.alloc(5 * 1024 * 1024 + 7, 1);
    const partUrl = await getSignedUrl(
      s3,
      new UploadPartCommand({ Bucket: config.bucket, Key: mkey, UploadId: create.UploadId, PartNumber: 1, ContentLength: body.length }),
      { expiresIn: 300, signableHeaders: new Set(['content-length']) },
    );
    const preflight = await fetch(partUrl, {
      method: 'OPTIONS',
      headers: { Origin: origins[0], 'Access-Control-Request-Method': 'PUT' },
    }).catch((e) => e);
    if (preflight?.headers?.get?.('access-control-allow-origin')) ok('طلب CORS التمهيدي لـ PUT مقبول');
    else bad(`طلب CORS التمهيدي لـ PUT مرفوض (${preflight?.status ?? preflight?.name}) — المتصفّح لن يرفع الأجزاء`);
    const put = await fetch(partUrl, { method: 'PUT', body, headers: { Origin: origins[0] } }).catch((e) => e);
    if (put?.ok) ok('رفع جزء برابطه الموقّع');
    else bad(`رفع الجزء فشل (${put?.status ?? put?.name})`);
    const tooBig = await fetch(partUrl, { method: 'PUT', body: Buffer.alloc(body.length + 1024, 2) }).catch((e) => e);
    if (tooBig?.ok) bad('رابط الجزء قبل حجماً أكبر ممّا وُقّع له — الحجم ليس جزءاً من التوقيع');
    else ok('رابط الجزء يرفض حجماً غير الموقَّع');
    const parts = await step('قراءة الأجزاء الواصلة (ListParts)', () =>
      s3.send(new ListPartsCommand({ Bucket: config.bucket, Key: mkey, UploadId: create.UploadId })),
    );
    if (parts?.Parts?.length === 1) {
      await step('إكمال الرفع المتعدّد', () =>
        s3.send(
          new CompleteMultipartUploadCommand({
            Bucket: config.bucket,
            Key: mkey,
            UploadId: create.UploadId,
            MultipartUpload: { Parts: parts.Parts.map((p) => ({ PartNumber: p.PartNumber, ETag: p.ETag })) },
          }),
        ),
      );
      const done = await s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: mkey })).catch(() => null);
      if (done?.ContentLength === body.length) ok('الملف المكتمل بحجمه الصحيح');
      else bad(`الملف المكتمل بحجم ${done?.ContentLength}`);
    }
  }
} finally {
  const listed = await s3.send(new ListObjectsV2Command({ Bucket: config.bucket, Prefix: prefix })).catch(() => null);
  const keys = (listed?.Contents ?? []).map((o) => ({ Key: o.Key }));
  if (keys.length) {
    await s3.send(new DeleteObjectsCommand({ Bucket: config.bucket, Delete: { Objects: keys, Quiet: true } })).catch(() => null);
  }
  console.log(`تنظيف: حُذف ${keys.length} كائن اختبار.`);
}

console.log(failures ? `\n${failures} فحص فشل.` : '\nكل الفحوص نجحت.');
process.exit(failures ? 1 : 0);
