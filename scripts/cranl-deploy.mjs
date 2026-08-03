#!/usr/bin/env node
/**
 * نشر إترا على CranL والتحقّق أن النشر وصل فعلاً.
 *
 *   CRANL_API_TOKEN   مفتاح CranL (إلزامي)
 *   CRANL_APP_ID      معرّف التطبيق (إلزامي)
 *   HEALTH_URL        مسار الصحّة العام (افتراضي: https://etra.sa/api/health)
 *   DEPLOY_TIMEOUT    ثوانٍ لانتظار البناء (افتراضي: 900)
 *   HEALTH_TIMEOUT    ثوانٍ لانتظار تحوّل الترافيك (افتراضي: 300)
 *   DRY_RUN=1         يقرأ الحالة ولا ينشر — للتحقق من الاتصال والصلاحيات
 *
 * ⚠️ الدرس الذي بُني عليه هذا السكربت: `status: "done"` من CranL يعني **انتهاء
 * البناء**، لا أن النطاق صار يخدم النسخة الجديدة — رُصد تأخّر دقيقتين والنطاق
 * ما زال على الحاوية القديمة. لذلك لا يكفي انتظار `done`: نتحقّق أن زمن تشغيل
 * العملية (`uptime`) انخفض عمّا كان قبل النشر، وهذا وحده يثبت أن العملية التي
 * تجيب الآن عملية جديدة.
 *
 * بـNode لا بـbash+jq عمداً: يعمل كما هو على ويندوز عند المطوّر وعلى
 * ubuntu في GitHub Actions، بلا أداة إضافية تُثبَّت.
 */

const TOKEN = process.env.CRANL_API_TOKEN?.trim();
const APP_ID = process.env.CRANL_APP_ID?.trim();
const HEALTH_URL = process.env.HEALTH_URL?.trim() || 'https://etra.sa/api/health';
const MCP_URL = process.env.CRANL_MCP_URL?.trim() || 'https://app.cranl.com/api/mcp';
const DEPLOY_TIMEOUT = Number(process.env.DEPLOY_TIMEOUT ?? 900) * 1000;
const HEALTH_TIMEOUT = Number(process.env.HEALTH_TIMEOUT ?? 300) * 1000;
const DRY_RUN = process.env.DRY_RUN === '1';

if (!TOKEN || !APP_ID) {
  console.error('✖ CRANL_API_TOKEN و CRANL_APP_ID مطلوبان.');
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * CranL يكشف أدواته عبر MCP فوق HTTP. الاستجابة بصيغة SSE: أسطر `data: `
 * تحمل حمولة JSON-RPC، ونتيجة الأداة نفسها نصّ JSON بداخلها.
 */
async function cranl(tool, args = {}) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const raw = await res.text();
  if (!res.ok) throw new Error(`CranL ${tool}: HTTP ${res.status} — ${raw.slice(0, 200)}`);

  const payload = raw
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data: '))
    .map((line) => line.slice(6))
    .join('');

  const envelope = JSON.parse(payload || raw);
  if (envelope.error) throw new Error(`CranL ${tool}: ${envelope.error.message}`);

  const text = envelope.result?.content?.[0]?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function health() {
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(20_000) });
    const body = await res.json();
    // الاستجابة ملفوفة بـTransformInterceptor: { success, data: { … } }
    return body.data ?? body;
  } catch {
    return null;
  }
}

async function latestDeployment() {
  const result = await cranl('cranl_get_deployments', { appId: APP_ID });
  const list = Array.isArray(result) ? result : (result?.deployments ?? []);
  return list[0] ?? null;
}

async function main() {
  const before = await health();
  console.log(`▶ قبل النشر: uptime=${before?.uptime ?? 'غير معروف'} db=${before?.db ?? '?'}`);

  if (DRY_RUN) {
    const last = await latestDeployment();
    console.log(`▶ تجربة جافّة — آخر نشر: ${last?.status} «${(last?.title ?? '').split('\n')[0]}»`);
    return;
  }

  console.log('▶ إطلاق النشر…');
  await cranl('cranl_deploy_app', { appId: APP_ID });

  console.log(`▶ انتظار البناء (حتى ${DEPLOY_TIMEOUT / 1000}ث)…`);
  const buildDeadline = Date.now() + DEPLOY_TIMEOUT;
  let status = null;
  while (Date.now() < buildDeadline) {
    await sleep(20_000);
    const deployment = await latestDeployment();
    status = deployment?.status ?? null;
    console.log(`  … الحالة: ${status ?? '?'}`);
    if (status === 'done' || status === 'success') break;
    if (['error', 'failed', 'cancelled'].includes(status)) {
      throw new Error(`فشل البناء (${status}) — راجع سجل البناء في لوحة CranL.`);
    }
  }
  if (status !== 'done' && status !== 'success') {
    throw new Error(`انتهت المهلة والبناء ما زال «${status ?? 'غير معروف'}».`);
  }
  console.log('✔ اكتمل البناء.');

  console.log(`▶ التحقّق أن النطاق يخدم النسخة الجديدة (حتى ${HEALTH_TIMEOUT / 1000}ث)…`);
  const trafficDeadline = Date.now() + HEALTH_TIMEOUT;
  while (Date.now() < trafficDeadline) {
    await sleep(15_000);
    const now = await health();
    console.log(`  … db=${now?.db ?? '?'} uptime=${now?.uptime ?? '?'}`);
    if (now?.db !== 'up') continue;

    // لا مرجع سابق (كان الخادم متوقّفاً) ⇒ يكفي أنّه صار حيّاً وقاعدته تعمل.
    if (before?.uptime == null) {
      console.log('✔ الخدمة حيّة وقاعدتها تعمل.');
      return;
    }
    if (now.uptime < before.uptime) {
      console.log(
        `✔ النطاق يخدم النسخة الجديدة (uptime ${Math.round(now.uptime)}s < ${Math.round(before.uptime)}s).`,
      );
      return;
    }
  }

  throw new Error(
    'اكتمل البناء لكن النطاق ما زال يخدم العملية القديمة — قد يكون تحويل الترافيك عالقاً في CranL.',
  );
}

main().catch((error) => {
  console.error(`✖ ${error.message}`);
  process.exit(1);
});
